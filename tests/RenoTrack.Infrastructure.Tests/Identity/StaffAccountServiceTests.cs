using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using RenoTrack.Application.Accounts;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Entities;
using RenoTrack.Infrastructure.Tests.Persistence;

namespace RenoTrack.Infrastructure.Tests.Identity;

/// <summary>
/// <see cref="StaffAccountService"/> against real LocalDB (D117): the one-transaction account
/// creation — proven by injecting a role-assignment failure and finding no orphan — the
/// duplicate-email race, session revocation, the reset's rollback, and the own change's lockout.
/// </summary>
[Collection("Infrastructure Database")]
public sealed class StaffAccountServiceTests(RenoTrackDbContextFixture fixture)
{
    private const string GoodPassword = "Temp#Password-4711";

    // ---- One transaction ----------------------------------------------------------------------

    [Fact]
    public async Task Creating_an_inspector_writes_the_user_its_role_and_the_forced_change_together()
    {
        await using var provider = await ProviderWithRolesAsync();
        var email = UniqueEmail();

        var result = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Erika Muster", email, GoodPassword, default));

        Assert.True(result.Succeeded);
        Assert.Equal(StaffRole.Inspector, result.Account!.Role);
        Assert.True(result.Account.MustChangePassword);

        await using var context = fixture.CreateContext();
        var stored = await context.Users.SingleAsync(u => u.Email == email);
        Assert.True(stored.MustChangePassword);
        Assert.True(stored.IsActive);
        Assert.Equal(email, stored.UserName);
        Assert.NotNull(stored.PasswordHash);
        Assert.DoesNotContain(GoodPassword, stored.PasswordHash!, StringComparison.Ordinal);
        Assert.Equal([IdentityRoleSeeder.InspectorRole], await RoleNamesAsync(context, stored.Id));
    }

    /// <summary>
    /// D117 point 3. The role assignment fails after the user row was written; the transaction must
    /// take the user with it — no account, no role link, nothing tracked to leak into a later save.
    /// The failure is injected through Identity's own store extension point, never a hook in
    /// production code.
    /// </summary>
    [Fact]
    public async Task A_failed_role_assignment_leaves_no_orphan_user()
    {
        await using var provider = await ProviderWithRolesAsync();
        var email = UniqueEmail();

        await using var scope = provider.CreateAsyncScope();
        var context = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var service = new StaffAccountService(FailingRoleUserManager(scope.ServiceProvider, context), context);

        var exception = await Assert.ThrowsAsync<StaffAccountProvisioningException>(() =>
            service.CreateInspectorAccountAsync("Orphan Candidate", email, GoodPassword, default));

        Assert.DoesNotContain(GoodPassword, exception.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain(email, exception.Message, StringComparison.Ordinal);
        Assert.Empty(context.ChangeTracker.Entries());

        await using var fresh = fixture.CreateContext();
        Assert.False(await fresh.Users.AnyAsync(u => u.Email == email));
        Assert.False(await (from link in fresh.UserRoles
                            join user in fresh.Users on link.UserId equals user.Id
                            where user.Email == email
                            select link).AnyAsync());
    }

    [Fact]
    public async Task A_password_the_policy_rejects_creates_nothing_and_reports_codes_only()
    {
        await using var provider = await ProviderWithRolesAsync();
        var email = UniqueEmail();

        const string weakPassword = "wq#9";
        var result = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Weak Password", email, weakPassword, default));

        Assert.False(result.Succeeded);
        Assert.Contains(result.Errors, error => error is { Field: "TemporaryPassword", Code: "PasswordTooShort" });
        Assert.All(result.Errors, error => Assert.DoesNotContain(weakPassword, error.Code + error.Field, StringComparison.Ordinal));

        await using var context = fixture.CreateContext();
        Assert.False(await context.Users.AnyAsync(u => u.Email == email));
    }

    [Fact]
    public async Task The_policy_requires_twelve_characters_with_every_character_class()
    {
        await using var provider = await ProviderWithRolesAsync();

        // Eleven characters, every class present: refused on length alone.
        var tooShort = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Policy", UniqueEmail(), "Abcdefgh#1x", default));
        Assert.Contains(tooShort.Errors, error => error.Code == "PasswordTooShort");

        var noSymbol = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Policy", UniqueEmail(), "Abcdefghijk12", default));
        Assert.Contains(noSymbol.Errors, error => error.Code == "PasswordRequiresNonAlphanumeric");

        var accepted = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Policy", UniqueEmail(), "Abcdefghij#1", default));
        Assert.True(accepted.Succeeded);
    }

    [Fact]
    public async Task An_email_already_in_use_is_a_duplicate()
    {
        await using var provider = await ProviderWithRolesAsync();
        var email = UniqueEmail();

        Assert.True((await WithServiceAsync(provider, s => s.CreateInspectorAccountAsync("First", email, GoodPassword, default))).Succeeded);
        var second = await WithServiceAsync(provider, s => s.CreateInspectorAccountAsync("Second", email.ToUpperInvariant(), GoodPassword, default));

        Assert.True(second.DuplicateEmail);

        await using var context = fixture.CreateContext();
        Assert.Equal(1, await context.Users.CountAsync(u => u.NormalizedEmail == email.ToUpperInvariant()));
    }

    /// <summary>
    /// <c>RequireUniqueEmail</c> is the configured guarantee, not a side effect of the UserName-is-the-
    /// email convention. Two accounts with <em>different</em> user names and the same address (differing
    /// in case) can only be refused by it — the unique UserName index cannot see them. Found by
    /// mutation M12 (D117): switching the option off left every other test green.
    /// </summary>
    [Fact]
    public async Task The_shared_identity_registration_refuses_a_second_account_with_the_same_email_whatever_its_user_name()
    {
        await using var provider = await ProviderWithRolesAsync();
        var email = UniqueEmail();

        await using var scope = provider.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        Assert.True(userManager.Options.User.RequireUniqueEmail);

        var first = await userManager.CreateAsync(
            new ApplicationUser { UserName = $"first-{Guid.NewGuid():N}", Email = email, Name = "First", IsActive = true },
            GoodPassword);
        Assert.True(first.Succeeded);

        var second = await userManager.CreateAsync(
            new ApplicationUser { UserName = $"second-{Guid.NewGuid():N}", Email = email.ToUpperInvariant(), Name = "Second", IsActive = true },
            GoodPassword);

        Assert.False(second.Succeeded);
        Assert.Contains(second.Errors, error => error.Code == "DuplicateEmail");
        await using var context = fixture.CreateContext();
        Assert.Equal(1, await context.Users.CountAsync(u => u.NormalizedEmail == email.ToUpperInvariant()));
    }

    /// <summary>
    /// Ten concurrent creates for one email, each on its own request-scoped context, repeated: the
    /// unique index lets exactly one through, and every loser is reported as a duplicate rather than a
    /// 500. Run several times because a race test that passes once proves only that it can (§14).
    /// </summary>
    [Fact]
    public async Task Concurrent_creates_for_one_email_produce_exactly_one_account_every_time()
    {
        await using var provider = await ProviderWithRolesAsync();

        for (var round = 0; round < 5; round++)
        {
            var email = UniqueEmail();

            var results = await Task.WhenAll(Enumerable.Range(0, 10).Select(i =>
                WithServiceAsync(provider, service => service.CreateInspectorAccountAsync($"Racer {i}", email, GoodPassword, default))));

            Assert.Equal(1, results.Count(r => r.Succeeded));
            Assert.Equal(9, results.Count(r => r.DuplicateEmail));

            await using var context = fixture.CreateContext();
            var stored = await context.Users.Where(u => u.Email == email).ToListAsync();
            var single = Assert.Single(stored);
            Assert.Equal([IdentityRoleSeeder.InspectorRole], await RoleNamesAsync(context, single.Id));
        }
    }

    // ---- Deactivate / reactivate --------------------------------------------------------------

    [Fact]
    public async Task Deactivation_deactivates_and_revokes_every_refresh_token_together()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider);
        await SeedRefreshTokensAsync(account.Id, count: 3);

        await WithServiceAsync(provider, async service =>
        {
            await service.DeactivateAsync(account.Id, default);
            return 0;
        });

        await using var context = fixture.CreateContext();
        Assert.False((await context.Users.SingleAsync(u => u.Id == account.Id)).IsActive);
        Assert.All(await context.RefreshTokens.Where(t => t.UserId == account.Id).ToListAsync(), t => Assert.NotNull(t.RevokedAt));

        await WithServiceAsync(provider, async service =>
        {
            await service.ReactivateAsync(account.Id, default);
            return 0;
        });

        await using var after = fixture.CreateContext();
        Assert.True((await after.Users.SingleAsync(u => u.Id == account.Id)).IsActive);
    }

    // ---- Admin password reset -----------------------------------------------------------------

    [Fact]
    public async Task Reset_sets_the_new_password_forces_a_change_clears_lockout_and_revokes_sessions()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider, mustChange: false);
        await SeedRefreshTokensAsync(account.Id, count: 2);
        await LockOutAsync(provider, account.Id);

        var result = await WithServiceAsync(provider, service =>
            service.ResetPasswordAsync(account.Id, "Reset#Password-2222", default));

        Assert.True(result.Succeeded);
        Assert.True(result.Account!.MustChangePassword);

        await using var scope = provider.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = (await userManager.FindByIdAsync(account.Id.ToString()))!;
        Assert.True(await userManager.CheckPasswordAsync(user, "Reset#Password-2222"));
        Assert.False(await userManager.CheckPasswordAsync(user, GoodPassword));
        Assert.False(await userManager.IsLockedOutAsync(user));

        await using var context = fixture.CreateContext();
        Assert.All(await context.RefreshTokens.Where(t => t.UserId == account.Id).ToListAsync(), t => Assert.NotNull(t.RevokedAt));
    }

    /// <summary>
    /// Remove-then-add runs in one transaction: a temporary password the policy refuses must leave the
    /// old password working and every session untouched.
    /// </summary>
    [Fact]
    public async Task A_rejected_reset_changes_nothing()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider, mustChange: false);
        await SeedRefreshTokensAsync(account.Id, count: 1);

        var result = await WithServiceAsync(provider, service => service.ResetPasswordAsync(account.Id, "weak", default));

        Assert.False(result.Succeeded);
        Assert.All(result.Errors, error => Assert.Equal("TemporaryPassword", error.Field));

        await using var scope = provider.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = (await userManager.FindByIdAsync(account.Id.ToString()))!;
        Assert.True(await userManager.CheckPasswordAsync(user, GoodPassword));
        Assert.False(user.MustChangePassword);

        await using var context = fixture.CreateContext();
        Assert.All(await context.RefreshTokens.Where(t => t.UserId == account.Id).ToListAsync(), t => Assert.Null(t.RevokedAt));
    }

    // ---- Own password change ------------------------------------------------------------------

    [Fact]
    public async Task A_wrong_current_password_counts_as_a_failed_login_and_changes_nothing()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider);

        var result = await WithServiceAsync(provider, service =>
            service.ChangeOwnPasswordAsync(account.Id, "Wrong#Password-0", "New#Password-9999", default));

        var error = Assert.Single(result.Errors);
        Assert.Equal(("CurrentPassword", "PasswordMismatch"), (error.Field, error.Code));

        await using var context = fixture.CreateContext();
        var stored = await context.Users.SingleAsync(u => u.Id == account.Id);
        Assert.Equal(1, stored.AccessFailedCount);
        Assert.True(stored.MustChangePassword);
    }

    [Fact]
    public async Task A_successful_own_change_clears_the_flag_and_revokes_every_session()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider);
        await SeedRefreshTokensAsync(account.Id, count: 2);

        var result = await WithServiceAsync(provider, service =>
            service.ChangeOwnPasswordAsync(account.Id, GoodPassword, "New#Password-9999", default));

        Assert.True(result.Succeeded);
        Assert.False(result.Account!.MustChangePassword);

        await using var context = fixture.CreateContext();
        Assert.All(await context.RefreshTokens.Where(t => t.UserId == account.Id).ToListAsync(), t => Assert.NotNull(t.RevokedAt));
    }

    [Fact]
    public async Task A_locked_out_account_cannot_change_its_password_even_with_the_right_one()
    {
        await using var provider = await ProviderWithRolesAsync();
        var account = await CreateInspectorAsync(provider);
        await LockOutAsync(provider, account.Id);

        var result = await WithServiceAsync(provider, service =>
            service.ChangeOwnPasswordAsync(account.Id, GoodPassword, "New#Password-9999", default));

        Assert.Equal("PasswordMismatch", Assert.Single(result.Errors).Code);
    }

    // ---- Reads --------------------------------------------------------------------------------

    /// <summary>Fail-secure role mapping: holding both roles reads as Admin, so it is not manageable as an Inspector.</summary>
    [Fact]
    public async Task A_dual_role_account_reads_as_admin_and_a_roleless_one_as_unassigned()
    {
        await using var provider = await ProviderWithRolesAsync();
        var dual = await CreateInspectorAsync(provider);

        await using (var scope = provider.CreateAsyncScope())
        {
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            await userManager.AddToRoleAsync((await userManager.FindByIdAsync(dual.Id.ToString()))!, IdentityRoleSeeder.AdminRole);
        }

        int roleless;
        await using (var context = fixture.CreateContext())
        {
            var user = new ApplicationUser { Name = "No Role", UserName = UniqueEmail(), IsActive = true };
            context.Users.Add(user);
            await context.SaveChangesAsync();
            roleless = user.Id;
        }

        Assert.Equal(StaffRole.Admin, (await WithServiceAsync(provider, s => s.FindAsync(dual.Id, default)))!.Role);
        Assert.Equal(StaffRole.Unassigned, (await WithServiceAsync(provider, s => s.FindAsync(roleless, default)))!.Role);
        Assert.Null(await WithServiceAsync(provider, s => s.FindAsync(int.MaxValue, default)));
    }

    [Fact]
    public async Task Open_work_counts_only_what_is_still_open()
    {
        await using var provider = await ProviderWithRolesAsync();
        var inspector = await CreateInspectorAsync(provider);

        await using (var context = fixture.CreateContext())
        {
            var openLead = Lead.Create("Open Lead", "+49 000 1", $"{Guid.NewGuid():N}@example.test", LeadSource.Phone);
            openLead.AssignInspector(inspector.Id);
            context.Leads.Add(openLead);
            await context.SaveChangesAsync();

            context.Inspections.Add(Inspection.Schedule(openLead.Id, DateTime.UtcNow.AddDays(1), inspector.Id));
            var done = Inspection.Schedule(openLead.Id, DateTime.UtcNow.AddDays(-1), inspector.Id);
            done.Complete();
            context.Inspections.Add(done);
            await context.SaveChangesAsync();

            // BR-16: neither the disqualified Lead nor its open visit is work any more.
            var disqualified = Lead.Create("Spam", "+49 000 2", $"{Guid.NewGuid():N}@example.test", LeadSource.Website);
            disqualified.AssignInspector(inspector.Id);
            disqualified.MarkInspectionScheduled();
            context.Leads.Add(disqualified);
            await context.SaveChangesAsync();
            context.Inspections.Add(Inspection.Schedule(disqualified.Id, DateTime.UtcNow.AddDays(1), inspector.Id));
            disqualified.Disqualify(LeadDisqualificationReason.SpamOrInvalid, DateTime.UtcNow);
            await context.SaveChangesAsync();
        }

        var work = await WithServiceAsync(provider, s => s.GetOpenWorkAsync(inspector.Id, default));

        Assert.Equal(new InspectorOpenWorkDto(OpenLeads: 1, OpenInspections: 1, ActiveAngebote: 0), work);
    }

    [Fact]
    public void The_application_name_limit_matches_the_column()
    {
        Assert.Equal(ApplicationUser.MaxNameLength, StaffAccountRules.MaxNameLength);
    }

    // ---- Helpers ------------------------------------------------------------------------------

    private static string UniqueEmail() => $"staff-{Guid.NewGuid():N}@renotrack.test";

    private static async Task<ServiceProvider> ProviderWithRolesAsync()
    {
        var provider = IdentityTestServices.BuildProvider();

        await using var scope = provider.CreateAsyncScope();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<int>>>();
        foreach (var role in IdentityRoleSeeder.RoleNames)
        {
            if (!await roleManager.RoleExistsAsync(role))
            {
                await roleManager.CreateAsync(new IdentityRole<int>(role));
            }
        }

        return provider;
    }

    /// <summary>Each call gets its own scope — its own context — as a request would.</summary>
    private static async Task<T> WithServiceAsync<T>(ServiceProvider provider, Func<StaffAccountService, Task<T>> action)
    {
        await using var scope = provider.CreateAsyncScope();
        return await action(scope.ServiceProvider.GetRequiredService<StaffAccountService>());
    }

    private static async Task<StaffAccountDto> CreateInspectorAsync(ServiceProvider provider, bool mustChange = true)
    {
        var result = await WithServiceAsync(provider, service =>
            service.CreateInspectorAccountAsync("Test Inspector", UniqueEmail(), GoodPassword, default));
        Assert.True(result.Succeeded);

        if (!mustChange)
        {
            await using var scope = provider.CreateAsyncScope();
            var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            var user = (await userManager.FindByIdAsync(result.Account!.Id.ToString()))!;
            user.MustChangePassword = false;
            await userManager.UpdateAsync(user);
        }

        return result.Account!;
    }

    private async Task SeedRefreshTokensAsync(int userId, int count)
    {
        await using var context = fixture.CreateContext();
        for (var i = 0; i < count; i++)
        {
            context.RefreshTokens.Add(new RefreshToken(userId, RefreshToken.Hash(RefreshToken.GenerateToken()), DateTime.UtcNow.AddDays(7)));
        }

        await context.SaveChangesAsync();
    }

    private static async Task LockOutAsync(ServiceProvider provider, int userId)
    {
        await using var scope = provider.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = (await userManager.FindByIdAsync(userId.ToString()))!;
        await userManager.SetLockoutEndDateAsync(user, DateTimeOffset.UtcNow.AddMinutes(30));
        Assert.True(await userManager.IsLockedOutAsync(user));
    }

    private static Task<List<string>> RoleNamesAsync(RenoTrackDbContext context, int userId) =>
        (from link in context.UserRoles
         join role in context.Roles on link.RoleId equals role.Id
         where link.UserId == userId
         select role.Name!).ToListAsync();

    private static UserManager<ApplicationUser> FailingRoleUserManager(IServiceProvider services, RenoTrackDbContext context) =>
        new(
            new FailingRoleAssignmentStore(context),
            services.GetRequiredService<IOptions<IdentityOptions>>(),
            services.GetRequiredService<IPasswordHasher<ApplicationUser>>(),
            services.GetServices<IUserValidator<ApplicationUser>>(),
            services.GetServices<IPasswordValidator<ApplicationUser>>(),
            services.GetRequiredService<ILookupNormalizer>(),
            services.GetRequiredService<IdentityErrorDescriber>(),
            services,
            services.GetRequiredService<ILogger<UserManager<ApplicationUser>>>());

    /// <summary>
    /// The real EF store, except that assigning a role fails — after the user row has already been
    /// written in the same transaction. Test-only; production code has no seam for this.
    /// </summary>
    private sealed class FailingRoleAssignmentStore(RenoTrackDbContext context)
        : UserStore<ApplicationUser, IdentityRole<int>, RenoTrackDbContext, int>(context)
    {
        public override Task AddToRoleAsync(ApplicationUser user, string normalizedRoleName, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Injected role-assignment failure.");
    }
}
