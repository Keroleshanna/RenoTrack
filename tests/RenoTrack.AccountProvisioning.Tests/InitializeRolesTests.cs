using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.AccountProvisioning.Tests;

/// <summary>
/// <c>initialize-roles</c> against real LocalDB (D119): the migration history is checked before anything
/// is written, exactly two roles appear or none, and no account and no schema change ever does.
/// </summary>
/// <remarks>
/// Its own database, rebuilt per test, because these tests damage the history on purpose. It still shares
/// the collection with <see cref="AccountProvisioningRunnerTests"/>, so the two never run at the same
/// time: dropping a database through EF Core clears every connection pool in the process, and the role
/// transaction relies on the pool handing back its enlisted connection.
/// </remarks>
[Collection("Provisioning Database")]
public sealed class InitializeRolesTests : IAsyncLifetime
{
    private static readonly string ConnectionString =
        ProvisioningDatabaseFixture.ConnectionStringFor("RenoTrackProvisioningRoleTests");

    private static readonly string[] BothRoles = ["Admin", "Inspector"];

    public async Task InitializeAsync()
    {
        await using var context = CreateContext();
        await context.Database.EnsureDeletedAsync();
        await context.Database.MigrateAsync();
    }

    public async Task DisposeAsync()
    {
        await using var context = CreateContext();
        await context.Database.EnsureDeletedAsync();
    }

    [Fact]
    public async Task A_migrated_database_gets_exactly_the_two_roles_no_user_and_no_schema_change()
    {
        var schemaBefore = await SchemaAsync();

        var (code, output, error) = await RunAsync();

        AssertSucceeded((code, output, error));
        Assert.Empty(error);
        Assert.Contains("No account was created", output, StringComparison.Ordinal);
        Assert.Equal(BothRoles, await RolesAsync());
        Assert.Equal(0, await UserCountAsync());
        Assert.Equal(schemaBefore, await SchemaAsync());
    }

    [Fact]
    public async Task Running_it_again_changes_nothing()
    {
        AssertSucceeded(await RunAsync());
        var before = await RoleRowsAsync();

        for (var run = 0; run < 3; run++)
        {
            AssertSucceeded(await RunAsync());
        }

        Assert.Equal(before, await RoleRowsAsync());
        Assert.Equal(0, await UserCountAsync());
    }

    [Fact]
    public async Task A_database_holding_one_role_gets_only_the_missing_one()
    {
        await ExecuteAsync("INSERT INTO AspNetRoles (Name, NormalizedName) VALUES (N'Inspector', N'INSPECTOR')");
        var existing = Assert.Single(await RoleRowsAsync());

        AssertSucceeded(await RunAsync());

        Assert.Equal(BothRoles, await RolesAsync());
        Assert.Contains(existing, await RoleRowsAsync());
    }

    [Fact]
    public async Task A_missing_database_is_refused_and_not_created()
    {
        await using (var context = CreateContext())
        {
            await context.Database.EnsureDeletedAsync();
        }

        var (code, _, error) = await RunAsync();

        Assert.Equal(ProvisioningExitCodes.DatabaseNotReady, code);
        Assert.Contains("Cannot connect", error, StringComparison.Ordinal);
        await using var after = CreateContext();
        Assert.False(await after.Database.CanConnectAsync());
    }

    /// <summary>The schema is complete, so only the history check can refuse this one.</summary>
    [Fact]
    public async Task A_database_without_migration_history_is_refused_before_any_write()
    {
        await ExecuteAsync("DROP TABLE __EFMigrationsHistory");
        await AssertRefusedUntouchedAsync("missing");
    }

    [Fact]
    public async Task A_database_behind_this_version_is_refused_before_any_write()
    {
        await using (var context = CreateContext())
        {
            var secondLast = context.Database.GetMigrations().ToList()[^2];
            await context.GetService<IMigrator>().MigrateAsync(secondLast);
        }

        await AssertRefusedUntouchedAsync("missing 1 migration(s)");
    }

    [Fact]
    public async Task A_database_ahead_of_this_version_is_refused_before_any_write()
    {
        await ExecuteAsync(
            "INSERT INTO __EFMigrationsHistory (MigrationId, ProductVersion) VALUES (N'29990101000000_FromANewerVersion', N'10.0.0')");
        await AssertRefusedUntouchedAsync("newer than this build");
    }

    /// <summary>
    /// The first role is written and the second refused: the transaction must take the first one back.
    /// The seeder alone would leave it, since it commits each role separately (D55).
    /// </summary>
    [Fact]
    public async Task A_failure_on_the_second_role_leaves_neither()
    {
        var services = ProvisioningDatabaseFixture.Services(ConnectionString);
        services.AddScoped<IRoleValidator<IdentityRole<int>>, InspectorRefusingValidator>();

        var (code, _, error) = await RunAsync(services);

        Assert.Equal(ProvisioningExitCodes.DatabaseNotReady, code);
        Assert.Contains("Injected refusal", error, StringComparison.Ordinal);
        Assert.Empty(await RolesAsync());

        AssertSucceeded(await RunAsync());
        Assert.Equal(BothRoles, await RolesAsync());
    }

    /// <summary>Several rounds from empty: one green race proves only that it can succeed (CLAUDE.md §14).</summary>
    /// <remarks>
    /// Both settings, because EF creates a database with row versioning on and a DBA's
    /// <c>CREATE DATABASE</c> leaves it off. Only with it off do reads wait on another run's rows.
    /// </remarks>
    [Theory]
    [InlineData("ON")]
    [InlineData("OFF")]
    public async Task Concurrent_runs_all_succeed_and_create_the_roles_once(string readCommittedSnapshot)
    {
        await ExecuteAsync($"ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT {readCommittedSnapshot} WITH ROLLBACK IMMEDIATE");
        SqlConnection.ClearAllPools();

        for (var round = 0; round < 10; round++)
        {
            await ExecuteAsync("DELETE FROM AspNetRoles");

            var results = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(() => RunAsync())));

            Assert.All(results, AssertSucceeded);
            Assert.Equal(BothRoles, await RolesAsync());
        }

        Assert.Equal(0, await UserCountAsync());
    }

    // ---- Helpers ------------------------------------------------------------------------------

    /// <summary>Exit code 0 and nothing else; a failure shows what the tool wrote to its error output.</summary>
    private static void AssertSucceeded((int Code, string Output, string Error) result) =>
        Assert.True(result.Code == ProvisioningExitCodes.Success, $"Exit code {result.Code}: {result.Error}");

    private static async Task AssertRefusedUntouchedAsync(string expectedMessage)
    {
        var schemaBefore = await SchemaAsync();

        var (code, _, error) = await RunAsync();

        Assert.Equal(ProvisioningExitCodes.DatabaseNotReady, code);
        Assert.Contains(expectedMessage, error, StringComparison.Ordinal);
        Assert.Empty(await RolesAsync());
        Assert.Equal(schemaBefore, await SchemaAsync());
    }

    private static async Task<(int Code, string Output, string Error)> RunAsync(ServiceCollection? services = null)
    {
        Assert.True(ProvisioningCommandLine.TryParse(["initialize-roles"], out var command, out _));

        await using var provider = (services ?? ProvisioningDatabaseFixture.Services(ConnectionString)).BuildServiceProvider();
        var output = new StringWriter();
        var error = new StringWriter();
        var code = await new AccountProvisioningRunner(provider, new NoPasswordSource(), output, error).RunAsync(command!, default);

        return (code, output.ToString(), error.ToString());
    }

    private static RenoTrackDbContext CreateContext() => ProvisioningDatabaseFixture.CreateContext(ConnectionString);

    private static async Task ExecuteAsync(string sql)
    {
        await using var context = CreateContext();
        await context.Database.ExecuteSqlRawAsync(sql);
    }

    private static async Task<List<string>> RolesAsync()
    {
        await using var context = CreateContext();
        return await context.Roles.OrderBy(role => role.Name).Select(role => role.Name!).ToListAsync();
    }

    private static async Task<List<(int, string?)>> RoleRowsAsync()
    {
        await using var context = CreateContext();
        var roles = await context.Roles.AsNoTracking().OrderBy(role => role.Id).ToListAsync();
        return [.. roles.Select(role => (role.Id, role.ConcurrencyStamp))];
    }

    private static async Task<int> UserCountAsync()
    {
        await using var context = CreateContext();
        // By SQL: one test leaves the schema a migration behind the model.
        return await context.Database.SqlQueryRaw<int>("SELECT COUNT(*) AS [Value] FROM AspNetUsers").SingleAsync();
    }

    /// <summary>Every table, index-bearing object and column, with the time each object last changed.</summary>
    private static async Task<List<string>> SchemaAsync()
    {
        await using var context = CreateContext();
        return await context.Database.SqlQueryRaw<string>(
            """
            SELECT CONCAT(o.name, '|', CONVERT(varchar(30), o.modify_date, 126), '|', c.name) AS [Value]
            FROM sys.objects o LEFT JOIN sys.columns c ON c.object_id = o.object_id
            WHERE o.is_ms_shipped = 0
            """).OrderBy(row => row).ToListAsync();
    }

    private sealed class NoPasswordSource : IPasswordSource
    {
        public string? ReadNewPassword() => throw new InvalidOperationException("initialize-roles must never ask for a password.");
    }

    private sealed class InspectorRefusingValidator : IRoleValidator<IdentityRole<int>>
    {
        public Task<IdentityResult> ValidateAsync(RoleManager<IdentityRole<int>> manager, IdentityRole<int> role) =>
            Task.FromResult(role.Name == IdentityRoleSeeder.InspectorRole
                ? IdentityResult.Failed(new IdentityError { Code = "Injected", Description = "Injected refusal" })
                : IdentityResult.Success);
    }
}
