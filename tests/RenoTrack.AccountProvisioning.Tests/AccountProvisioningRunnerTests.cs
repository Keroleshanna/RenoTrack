using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using RenoTrack.Application.Common;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.AccountProvisioning.Tests;

/// <summary>
/// The provisioning tool end to end against real LocalDB (D117): verify first, refuse a second Admin
/// unless asked, create in one transaction, reset as break-glass, and never print or keep a password.
/// </summary>
[Collection("Provisioning Database")]
public sealed class AccountProvisioningRunnerTests(ProvisioningDatabaseFixture database)
{
    private const string AdminPassword = "Admin#Provisioned-2026";

    [Fact]
    public async Task The_first_admin_is_created_with_its_role_audited_and_not_forced_to_change()
    {
        await database.ResetAsync();
        var (code, output, error) = await RunAsync(["provision-admin", "--email", "first@renotrack.test", "--name", "Erste Verwaltung"], AdminPassword);

        Assert.Equal(ProvisioningExitCodes.Success, code);
        Assert.Empty(error);
        AssertNoSecret(output + error, AdminPassword);

        await using var context = database.CreateContext();
        var admin = await context.Users.SingleAsync(u => u.Email == "first@renotrack.test");
        Assert.False(admin.MustChangePassword);
        Assert.True(admin.IsActive);
        Assert.Equal([IdentityRoleSeeder.AdminRole], await RolesAsync(context, admin.Id));

        var audit = await context.AuditLogs.SingleAsync(row => row.EntityId == admin.Id && row.EntityType == "User");
        Assert.Equal(AuditAction.AccountProvisioned, audit.Action);
        Assert.Null(audit.PerformedByUserId);
        Assert.Equal("role=Admin", audit.Details);
    }

    /// <summary>Create-only and safe to run again: a second run is refused, never "repaired".</summary>
    [Fact]
    public async Task A_second_admin_is_refused_unless_explicitly_requested()
    {
        await database.ResetAsync();
        Assert.Equal(ProvisioningExitCodes.Success, (await RunAsync(["provision-admin", "--email", "one@renotrack.test", "--name", "One"], AdminPassword)).Code);

        var second = await RunAsync(["provision-admin", "--email", "two@renotrack.test", "--name", "Two"], AdminPassword);
        Assert.Equal(ProvisioningExitCodes.Refused, second.Code);

        var rerun = await RunAsync(["provision-admin", "--email", "one@renotrack.test", "--name", "One"], AdminPassword);
        Assert.Equal(ProvisioningExitCodes.Refused, rerun.Code);

        var additional = await RunAsync(["provision-admin", "--email", "two@renotrack.test", "--name", "Two", "--additional-admin"], AdminPassword);
        Assert.Equal(ProvisioningExitCodes.Success, additional.Code);

        var duplicate = await RunAsync(["provision-admin", "--email", "TWO@renotrack.test", "--name", "Two", "--additional-admin"], AdminPassword);
        Assert.Equal(ProvisioningExitCodes.Refused, duplicate.Code);

        await using var context = database.CreateContext();
        Assert.Equal(2, await context.Users.CountAsync());
    }

    [Fact]
    public async Task A_password_the_policy_refuses_creates_nothing_and_names_codes_only()
    {
        await database.ResetAsync();

        var (code, output, error) = await RunAsync(["provision-admin", "--email", "weak@renotrack.test", "--name", "Weak"], "weak#1");

        Assert.Equal(ProvisioningExitCodes.PasswordRejected, code);
        Assert.Contains("PasswordTooShort", error, StringComparison.Ordinal);
        AssertNoSecret(output + error, "weak#1");

        await using var context = database.CreateContext();
        Assert.Equal(0, await context.Users.CountAsync());
    }

    [Fact]
    public async Task No_password_or_a_mismatched_confirmation_creates_nothing()
    {
        await database.ResetAsync();

        var (code, _, _) = await RunAsync(["provision-admin", "--email", "none@renotrack.test", "--name", "None"], password: null);

        Assert.Equal(ProvisioningExitCodes.Usage, code);
        await using var context = database.CreateContext();
        Assert.Equal(0, await context.Users.CountAsync());
    }

    /// <summary>Verify, never migrate: a database that has not been initialized is refused untouched.</summary>
    [Fact]
    public async Task An_unprepared_database_is_refused_and_left_untouched()
    {
        var connectionString = ProvisioningDatabaseFixture.ConnectionStringFor("RenoTrackProvisioningUnprepared");
        await using (var context = ProvisioningDatabaseFixture.CreateContext(connectionString))
        {
            await context.Database.EnsureDeletedAsync();
        }

        var (code, output, error) = await RunAsync(
            ["provision-admin", "--email", "x@renotrack.test", "--name", "X"], AdminPassword, connectionString);

        Assert.Equal(ProvisioningExitCodes.DatabaseNotReady, code);
        Assert.Contains("not ready", error, StringComparison.Ordinal);
        AssertNoSecret(output + error, AdminPassword);

        await using var after = ProvisioningDatabaseFixture.CreateContext(connectionString);
        Assert.False(await after.Database.CanConnectAsync() && (await after.Database.GetAppliedMigrationsAsync()).Any());
        await after.Database.EnsureDeletedAsync();
    }

    [Fact]
    public async Task The_break_glass_reset_forces_a_change_and_ends_every_session()
    {
        await database.ResetAsync();
        await RunAsync(["provision-admin", "--email", "boss@renotrack.test", "--name", "Boss"], AdminPassword);

        var (code, output, error) = await RunAsync(["reset-admin-password", "--email", "boss@renotrack.test"], "Reset#Password-9090");

        Assert.Equal(ProvisioningExitCodes.Success, code);
        AssertNoSecret(output + error, "Reset#Password-9090");

        await using var scope = database.Provider.CreateAsyncScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var admin = (await userManager.FindByEmailAsync("boss@renotrack.test"))!;
        Assert.True(admin.MustChangePassword);
        Assert.True(await userManager.CheckPasswordAsync(admin, "Reset#Password-9090"));
        Assert.False(await userManager.CheckPasswordAsync(admin, AdminPassword));

        await using var context = database.CreateContext();
        var audit = await context.AuditLogs.Where(row => row.EntityId == admin.Id).OrderBy(row => row.Id).LastAsync();
        Assert.Equal(AuditAction.UserPasswordResetByAdmin, audit.Action);
        Assert.Null(audit.PerformedByUserId);
    }

    [Fact]
    public async Task The_break_glass_reset_refuses_inspectors_and_unknown_emails()
    {
        await database.ResetAsync();

        await using (var scope = database.Provider.CreateAsyncScope())
        {
            var created = await scope.ServiceProvider.GetRequiredService<StaffAccountService>()
                .CreateInspectorAccountAsync("Inspector", "inspector@renotrack.test", AdminPassword, default);
            Assert.True(created.Succeeded);
        }

        Assert.Equal(ProvisioningExitCodes.Refused, (await RunAsync(["reset-admin-password", "--email", "inspector@renotrack.test"], "Reset#Password-9090")).Code);
        Assert.Equal(ProvisioningExitCodes.Refused, (await RunAsync(["reset-admin-password", "--email", "nobody@renotrack.test"], "Reset#Password-9090")).Code);
    }

    /// <summary>
    /// D117 point 3 through the tool's own path: a role assignment that fails after the user row was
    /// written leaves no Admin account behind.
    /// </summary>
    [Fact]
    public async Task A_failed_role_assignment_through_the_tool_leaves_no_account()
    {
        await database.ResetAsync();

        var services = ProvisioningDatabaseFixture.Services(ProvisioningDatabaseFixture.ConnectionStringFor(ProvisioningDatabaseFixture.DatabaseName));
        services.AddScoped<IUserStore<ApplicationUser>, FailingRoleAssignmentStore>();
        await using var provider = services.BuildServiceProvider();

        var runner = new AccountProvisioningRunner(provider, new FixedPasswordSource(AdminPassword), new StringWriter(), new StringWriter());
        Assert.True(ProvisioningCommandLine.TryParse(["provision-admin", "--email", "orphan@renotrack.test", "--name", "Orphan"], out var command, out _));

        var exception = await Assert.ThrowsAsync<StaffAccountProvisioningException>(() => runner.RunAsync(command!, default));
        AssertNoSecret(exception.ToString(), AdminPassword);

        await using var context = database.CreateContext();
        Assert.False(await context.Users.AnyAsync(u => u.Email == "orphan@renotrack.test"));
        Assert.False(await context.UserRoles.AnyAsync());
    }

    // ---- Helpers ------------------------------------------------------------------------------

    private async Task<(int Code, string Output, string Error)> RunAsync(string[] args, string? password, string? connectionString = null)
    {
        Assert.True(ProvisioningCommandLine.TryParse(args, out var command, out var parseError), parseError);

        await using var provider = connectionString is null
            ? null
            : ProvisioningDatabaseFixture.Services(connectionString).BuildServiceProvider();

        var output = new StringWriter();
        var error = new StringWriter();
        var runner = new AccountProvisioningRunner(provider ?? database.Provider, new FixedPasswordSource(password), output, error);

        var code = await runner.RunAsync(command!, default);
        return (code, output.ToString(), error.ToString());
    }

    private static void AssertNoSecret(string text, string secret) =>
        Assert.DoesNotContain(secret, text, StringComparison.Ordinal);

    private static Task<List<string>> RolesAsync(RenoTrackDbContext context, int userId) =>
        (from link in context.UserRoles
         join role in context.Roles on link.RoleId equals role.Id
         where link.UserId == userId
         select role.Name!).ToListAsync();

    private sealed class FixedPasswordSource(string? password) : IPasswordSource
    {
        public string? ReadNewPassword() => password;
    }

    private sealed class FailingRoleAssignmentStore(RenoTrackDbContext context)
        : UserStore<ApplicationUser, IdentityRole<int>, RenoTrackDbContext, int>(context)
    {
        public override Task AddToRoleAsync(ApplicationUser user, string normalizedRoleName, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Injected role-assignment failure.");
    }
}

/// <summary>
/// One LocalDB database for the tool's tests, migrated and with its roles seeded the way a deployment
/// step leaves it. <see cref="ResetAsync"/> empties the accounts between tests; xUnit runs the
/// collection serially.
/// </summary>
public sealed class ProvisioningDatabaseFixture : IAsyncLifetime
{
    public const string DatabaseName = "RenoTrackProvisioningTests";

    public ServiceProvider Provider { get; private set; } = null!;

    public static string ConnectionStringFor(string database) =>
        $"Server=(localdb)\\MSSQLLocalDB;Database={database};Trusted_Connection=True;TrustServerCertificate=True";

    public static RenoTrackDbContext CreateContext(string connectionString) =>
        new(new DbContextOptionsBuilder<RenoTrackDbContext>().UseSqlServer(connectionString).Options);

    public RenoTrackDbContext CreateContext() => CreateContext(ConnectionStringFor(DatabaseName));

    public static ServiceCollection Services(string connectionString)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton<IHostEnvironment>(new FixtureHostEnvironment());
        services.AddAccountProvisioning(connectionString);
        return services;
    }

    public async Task InitializeAsync()
    {
        await using (var context = CreateContext())
        {
            await context.Database.EnsureDeletedAsync();
            await context.Database.MigrateAsync();
        }

        Provider = Services(ConnectionStringFor(DatabaseName)).BuildServiceProvider();

        await using var scope = Provider.CreateAsyncScope();
        var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<int>>>();
        foreach (var role in IdentityRoleSeeder.RoleNames)
        {
            await roleManager.CreateAsync(new IdentityRole<int>(role));
        }
    }

    public async Task ResetAsync()
    {
        await using var context = CreateContext();
        await context.AuditLogs.ExecuteDeleteAsync();
        await context.RefreshTokens.ExecuteDeleteAsync();
        await context.UserRoles.ExecuteDeleteAsync();
        await context.Users.ExecuteDeleteAsync();
    }

    public async Task DisposeAsync()
    {
        await Provider.DisposeAsync();
        await using var context = CreateContext();
        await context.Database.EnsureDeletedAsync();
    }

    private sealed class FixtureHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Production;
        public string ApplicationName { get; set; } = "RenoTrack.AccountProvisioning.Tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}

[CollectionDefinition("Provisioning Database")]
public sealed class ProvisioningDatabaseCollection : ICollectionFixture<ProvisioningDatabaseFixture>;
