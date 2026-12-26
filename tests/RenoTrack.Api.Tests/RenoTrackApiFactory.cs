using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Api.RateLimiting;
using RenoTrack.Infrastructure.Documents;
using RenoTrack.Infrastructure.FileStorage;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.TokenLinks;

namespace RenoTrack.Api.Tests;

/// <summary>
/// Boots the real RenoTrack.Api application in-process (the actual Program.cs, not a hand-rolled
/// approximation of it) so tests exercise the genuine HTTP pipeline: routing, model binding,
/// authorization, and error handling. Real SQL Server LocalDB backs it, never the EF Core InMemory
/// provider — the same standing decision that governs RenoTrack.Infrastructure.Tests (D40),
/// applied here for the additional reason that Identity's UserManager/password hashing needs a
/// real store to be meaningful.
/// </summary>
/// <remarks>
/// The schema is created with <c>Database.MigrateAsync()</c>, deliberately not
/// <c>EnsureCreatedAsync()</c> (which RenoTrack.Infrastructure.Tests' own fixture uses). The two
/// projects have different responsibilities: Infrastructure.Tests constructs a DbContext directly
/// and never runs Program.cs, so it has no production startup path to stay faithful to. This
/// project boots the real application, which in production will always run against a migrated
/// database. Migrating here also keeps the fixture correct under either outcome of the still-open
/// migration-application decision (Phase 4's final slice): if startup migrates, this call is an
/// idempotent no-op; if CI/CD migrates, this call faithfully plays that role. EnsureCreated would
/// break under the former, since it never writes __EFMigrationsHistory.
/// </remarks>
public sealed class RenoTrackApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    /// <summary>
    /// Deliberately a different database from RenoTrack.Infrastructure.Tests' so the two suites can
    /// never interfere, including when their test processes run concurrently.
    /// </summary>
    private const string ConnectionString =
        "Server=(localdb)\\MSSQLLocalDB;Database=RenoTrackApiTests;Trusted_Connection=True;TrustServerCertificate=True";

    public const string PublicBaseUrl = "https://kunden.example.test";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Development is what the real Program.cs gates MapOpenApi/MapScalarApiReference behind,
        // and WebApplicationFactory would otherwise default the host to Production.
        builder.UseEnvironment("Development");

        builder.UseSetting("ConnectionStrings:RenoTrackDb", ConnectionString);

        // Supplied here, never read from appsettings.Development.json — that file is gitignored
        // (it holds a real signing key), so depending on it would make these tests pass locally and
        // fail in CI's fresh clone, where AddJwtAuthentication would throw at startup. Test
        // configuration must come from the test project itself.
        builder.UseSetting($"{JwtOptions.SectionName}:{nameof(JwtOptions.Issuer)}", TestIssuer);
        builder.UseSetting($"{JwtOptions.SectionName}:{nameof(JwtOptions.Audience)}", TestAudience);
        builder.UseSetting($"{JwtOptions.SectionName}:{nameof(JwtOptions.SigningKey)}", TestSigningKey);

        // Each run gets its own storage root, deleted on teardown, so uploaded files never leak
        // between runs and a test can assert on the real directory's contents.
        builder.UseSetting($"{FileStorageOptions.SectionName}:{nameof(FileStorageOptions.RootPath)}", StorageRoot);

        // Sending an invoice renders and archives its PDF (Phase 14 Slice 3a, D113), which needs the
        // issuing company's legal identity. Fictional, as every fixture in this repository is (D100);
        // supplied here rather than from a machine's configuration, for the JWT settings' reason.
        // InvoiceDocumentEndpointsTests removes it deliberately to prove the 500 classification.
        builder.UseSetting($"{CompanyLegalIdentityOptions.SectionName}:{nameof(CompanyLegalIdentityOptions.LegalName)}", "Musterbetrieb Beispiel GmbH (Testdaten)");
        builder.UseSetting($"{CompanyLegalIdentityOptions.SectionName}:{nameof(CompanyLegalIdentityOptions.StreetAddress)}", "Teststraße 1");
        builder.UseSetting($"{CompanyLegalIdentityOptions.SectionName}:{nameof(CompanyLegalIdentityOptions.PostalCode)}", "00000");
        builder.UseSetting($"{CompanyLegalIdentityOptions.SectionName}:{nameof(CompanyLegalIdentityOptions.Locality)}", "Testort");
        builder.UseSetting($"{CompanyLegalIdentityOptions.SectionName}:{nameof(CompanyLegalIdentityOptions.TaxNumber)}", "00/000/00000");

        // A WhatsApp message carries the customer's link (D163), so it needs the customers' address.
        builder.UseSetting($"{TokenLinkOptions.SectionName}:{nameof(TokenLinkOptions.PublicBaseUrl)}", PublicBaseUrl);

        // The public rate limiter partitions by client IP, and TestServer supplies none — so every
        // test in this collection shares one bucket. At the production limit of 30/minute the public
        // endpoint tests would throttle each other and fail for reasons unrelated to what they
        // assert. Raised here rather than disabled, so the limiter is still genuinely in the
        // pipeline for every test; PublicRateLimitEndpointTests overrides it back down to exercise
        // rejection deliberately.
        builder.UseSetting($"{PublicRateLimitOptions.SectionName}:{nameof(PublicRateLimitOptions.PermitLimit)}", "10000");

        // The contact form's own policy (Slice 7), raised for exactly the same reason and in exactly
        // the same way. At its production limit of five per ten minutes the sixth Lead created by
        // any test in this collection would be a 429 — which is precisely what happened when the
        // policy was first added, and is also the honest preview of a deployment that puts the API
        // behind a proxy without naming it in TrustedForwarders.
        // LeadIntakeRateLimitEndpointTests overrides it back down to exercise rejection deliberately.
        builder.UseSetting($"{LeadIntakeRateLimitOptions.SectionName}:{nameof(LeadIntakeRateLimitOptions.PermitLimit)}", "10000");

        // Signing in (D128), for the same reason: nearly every test here logs in from one address.
        builder.UseSetting($"{LoginRateLimitOptions.SectionName}:{nameof(LoginRateLimitOptions.PermitLimit)}", "10000");

        // Migrate, because this fixture needs the Identity roles seeded and, as of D63, normal
        // startup no longer seeds them — Verify would fail on a database that has never been
        // initialized. This is a real requirement of the harness, not routing the test lifecycle
        // through the production initializer for consistency's sake: D58 is unchanged, and
        // InitializeAsync below still owns this database's lifetime with its own
        // EnsureDeleted/Migrate. The host is Development here, so the Production guard does not
        // apply; that guard is proven separately, against a Production host, in
        // DatabaseInitializerTests.
        builder.UseSetting(
            DatabaseInitializationOptions.ModeKey,
            nameof(DatabaseInitializationMode.Migrate));

        // Explicitly off, never merely left unconfigured (D64). The host is Development here, which
        // is exactly the environment in which WebApplication.CreateBuilder loads the API project's
        // user secrets — so a developer who has set DevelopmentBootstrap passwords on their own
        // machine would otherwise have accounts provisioned into this test database, making these
        // tests behave differently locally than in CI's fresh clone. Same reasoning as the JWT
        // settings above: test configuration comes from the test project, never from a machine.
        builder.UseSetting(DevelopmentBootstrapOptions.EnabledKey, "false");
    }

    /// <summary>
    /// Where <see cref="LocalDiskFileStorage"/> writes during this test run. Unique per factory
    /// instance so a parallel run of another suite cannot collide with it.
    /// </summary>
    public string StorageRoot { get; } =
        Path.Combine(Path.GetTempPath(), "RenoTrackApiTests", Guid.NewGuid().ToString("N"));

    /// <summary>
    /// Test-only JWT settings. <see cref="TestSigningKey"/> is what
    /// <c>AuthenticationTests</c> signs its deliberately-expired token with, so that token is
    /// rejected for expiry rather than for a bad signature — which is the only way that test
    /// proves what it claims to.
    /// </summary>
    public const string TestIssuer = "RenoTrack.Api.Tests";
    public const string TestAudience = "RenoTrack.Api.Tests";
    public const string TestSigningKey = "api-tests-signing-key-long-enough-for-hmac-sha256";

    /// <summary>Known-password test users, seeded once per run by <see cref="InitializeAsync"/>.</summary>
    public const string AdminEmail = "admin@renotrack.test";
    public const string AdminPassword = "Admin#Pass123";
    public const string InspectorEmail = "inspector@renotrack.test";
    public const string InspectorPassword = "Inspector#Pass123";

    /// <summary>Seeded with <c>IsActive = false</c> — proves a deactivated account cannot log in.</summary>
    public const string InactiveEmail = "inactive@renotrack.test";
    public const string InactivePassword = "Inactive#Pass123";

    /// <summary>
    /// Dedicated to the lockout test so repeated deliberate failures cannot leave another test's
    /// user locked out — these tests share one database and run serially.
    /// </summary>
    public const string LockoutEmail = "lockout@renotrack.test";
    public const string LockoutPassword = "Lockout#Pass123";

    /// <summary>
    /// A second Inspector, so scoping tests can prove one Inspector cannot see another's Leads —
    /// which a single seeded Inspector could never demonstrate.
    /// </summary>
    public const string SecondInspectorEmail = "inspector2@renotrack.test";
    public const string SecondInspectorPassword = "Inspector2#Pass123";

    /// <summary>
    /// Deliberately assigned <b>no role at all</b>. Exists to prove the authorization path fails
    /// secure: an account that is authenticated but holds neither role must be refused, never
    /// silently treated as unrestricted.
    /// </summary>
    public const string NoRoleEmail = "norole@renotrack.test";
    public const string NoRolePassword = "NoRole#Pass123";

    /// <summary>
    /// Holds <b>both</b> Admin and Inspector — a mis-provisioned account. Exists so the fail-secure
    /// scope helper's "narrower role wins" rule is pinned by a test rather than by argument.
    /// </summary>
    public const string DualRoleEmail = "dualrole@renotrack.test";
    public const string DualRolePassword = "DualRole#Pass123";

    public async Task InitializeAsync()
    {
        // This fixture owns the database's lifetime (D58): dropped and migrated here, before the host
        // is ever created. Startup does not depend on that ordering as of D63 — Migrate mode applies
        // migrations itself — but recreating the database per run is this fixture's job, not the
        // initializer's, and doing it first keeps the host's own initialization a no-op rather than
        // the thing that creates the schema.
        await using var context = CreateDbContext();
        await context.Database.EnsureDeletedAsync();
        await context.Database.MigrateAsync();

        // Touching Services starts the host, which runs DatabaseInitializer (D63). ConfigureWebHost
        // sets Database:Mode=Migrate, so this is where migrations are confirmed applied and the
        // Admin/Inspector roles are seeded — normal startup no longer seeds roles, so without that
        // setting Verify would refuse to start against this freshly-created database. The roles
        // therefore exist before any user below is assigned to one.
        using var scope = Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();

        await SeedUserAsync(userManager, AdminEmail, AdminPassword, "Test Admin", "Admin", isActive: true);
        await SeedUserAsync(userManager, InspectorEmail, InspectorPassword, "Test Inspector", "Inspector", isActive: true);
        await SeedUserAsync(userManager, InactiveEmail, InactivePassword, "Inactive User", "Inspector", isActive: false);
        await SeedUserAsync(userManager, LockoutEmail, LockoutPassword, "Lockout User", "Inspector", isActive: true);
        await SeedUserAsync(userManager, SecondInspectorEmail, SecondInspectorPassword, "Second Inspector", "Inspector", isActive: true);
        await SeedUserAsync(userManager, NoRoleEmail, NoRolePassword, "No Role User", role: null, isActive: true);

        // Seeded as an Inspector and then *also* given Admin, producing the mis-provisioned account
        // LeadsController.RequestingInspectorId() exists to handle safely: when both rules could
        // apply, the narrower one must win. Adding the second role here rather than widening
        // SeedUserAsync's signature keeps this to the one case that needs it.
        await SeedUserAsync(userManager, DualRoleEmail, DualRolePassword, "Dual Role User", IdentityRoleSeeder.InspectorRole, isActive: true);
        var dualRoleUser = await userManager.FindByEmailAsync(DualRoleEmail)
            ?? throw new InvalidOperationException($"Test user '{DualRoleEmail}' was not seeded.");
        await userManager.AddToRoleAsync(dualRoleUser, IdentityRoleSeeder.AdminRole);
    }

    /// <summary>Resolves a seeded user's id, so tests can assign Leads to a real Inspector.</summary>
    public async Task<int> GetUserIdAsync(string email)
    {
        using var scope = Services.CreateScope();
        var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();

        var user = await userManager.FindByEmailAsync(email)
            ?? throw new InvalidOperationException($"Test user '{email}' was not seeded.");

        return user.Id;
    }

    /// <summary>
    /// Uses the real <see cref="UserManager{TUser}"/> — real password hashing, real role assignment,
    /// no shortcut around Identity (D58). A test that authenticated against a hand-built hash would
    /// prove nothing about whether login actually works.
    /// </summary>
    private static async Task SeedUserAsync(
        UserManager<ApplicationUser> userManager,
        string email,
        string password,
        string name,
        string? role,
        bool isActive)
    {
        var user = new ApplicationUser
        {
            UserName = email,
            Email = email,
            Name = name,
            IsActive = isActive,
            EmailConfirmed = true,
        };

        var result = await userManager.CreateAsync(user, password);

        if (!result.Succeeded)
        {
            throw new InvalidOperationException(
                $"Failed to seed test user '{email}': {string.Join(", ", result.Errors.Select(e => e.Description))}");
        }

        if (role is not null)
        {
            await userManager.AddToRoleAsync(user, role);
        }
    }

    public new async Task DisposeAsync()
    {
        await using (var context = CreateDbContext())
        {
            await context.Database.EnsureDeletedAsync();
        }

        if (Directory.Exists(StorageRoot))
        {
            Directory.Delete(StorageRoot, recursive: true);
        }

        await base.DisposeAsync();
    }

    private static RenoTrackDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<RenoTrackDbContext>()
            .UseSqlServer(ConnectionString)
            .Options;
        return new RenoTrackDbContext(options);
    }
}

/// <summary>
/// Every API test class shares one factory and one database via this collection, so the schema is
/// built once per run and xUnit runs these tests serially rather than in parallel against the same
/// LocalDB instance — mirroring RenoTrack.Infrastructure.Tests' collection fixture.
/// </summary>
[CollectionDefinition("Api")]
public sealed class ApiTestCollection : ICollectionFixture<RenoTrackApiFactory>;
