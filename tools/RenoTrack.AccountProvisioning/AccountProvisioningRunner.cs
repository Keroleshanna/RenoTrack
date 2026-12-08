using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Application.Accounts;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.AccountProvisioning;

/// <summary>The tool's exit codes, stable so a deployment script can branch on them.</summary>
public static class ProvisioningExitCodes
{
    public const int Success = 0;
    public const int Usage = 1;
    public const int DatabaseNotReady = 2;
    public const int Refused = 3;
    public const int PasswordRejected = 4;
}

/// <summary>
/// Runs one provisioning operation (D117, D119) against a database the deployment step has already
/// migrated.
/// </summary>
/// <remarks>
/// <para>
/// <b>Roles first, separately (D119).</b> <c>initialize-roles</c> checks the migration history and creates
/// the roles; it does not run the full readiness check, which requires the very roles it creates.
/// </para>
/// <para>
/// <b>Order, for both account operations:</b> verify the database read-only (D63's checks) → apply the
/// operation's own refusals → only then read the password → write → audit. Reading the password last
/// means an operator is never asked for a secret that is about to be refused anyway.
/// </para>
/// <para>
/// <b>Create-only and safe to run again.</b> It never modifies an existing account except through the
/// explicit reset; a repeated <c>provision-admin</c> is refused, never "repaired". A failure part-way
/// through creation rolls back in one transaction (<see cref="StaffAccountService"/>), so the retry is
/// simply to run it again.
/// </para>
/// <para>
/// <b>Password secrecy:</b> the password is passed to Identity and nowhere else — not printed, not
/// logged, not part of any message. Failures name Identity error codes only.
/// </para>
/// </remarks>
public sealed class AccountProvisioningRunner(
    IServiceProvider services,
    IPasswordSource passwords,
    TextWriter output,
    TextWriter error)
{
    public async Task<int> RunAsync(ProvisioningCommand command, CancellationToken cancellationToken)
    {
        await using var scope = services.CreateAsyncScope();
        var provider = scope.ServiceProvider;

        if (command.Operation == ProvisioningOperation.InitializeRoles)
        {
            return await InitializeRolesAsync(provider.GetRequiredService<RoleProvisioningService>(), cancellationToken);
        }

        try
        {
            await provider.GetRequiredService<DatabaseInitializer>().InitializeAsync(cancellationToken);
        }
        catch (Exception exception)
        {
            // DatabaseInitializer's messages name migrations and roles only — no connection string, no
            // account data — and say what to do.
            await error.WriteLineAsync($"The database is not ready: {exception.Message}");
            return ProvisioningExitCodes.DatabaseNotReady;
        }

        var accounts = provider.GetRequiredService<StaffAccountService>();
        var audit = provider.GetRequiredService<IAuditService>();

        return command.Operation switch
        {
            ProvisioningOperation.ProvisionAdmin => await ProvisionAdminAsync(command, accounts, audit, cancellationToken),
            ProvisioningOperation.ResetAdminPassword => await ResetAdminPasswordAsync(command, accounts, audit, cancellationToken),
            _ => ProvisioningExitCodes.Usage,
        };
    }

    private async Task<int> InitializeRolesAsync(RoleProvisioningService roles, CancellationToken cancellationToken)
    {
        try
        {
            await roles.EnsureRolesAsync(cancellationToken);
        }
        catch (Exception exception)
        {
            // The innermost message: EF Core's own wrapper only says "see the inner exception".
            await error.WriteLineAsync($"The roles were not initialized: {exception.GetBaseException().Message}");
            return ProvisioningExitCodes.DatabaseNotReady;
        }

        await output.WriteLineAsync(
            $"The roles {string.Join(" and ", IdentityRoleSeeder.RoleNames)} are present. No account was created.");
        return ProvisioningExitCodes.Success;
    }

    private async Task<int> ProvisionAdminAsync(
        ProvisioningCommand command,
        StaffAccountService accounts,
        IAuditService audit,
        CancellationToken cancellationToken)
    {
        if (command.Name!.Length > StaffAccountRules.MaxNameLength
            || command.Email.Length > StaffAccountRules.MaxEmailLength)
        {
            await error.WriteLineAsync("The name or the email is longer than an account allows.");
            return ProvisioningExitCodes.Usage;
        }

        var existing = await accounts.GetAllAsync(cancellationToken);

        if (!command.AllowAdditionalAdmin && existing.Any(account => account.Role == StaffRole.Admin))
        {
            await error.WriteLineAsync(
                "An Admin account already exists, so nothing was created. To add another Admin deliberately, " +
                "run again with --additional-admin.");
            return ProvisioningExitCodes.Refused;
        }

        if (existing.Any(account => string.Equals(account.Email, command.Email, StringComparison.OrdinalIgnoreCase)))
        {
            await error.WriteLineAsync("An account with this email already exists; nothing was created or changed.");
            return ProvisioningExitCodes.Refused;
        }

        var password = passwords.ReadNewPassword();
        if (password is null)
        {
            await error.WriteLineAsync("No password was given, or the two entries did not match. Nothing was created.");
            return ProvisioningExitCodes.Usage;
        }

        var result = await accounts.ProvisionAdminAccountAsync(command.Name, command.Email, password, cancellationToken);

        if (result.DuplicateEmail)
        {
            await error.WriteLineAsync("An account with this email already exists; nothing was created or changed.");
            return ProvisioningExitCodes.Refused;
        }

        if (!result.Succeeded)
        {
            await error.WriteLineAsync(
                "The password does not meet the policy, so nothing was created: " +
                string.Join(", ", result.Errors.Select(failure => failure.Code)) + ".");
            return ProvisioningExitCodes.PasswordRejected;
        }

        var account = result.Account!;
        await audit.LogAsync(
            StaffAuditing.EntityType,
            account.Id,
            AuditAction.AccountProvisioned,
            performedByUserId: null,
            details: StaffAuditing.RoleDetails(StaffRole.Admin),
            cancellationToken);

        await output.WriteLineAsync($"Admin account {account.Id} created. It can sign in to the Dashboard now.");
        return ProvisioningExitCodes.Success;
    }

    private async Task<int> ResetAdminPasswordAsync(
        ProvisioningCommand command,
        StaffAccountService accounts,
        IAuditService audit,
        CancellationToken cancellationToken)
    {
        var target = (await accounts.GetAllAsync(cancellationToken))
            .SingleOrDefault(account => string.Equals(account.Email, command.Email, StringComparison.OrdinalIgnoreCase));

        if (target is null)
        {
            await error.WriteLineAsync("No account has this email; nothing was changed.");
            return ProvisioningExitCodes.Refused;
        }

        if (target.Role != StaffRole.Admin)
        {
            await error.WriteLineAsync(
                "This tool resets Admin accounts only. An Inspector's password is reset by an Admin in the " +
                "Dashboard. Nothing was changed.");
            return ProvisioningExitCodes.Refused;
        }

        var password = passwords.ReadNewPassword();
        if (password is null)
        {
            await error.WriteLineAsync("No password was given, or the two entries did not match. Nothing was changed.");
            return ProvisioningExitCodes.Usage;
        }

        var result = await accounts.ResetPasswordAsync(target.Id, password, cancellationToken);

        if (!result.Succeeded)
        {
            await error.WriteLineAsync(
                "The password does not meet the policy, so nothing was changed: " +
                string.Join(", ", result.Errors.Select(failure => failure.Code)) + ".");
            return ProvisioningExitCodes.PasswordRejected;
        }

        await audit.LogAsync(
            StaffAuditing.EntityType,
            target.Id,
            AuditAction.UserPasswordResetByAdmin,
            performedByUserId: null,
            details: null,
            cancellationToken);

        await output.WriteLineAsync(
            $"The password of Admin account {target.Id} was reset. Every session it held has ended, and the new " +
            "password must be changed at the next sign-in.");
        return ProvisioningExitCodes.Success;
    }
}
