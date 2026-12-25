using System.Net;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Hosting;

/// <summary>
/// The API as the runtime package starts it (D119): the Dashboard served beside the API without changing
/// any API answer, HSTS behind a trusted proxy, and a startup that creates no role.
/// </summary>
/// <remarks>
/// Its own database and Production hosts. The Dashboard is a stand-in <c>index.html</c> in a temporary
/// web root; the real one, its script files and a real browser are CI's production rehearsal.
/// </remarks>
public sealed class ProductionHostTests(ProductionHostTests.Hosts hosts) : IClassFixture<ProductionHostTests.Hosts>
{
    private const string Page = "<!doctype html><title>Dashboard stand-in</title>";
    private const string TrustedProxy = "10.20.30.40";

    [Theory]
    [InlineData("/")]
    [InlineData("/leads/5")]
    [InlineData("/angebote/7")]
    [InlineData("/benutzer")]
    [InlineData("/konto/passwort")]
    [InlineData("/apiary")]
    public async Task A_dashboard_address_answers_with_the_page_and_is_revalidated(string path)
    {
        var response = await hosts.PackagedClient.GetAsync(path);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("no-cache", response.Headers.CacheControl?.ToString());
        Assert.Equal(Page, await response.Content.ReadAsStringAsync());

        var head = await hosts.PackagedClient.SendAsync(new HttpRequestMessage(HttpMethod.Head, path));
        Assert.Equal(HttpStatusCode.OK, head.StatusCode);
    }

    [Theory]
    [InlineData("GET", "/api")]
    [InlineData("GET", "/api/v1/unknown")]
    [InlineData("GET", "/API/v1/unknown")]
    [InlineData("GET", "/%61pi/v1/unknown")]
    [InlineData("POST", "/api/v1/unknown")]
    [InlineData("GET", "/main-REMOVED.js")]
    [InlineData("POST", "/leads/5")]
    public async Task Everything_else_unknown_stays_404(string method, string path)
    {
        var response = await hosts.PackagedClient.SendAsync(new HttpRequestMessage(new HttpMethod(method), path));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.DoesNotContain("Dashboard stand-in", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    /// <summary>
    /// The deep link is a page, so only GET and HEAD reach it. Any other method gets exactly what the API
    /// gives without a Dashboard: an empty 404, with no trace of the page.
    /// </summary>
    [Theory]
    [InlineData("POST")]
    [InlineData("PUT")]
    [InlineData("PATCH")]
    [InlineData("DELETE")]
    [InlineData("OPTIONS")]
    [InlineData("PROPFIND")]
    public async Task Another_method_on_a_dashboard_address_is_the_same_empty_404_as_without_it(string method)
    {
        foreach (var path in new[] { "/", "/leads/5" })
        {
            var packaged = await hosts.PackagedClient.SendAsync(new HttpRequestMessage(new HttpMethod(method), path));
            var apiOnly = await hosts.ApiOnlyClient.SendAsync(new HttpRequestMessage(new HttpMethod(method), path));

            Assert.Equal(HttpStatusCode.NotFound, packaged.StatusCode);
            Assert.Empty(await packaged.Content.ReadAsByteArrayAsync());
            Assert.Equal(Headers(apiOnly), Headers(packaged));
        }

        // Every header except those a packaged Dashboard adds to all responses.
        static string[] Headers(HttpResponseMessage response) =>
            [.. response.Headers.Concat(response.Content.Headers)
                .Where(header => header.Key is not
                    ("X-Frame-Options" or "X-Content-Type-Options" or "Content-Security-Policy" or "Referrer-Policy"
                        or "Permissions-Policy"))
                .Select(header => $"{header.Key}: {string.Join(", ", header.Value)}")
                .Order(StringComparer.Ordinal)];
    }

    [Fact]
    public async Task A_wrong_method_on_an_api_route_is_405_with_and_without_the_dashboard()
    {
        foreach (var client in new[] { hosts.PackagedClient, hosts.ApiOnlyClient })
        {
            var response = await client.GetAsync("/api/v1/auth/login");

            Assert.Equal(HttpStatusCode.MethodNotAllowed, response.StatusCode);
            Assert.Equal(["POST"], response.Content.Headers.Allow);
        }
    }

    /// <summary>The token route's 404 is a handled exception, whose middleware clears earlier headers.</summary>
    [Theory]
    [InlineData("/leads/5")]
    [InlineData("/api/v1/public/angebote/unknown-token")]
    public async Task The_packaged_dashboard_cannot_be_framed_or_sniffed(string path)
    {
        var response = await hosts.PackagedClient.GetAsync(path);

        Assert.Equal(["DENY"], response.Headers.GetValues("X-Frame-Options"));
        Assert.Equal(["nosniff"], response.Headers.GetValues("X-Content-Type-Options"));
        Assert.Equal(["same-origin"], response.Headers.GetValues("Referrer-Policy"));

        // D137: scripts only from this origin, and never inline.
        var policy = Assert.Single(response.Headers.GetValues("Content-Security-Policy")).Split("; ");
        Assert.Contains("default-src 'self'", policy);
        Assert.Contains("script-src 'self'", policy);
        Assert.Contains("frame-ancestors 'none'", policy);

        Assert.Contains("camera=()", Assert.Single(response.Headers.GetValues("Permissions-Policy")), StringComparison.Ordinal);
    }

    /// <summary>D146: an answer with tokens or customer data in it is kept by no cache, refusals included.</summary>
    [Theory]
    [InlineData("/api/v1/leads")]
    [InlineData("/api/v1/nothing-here")]
    public async Task Api_answers_are_never_cached(string path)
    {
        var response = await hosts.PackagedClient.GetAsync(path);

        Assert.True(response.Headers.CacheControl?.NoStore);
    }

    [Fact]
    public async Task Without_the_dashboard_the_api_serves_no_page_and_adds_no_header()
    {
        foreach (var path in new[] { "/", "/leads/5" })
        {
            var response = await hosts.ApiOnlyClient.GetAsync(path);

            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
            Assert.False(response.Headers.Contains("X-Frame-Options"));
        }
    }

    [Fact]
    public async Task Https_responses_carry_hsts_for_30_days_without_subdomains_or_preload()
    {
        var response = await hosts.ApiOnlyClient.GetAsync("/api/v1/leads");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(["max-age=2592000"], response.Headers.GetValues("Strict-Transport-Security"));
    }

    /// <summary>
    /// The shape of a real deployment: the proxy ends TLS and speaks plain HTTP to the API. Only the
    /// proxy named in <c>TrustedForwarders</c> may say that the original request was HTTPS.
    /// </summary>
    [Theory]
    [InlineData(TrustedProxy, true)]
    [InlineData("10.20.30.41", false)]
    public async Task Behind_a_tls_terminating_proxy_hsts_follows_the_trusted_forwarded_scheme(string peer, bool expected)
    {
        var context = await hosts.Packaged.Server.SendAsync(request =>
        {
            request.Connection.RemoteIpAddress = IPAddress.Parse(peer);
            request.Request.Method = HttpMethods.Get;
            request.Request.Scheme = "http";
            request.Request.Host = new HostString("app.renotrack.test");
            request.Request.Path = "/leads/5";
            request.Request.Headers["X-Forwarded-For"] = "203.0.113.7";
            request.Request.Headers["X-Forwarded-Proto"] = "https";
        });

        Assert.Equal(expected, context.Response.Headers.ContainsKey("Strict-Transport-Security"));
    }

    [Fact]
    public async Task Development_sends_no_hsts()
    {
        await using var development = new Host("Development", hosts.EmptyWebRoot);

        var response = await ClientFor(development).GetAsync("/api/v1/leads");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.False(response.Headers.Contains("Strict-Transport-Security"));
    }

    [Fact]
    public void The_api_cannot_resolve_the_role_provisioning_service()
    {
        using var scope = hosts.ApiOnly.Services.CreateScope();

        Assert.Null(scope.ServiceProvider.GetService<RoleProvisioningService>());
    }

    [Fact]
    public async Task A_production_start_without_roles_is_refused_and_creates_none()
    {
        await using var context = CreateContext();
        await context.Roles.ExecuteDeleteAsync();
        try
        {
            await using var production = new Host("Production", hosts.EmptyWebRoot);

            var refusal = Assert.ThrowsAny<Exception>(() => _ = production.Services);

            Assert.Contains("Required Identity role(s) missing", refusal.ToString(), StringComparison.Ordinal);
            Assert.Equal(0, await context.Roles.CountAsync());
        }
        finally
        {
            await SeedRolesAsync(context);
        }
    }

    // ---- Hosts --------------------------------------------------------------------------------

    private static RenoTrackDbContext CreateContext() =>
        new(new DbContextOptionsBuilder<RenoTrackDbContext>().UseSqlServer(Host.ConnectionString).Options);

    private static HttpClient ClientFor(Host host) => host.CreateClient(new WebApplicationFactoryClientOptions
    {
        // Not localhost, which HSTS always leaves out.
        BaseAddress = new Uri("https://app.renotrack.test"),
        AllowAutoRedirect = false,
    });

    private static Task SeedRolesAsync(RenoTrackDbContext context) => context.Database.ExecuteSqlRawAsync(
        "INSERT INTO AspNetRoles (Name, NormalizedName) VALUES (N'Admin', N'ADMIN'), (N'Inspector', N'INSPECTOR')");

    public sealed class Hosts : IAsyncLifetime
    {
        private readonly string _root = Path.Combine(Path.GetTempPath(), "RenoTrackProductionHostTests", Guid.NewGuid().ToString("N"));

        public string EmptyWebRoot => Path.Combine(_root, "empty");
        public Host Packaged { get; private set; } = null!;
        public Host ApiOnly { get; private set; } = null!;
        public HttpClient PackagedClient { get; private set; } = null!;
        public HttpClient ApiOnlyClient { get; private set; } = null!;

        public async Task InitializeAsync()
        {
            await using (var context = CreateContext())
            {
                await context.Database.EnsureDeletedAsync();
                await context.Database.MigrateAsync();
                await SeedRolesAsync(context);
            }

            var packagedRoot = Path.Combine(_root, "packaged");
            Directory.CreateDirectory(packagedRoot);
            Directory.CreateDirectory(EmptyWebRoot);
            await File.WriteAllTextAsync(Path.Combine(packagedRoot, "index.html"), Page);

            Packaged = new Host("Production", packagedRoot);
            ApiOnly = new Host("Production", EmptyWebRoot);
            PackagedClient = ClientFor(Packaged);
            ApiOnlyClient = ClientFor(ApiOnly);
        }

        public async Task DisposeAsync()
        {
            await Packaged.DisposeAsync();
            await ApiOnly.DisposeAsync();

            await using var context = CreateContext();
            await context.Database.EnsureDeletedAsync();
            Directory.Delete(_root, recursive: true);
        }
    }

    public sealed class Host(string environment, string webRoot) : WebApplicationFactory<Program>
    {
        internal const string ConnectionString =
            "Server=(localdb)\\MSSQLLocalDB;Database=RenoTrackApiProductionHostTests;Trusted_Connection=True;TrustServerCertificate=True";

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment(environment);
            builder.UseWebRoot(webRoot);

            // Tests run beside a build manifest, for which MapStaticAssets adds a development-only
            // catch-all route that changes 404s and 405s. A published manifest, as in the package, has
            // none. CI's rehearsal asserts the same answers on the published files.
            builder.UseSetting("ReloadStaticAssetsAtRuntime", "false");

            builder.UseSetting("ConnectionStrings:RenoTrackDb", ConnectionString);
            builder.UseSetting(DatabaseInitializationOptions.ModeKey, nameof(DatabaseInitializationMode.Verify));
            builder.UseSetting(DevelopmentBootstrapOptions.EnabledKey, "false");
            builder.UseSetting("TrustedForwarders:KnownProxies:0", TrustedProxy);

            builder.UseSetting("Jwt:Issuer", RenoTrackApiFactory.TestIssuer);
            builder.UseSetting("Jwt:Audience", RenoTrackApiFactory.TestAudience);
            builder.UseSetting("Jwt:SigningKey", RenoTrackApiFactory.TestSigningKey);
            builder.UseSetting("FileStorage:RootPath", Path.Combine(Path.GetTempPath(), "RenoTrackProductionHostTests", "storage"));

            // Production refuses to start without email delivery. Nothing is sent by these tests.
            builder.UseSetting("Email:Enabled", "true");
            builder.UseSetting("Email:Host", "smtp.example.test");
            builder.UseSetting("Email:Port", "587");
            builder.UseSetting("Email:SecurityMode", "StartTls");
            builder.UseSetting("Email:FromAddress", "noreply@example.test");
            builder.UseSetting("Email:FromDisplayName", "Production Host Test");
            builder.UseSetting("Email:AdminRecipients:0", "admin@example.test");
            builder.UseSetting("TokenLink:PublicBaseUrl", "https://www.example.test");
        }
    }
}
