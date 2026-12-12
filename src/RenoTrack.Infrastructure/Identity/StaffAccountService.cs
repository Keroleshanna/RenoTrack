using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// Staff account management over ASP.NET Core Identity (D117) — the mechanism behind
/// <see cref="IStaffAccountService"/>, and the provisioning tool's only way to create an Admin.
/// </summary>
/// <remarks>
/// <para>
/// <b>Every account is created by one routine,</b> <see cref="CreateAccountWithRoleAsync"/>, for the
/// tool's Admin and the API's Inspector alike: the account, its role and its forced-change flag are
/// written in <b>one database transaction</b>. If any step fails, nothing is left behind — in
/// particular no account without a role, the partial state D64 had to tolerate for Development.
/// The role is always chosen by this class's own callers in code, never by a request or by
/// configuration.
/// </para>
/// <para>
/// <b>Writes through <see cref="RenoTrackDbContext"/> and <see cref="UserManager{TUser}"/>
/// directly</b>, like <see cref="TokenService"/>: accounts are Infrastructure-only (D53), so there is
/// no aggregate for a repository and <c>IUnitOfWork</c> to serve. Each method commits its own work.
/// </para>
/// <para>
/// <b>Password secrecy (D117 guardrail):</b> a password is passed to Identity and nowhere else. It is
/// never logged, never placed in an exception message, and never returned; failures come back as
/// Identity error <i>codes</i>, not Identity's prose descriptions.
/// </para>
/// </remarks>
public sealed class StaffAccountService(
    UserManager<ApplicationUser> userManager,
    RenoTrackDbContext dbContext) : IStaffAccountService
{
    /// <summary>The request field a temporary password arrives in (create and reset).</summary>
    public const string TemporaryPasswordField = "TemporaryPassword";

    /// <summary>The field names of the holder's own change.</summary>
    public const string CurrentPasswordField = "CurrentPassword";
    public const string NewPasswordField = "NewPassword";

    /// <summary>The provisioning tool's password field.</summary>
    public const string PasswordField = "Password";

    /// <summary>Identity's code for a wrong current password, reused for a locked-out account.</summary>
    public const string PasswordMismatchCode = "PasswordMismatch";

    public async Task<IReadOnlyList<StaffAccountDto>> GetAllAsync(CancellationToken cancellationToken)
    {
        var users = await dbContext.Users.AsNoTracking()
            .Where(user => user.RemovedAt == null)
            // By name, as every staff list in this system is; id breaks ties so the order is stable.
            .OrderBy(user => user.Name)
            .ThenBy(user => user.Id)
            .ToListAsync(cancellationToken);

        var rolesByUser = (await RoleRowsQuery().ToListAsync(cancellationToken))
            .ToLookup(row => row.UserId, row => row.RoleName);

        return users.Select(user => ToDto(user, rolesByUser[user.Id])).ToList();
    }

    public async Task<StaffAccountDto?> FindAsync(int userId, CancellationToken cancellationToken)
    {
        // A removed account is gone as far as account management is concerned: every action on it is a 404.
        var user = await dbContext.Users.AsNoTracking()
            .SingleOrDefaultAsync(u => u.Id == userId && u.RemovedAt == null, cancellationToken);

        if (user is null)
        {
            return null;
        }

        var roles = await RoleRowsQuery()
            .Where(row => row.UserId == userId)
            .Select(row => row.RoleName)
            .ToListAsync(cancellationToken);

        return ToDto(user, roles);
    }

    public Task<StaffAccountWriteResult> CreateInspectorAccountAsync(
        string name,
        string email,
        string temporaryPassword,
        CancellationToken cancellationToken) =>
        CreateAccountWithRoleAsync(
            name,
            email,
            temporaryPassword,
            IdentityRoleSeeder.InspectorRole,
            mustChangePassword: true,
            TemporaryPasswordField,
            cancellationToken);

    /// <summary>
    /// The provisioning tool's Admin creation (D117). Not on <see cref="IStaffAccountService"/>:
    /// nothing reachable through the API may create an Admin. The operator typed the password
    /// themselves, so no forced change follows.
    /// </summary>
    public Task<StaffAccountWriteResult> ProvisionAdminAccountAsync(
        string name,
        string email,
        string password,
        CancellationToken cancellationToken) =>
        CreateAccountWithRoleAsync(
            name,
            email,
            password,
            IdentityRoleSeeder.AdminRole,
            mustChangePassword: false,
            PasswordField,
            cancellationToken);

    public async Task DeactivateAsync(int userId, CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            var user = await RequireUserAsync(userId);
            user.IsActive = false;
            ThrowIfIdentityFailed(await userManager.UpdateAsync(user), "Deactivating the account");

            // Same transaction: an account is never inactive while still able to refresh, nor
            // stripped of its sessions while still active.
            await RefreshTokenRevocation.RevokeAllForUserAsync(dbContext, userId, DateTime.UtcNow, cancellationToken);

            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            await RollbackAsync(transaction);
            throw;
        }
    }

    public async Task<bool> RemoveInspectorAsync(int userId, CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);
        try
        {
            var user = await RequireUserAsync(userId);

            var hasHistory =
                await dbContext.Inspections.AnyAsync(inspection => inspection.InspectorId == userId, cancellationToken)
                || await dbContext.Angebote.AnyAsync(
                    angebot => angebot.CreatedByInspectorId == userId || angebot.ReviewedByAdminId == userId,
                    cancellationToken)
                || await dbContext.Leads.AnyAsync(lead => lead.AssignedInspectorId == userId, cancellationToken);

            // Its sessions go either way, and first: the refresh tokens reference the account.
            await dbContext.RefreshTokens.Where(token => token.UserId == userId).ExecuteDeleteAsync(cancellationToken);

            if (!hasHistory)
            {
                ThrowIfIdentityFailed(await userManager.DeleteAsync(user), "Deleting the account");
                await transaction.CommitAsync(cancellationToken);
                return true;
            }

            // Kept for its history: blocked, its email freed for a new account, and out of the list.
            var released = $"removed-{userId}@removed.invalid";
            user.IsActive = false;
            user.RemovedAt = DateTime.UtcNow;
            user.Email = released;
            user.NormalizedEmail = released.ToUpperInvariant();
            user.UserName = released;
            user.NormalizedUserName = released.ToUpperInvariant();
            user.PhoneNumber = null;
            ThrowIfIdentityFailed(await userManager.UpdateAsync(user), "Removing the account");
            ThrowIfIdentityFailed(await userManager.RemovePasswordAsync(user), "Removing the password");
            ThrowIfIdentityFailed(await userManager.UpdateSecurityStampAsync(user), "Signing the account out");

            await transaction.CommitAsync(cancellationToken);
            return false;
        }
        catch
        {
            await RollbackAsync(transaction);
            throw;
        }
    }

    public async Task ReactivateAsync(int userId, CancellationToken cancellationToken)
    {
        var user = await RequireUserAsync(userId);
        user.IsActive = true;
        ThrowIfIdentityFailed(await userManager.UpdateAsync(user), "Reactivating the account");
    }

    public async Task<StaffAccountWriteResult> ResetPasswordAsync(
        int userId,
        string temporaryPassword,
        CancellationToken cancellationToken)
    {
        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            var user = await RequireUserAsync(userId);

            // Remove-then-add inside one transaction: a temporary password the policy rejects rolls
            // the removal back too, so a failed reset never leaves an account without a password.
            ThrowIfIdentityFailed(await userManager.RemovePasswordAsync(user), "Removing the old password");

            var added = await userManager.AddPasswordAsync(user, temporaryPassword);
            if (!added.Succeeded)
            {
                await RollbackAsync(transaction);
                return FromIdentityErrors(added.Errors, TemporaryPasswordField);
            }

            user.MustChangePassword = true;
            ThrowIfIdentityFailed(await userManager.UpdateAsync(user), "Marking the password for change");

            // Clear any lockout, so the temporary password can actually be used. Only an account with
            // lockout enabled can hold one — and SetLockoutEndDateAsync refuses the others.
            ThrowIfIdentityFailed(await userManager.ResetAccessFailedCountAsync(user), "Clearing failed attempts");
            if (user.LockoutEnabled)
            {
                ThrowIfIdentityFailed(await userManager.SetLockoutEndDateAsync(user, null), "Clearing the lockout");
            }

            await RefreshTokenRevocation.RevokeAllForUserAsync(dbContext, userId, DateTime.UtcNow, cancellationToken);

            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            await RollbackAsync(transaction);
            throw;
        }

        return StaffAccountWriteResult.Success((await FindAsync(userId, cancellationToken))!);
    }

    public async Task<StaffAccountWriteResult> ChangeOwnPasswordAsync(
        int userId,
        string currentPassword,
        string newPassword,
        CancellationToken cancellationToken)
    {
        var user = await RequireUserAsync(userId);

        // Login's own order (AuthController): lockout first, then the password. A wrong current
        // password drives the same lockout counter, so this endpoint cannot be used to guess one.
        // A locked account gets the same answer as a wrong password, deliberately.
        if (await userManager.IsLockedOutAsync(user))
        {
            return CurrentPasswordIncorrect();
        }

        if (!await userManager.CheckPasswordAsync(user, currentPassword))
        {
            await userManager.AccessFailedAsync(user);
            return CurrentPasswordIncorrect();
        }

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            var changed = await userManager.ChangePasswordAsync(user, currentPassword, newPassword);
            if (!changed.Succeeded)
            {
                await RollbackAsync(transaction);
                return FromIdentityErrors(changed.Errors, NewPasswordField);
            }

            user.MustChangePassword = false;
            ThrowIfIdentityFailed(await userManager.UpdateAsync(user), "Clearing the forced change");
            ThrowIfIdentityFailed(await userManager.ResetAccessFailedCountAsync(user), "Clearing failed attempts");

            // Every session ends, this one included; the caller receives a fresh pair (D117).
            await RefreshTokenRevocation.RevokeAllForUserAsync(dbContext, userId, DateTime.UtcNow, cancellationToken);

            await transaction.CommitAsync(cancellationToken);
        }
        catch
        {
            await RollbackAsync(transaction);
            throw;
        }

        return StaffAccountWriteResult.Success((await FindAsync(userId, cancellationToken))!);
    }

    public async Task<InspectorOpenWorkDto> GetOpenWorkAsync(int inspectorId, CancellationToken cancellationToken)
    {
        var openLeads = await dbContext.Leads.CountAsync(
            lead => lead.AssignedInspectorId == inspectorId
                && lead.Status != LeadStatus.Won
                && lead.Status != LeadStatus.Lost
                && lead.Status != LeadStatus.Disqualified,
            cancellationToken);

        var openInspections = await dbContext.Inspections.CountAsync(
            inspection => inspection.InspectorId == inspectorId
                && inspection.CompletedAt == null
                && !dbContext.Leads.Any(lead => lead.Id == inspection.LeadId && lead.Status == LeadStatus.Disqualified),
            cancellationToken);

        // StateMachine.md §2.4's definition of a still-active Angebot: the customer has not decided.
        var activeAngebote = await dbContext.Angebote.CountAsync(
            angebot => angebot.CreatedByInspectorId == inspectorId
                && angebot.Status != AngebotStatus.CustomerApproved
                && angebot.Status != AngebotStatus.CustomerRejected
                && angebot.Status != AngebotStatus.Superseded,
            cancellationToken);

        return new InspectorOpenWorkDto(openLeads, openInspections, activeAngebote);
    }

    /// <summary>
    /// Creates an account and assigns its role in one transaction (D117). On any failure the
    /// transaction is rolled back and the tracked state discarded, so no account — and no account
    /// without a role — remains.
    /// </summary>
    internal async Task<StaffAccountWriteResult> CreateAccountWithRoleAsync(
        string name,
        string email,
        string password,
        string role,
        bool mustChangePassword,
        string passwordField,
        CancellationToken cancellationToken)
    {
        var user = new ApplicationUser
        {
            // UserName is the email for every account, so the unique UserNameIndex is the database's
            // guarantee that two accounts can never share a login.
            UserName = email,
            Email = email,
            Name = name,
            IsActive = true,
            EmailConfirmed = true,
            MustChangePassword = mustChangePassword,
        };

        await using var transaction = await dbContext.Database.BeginTransactionAsync(cancellationToken);

        try
        {
            var created = await userManager.CreateAsync(user, password);
            if (!created.Succeeded)
            {
                await RollbackAsync(transaction);
                return FromIdentityErrors(created.Errors, passwordField);
            }

            var assigned = await userManager.AddToRoleAsync(user, role);
            if (!assigned.Succeeded)
            {
                // A missing role is a deployment defect (the database was not initialized), not a
                // business refusal: StaffAccountProvisioningException reaches the API's 500 arm.
                throw new StaffAccountProvisioningException(
                    $"Assigning the '{role}' role failed ({string.Join(", ", assigned.Errors.Select(e => e.Code))}); " +
                    "the account was not created.");
            }

            await transaction.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException exception) when (IsUniqueViolation(exception))
        {
            // Two creates for the same email raced past Identity's pre-check: the unique index refused
            // the second. Reported exactly like the pre-checked duplicate.
            await RollbackAsync(transaction);
            return StaffAccountWriteResult.Duplicate();
        }
        catch (StaffAccountProvisioningException)
        {
            await RollbackAsync(transaction);
            throw;
        }
        catch (Exception exception)
        {
            await RollbackAsync(transaction);
            throw new StaffAccountProvisioningException(
                "Creating the account failed and was rolled back; no account was created.", exception);
        }

        return StaffAccountWriteResult.Success((await FindAsync(user.Id, cancellationToken))!);
    }

    // Member-initialised, not a positional record: EF translates a Where over a member-init projection,
    // which FindAsync composes on top of this.
    private IQueryable<RoleRow> RoleRowsQuery() =>
        from userRole in dbContext.UserRoles
        join identityRole in dbContext.Roles on userRole.RoleId equals identityRole.Id
        select new RoleRow { UserId = userRole.UserId, RoleName = identityRole.Name! };

    private async Task<ApplicationUser> RequireUserAsync(int userId) =>
        await userManager.FindByIdAsync(userId.ToString())
            ?? throw new StaffAccountProvisioningException("The account to update no longer exists.");

    /// <summary>
    /// Rolls back and forgets everything this request's context tracked from the failed attempt, so a
    /// later <c>SaveChangesAsync</c> on the shared, request-scoped context — the audit write is one —
    /// can never commit half of it (the hazard Slice 9 found with AuditService).
    /// </summary>
    private async Task RollbackAsync(Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction transaction)
    {
        if (dbContext.Database.CurrentTransaction is not null)
        {
            await transaction.RollbackAsync(CancellationToken.None);
        }

        dbContext.ChangeTracker.Clear();
    }

    private static StaffAccountDto ToDto(ApplicationUser user, IEnumerable<string> roleNames) =>
        new(
            user.Id,
            user.Name,
            user.Email ?? string.Empty,
            RoleOf(roleNames),
            user.IsActive,
            user.MustChangePassword,
            user.CreatedAt);

    /// <summary>
    /// Fail-secure: an account holding both roles is the wider one, Admin, and therefore not
    /// manageable as an Inspector; an account holding neither is Unassigned.
    /// </summary>
    private static StaffRole RoleOf(IEnumerable<string> roleNames)
    {
        var names = roleNames.ToList();

        if (names.Contains(IdentityRoleSeeder.AdminRole))
        {
            return StaffRole.Admin;
        }

        return names.Contains(IdentityRoleSeeder.InspectorRole) ? StaffRole.Inspector : StaffRole.Unassigned;
    }

    private static StaffAccountWriteResult FromIdentityErrors(IEnumerable<IdentityError> errors, string passwordField)
    {
        var list = errors.ToList();

        if (list.Any(error => error.Code is "DuplicateEmail" or "DuplicateUserName"))
        {
            return StaffAccountWriteResult.Duplicate();
        }

        return StaffAccountWriteResult.Failure(
            list.Select(error => new StaffAccountError(FieldFor(error.Code, passwordField), error.Code)).ToList());
    }

    private static string FieldFor(string code, string passwordField) => code switch
    {
        "InvalidEmail" or "InvalidUserName" => "Email",
        _ when code.StartsWith("Password", StringComparison.Ordinal) => passwordField,
        _ => string.Empty,
    };

    private static StaffAccountWriteResult CurrentPasswordIncorrect() =>
        StaffAccountWriteResult.Failure([new StaffAccountError(CurrentPasswordField, PasswordMismatchCode)]);

    /// <summary>Codes only — an Identity description could one day quote something it should not.</summary>
    private static void ThrowIfIdentityFailed(IdentityResult result, string operation)
    {
        if (!result.Succeeded)
        {
            throw new StaffAccountProvisioningException(
                $"{operation} failed ({string.Join(", ", result.Errors.Select(e => e.Code))}).");
        }
    }

    private static bool IsUniqueViolation(DbUpdateException exception) =>
        exception.InnerException is SqlException { Number: 2601 or 2627 };

    private sealed class RoleRow
    {
        public required int UserId { get; init; }
        public required string RoleName { get; init; }
    }
}

/// <summary>
/// An account write failed for a reason that is not a business refusal — a missing role, a database
/// fault. Derives from <see cref="Exception"/> directly, so the API maps it to a 500 with no detail
/// rather than to D59's 409 arm (CLAUDE.md §26's rule for wrapping third-party faults). Its message
/// names an operation and Identity error codes only: never an email, a name or a password.
/// </summary>
public sealed class StaffAccountProvisioningException : Exception
{
    public StaffAccountProvisioningException(string message)
        : base(message)
    {
    }

    public StaffAccountProvisioningException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
