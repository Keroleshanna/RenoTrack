using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Accounts;

/// <summary>
/// D117's rule E, pinned at the level of the real host: starting the API never creates a user account
/// — not under Development with DevelopmentBootstrap disabled, not under Production. Users come only
/// from the provisioning tool (Admins) and from an authenticated Admin action (Inspectors).
/// </summary>
/// <remarks>
/// Its own database, so the shared <c>Api</c> fixture's seeded users cannot mask a startup that
/// created one. The Development start migrates and seeds roles (D63's opt-in); the Production start
/// then only verifies that same database, with the configuration a Production host requires.
/// </remarks>
public sealed class StartupCreatesNoUsersTests
{
    private const string ConnectionString =
        "Server=(localdb)\\MSSQLLocalDB;Database=RenoTrackApiStartupTests;Trusted_Connection=True;TrustServerCertificate=True";

    [Fact]
    public async Task Neither_a_development_nor_a_production_start_creates_a_user()
    {
        await using (var context = CreateContext())
        {
            await context.Database.EnsureDeletedAsync();
        }

        try
        {
            await using (var development = new StartupFactory("Development", DatabaseInitializationMode.Migrate))
            {
                _ = development.Services;
                Assert.Equal(0, await CountUsersAsync());
            }

            await using (var production = new StartupFactory("Production", DatabaseInitializationMode.Verify))
            {
                _ = production.Services;
                Assert.Equal(0, await CountUsersAsync());
            }
        }
        finally
        {
            await using var context = CreateContext();
            await context.Database.EnsureDeletedAsync();
        }
    }

    private static RenoTrackDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<RenoTrackDbContext>().UseSqlServer(ConnectionString).Options);

    private static async Task<int> CountUsersAsync()
    {
        await using var context = CreateContext();
        return await context.Users.CountAsync();
    }

    private sealed class StartupFactory(string environment, DatabaseInitializationMode mode) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            builder.UseSetting("ConnectionStrings:RenoTrackDb", ConnectionString);
            builder.UseSetting(DatabaseInitializationOptions.ModeKey, mode.ToString());
            builder.UseSetting(DevelopmentBootstrapOptions.EnabledKey, "false");

            builder.UseSetting("Jwt:Issuer", RenoTrackApiFactory.TestIssuer);
            builder.UseSetting("Jwt:Audience", RenoTrackApiFactory.TestAudience);
            builder.UseSetting("Jwt:SigningKey", RenoTrackApiFactory.TestSigningKey);
            builder.UseSetting("FileStorage:RootPath", Path.Combine(Path.GetTempPath(), "RenoTrackApiStartupTests"));

            // Production refuses to start without email delivery (EmailConfigurationVerifier). Fictional
            // values on reserved .test domains; nothing is ever sent by this test.
            builder.UseSetting("Email:Enabled", "true");
            builder.UseSetting("Email:Host", "smtp.example.test");
            builder.UseSetting("Email:Port", "587");
            builder.UseSetting("Email:SecurityMode", "StartTls");
            builder.UseSetting("Email:FromAddress", "noreply@example.test");
            builder.UseSetting("Email:FromDisplayName", "Startup Test");
            builder.UseSetting("Email:AdminRecipients:0", "admin@example.test");
            builder.UseSetting("TokenLink:PublicBaseUrl", "https://www.example.test");
        }
    }
}
