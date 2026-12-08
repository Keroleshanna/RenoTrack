using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RenoTrack.Api.RateLimiting;
using RenoTrack.Api.Security;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Api.Tests.Leads;

/// <summary>
/// The website intake key and the visitor address over real HTTP (D118).
/// </summary>
/// <remarks>
/// <c>TestServer</c> supplies no connection address, so every request without a believed visitor
/// header shares one bucket. That is what makes "the header was ignored" observable here: different
/// claimed visitors still run into one limit. Keys are generated per run and compared through
/// booleans, so a failing assertion cannot print one.
/// </remarks>
[Collection("Api")]
public sealed class LeadIntakeKeyEndpointTests(RenoTrackApiFactory factory)
{
    private const int TestPermitLimit = 2;
    private const string VisitorA = "203.0.113.7";
    private const string VisitorB = "203.0.113.8";

    private static readonly string ConfiguredKey = NewKey();
    private static readonly string WrongKey = NewKey();

    // ---- The key ---------------------------------------------------------------

    [Fact]
    public async Task Without_a_configured_key_the_endpoint_stays_anonymous()
    {
        using var host = Host(configuredKey: null);
        using var client = Client(host);

        Assert.Equal(HttpStatusCode.Created, (await SubmitAsync(client)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await SubmitAsync(client, WrongKey)).StatusCode);
    }

    [Fact]
    public async Task With_a_configured_key_a_valid_credential_is_accepted_and_the_lead_is_stored()
    {
        using var host = Host(ConfiguredKey);
        using var client = Client(host);
        var email = NewEmail();

        var response = await SubmitAsync(client, ConfiguredKey, VisitorA, email);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Empty(await response.Content.ReadAsStringAsync());
        Assert.True(await LeadExistsAsync(email));
    }

    [Theory]
    [InlineData("missing")]
    [InlineData("empty")]
    [InlineData("wrong")]
    [InlineData("truncated")]
    [InlineData("different case")]
    [InlineData("sent twice")]
    public async Task With_a_configured_key_anything_but_that_key_is_401_and_stores_nothing(string credential)
    {
        using var host = Host(ConfiguredKey);
        using var client = Client(host);
        var email = NewEmail();

        using var request = Request(key: null, VisitorA, email);
        string[] supplied = credential switch
        {
            "missing" => [],
            "empty" => [string.Empty],
            "wrong" => [WrongKey],
            "truncated" => [ConfiguredKey[..^1]],
            "different case" => [ConfiguredKey.ToLowerInvariant()],
            "sent twice" => [ConfiguredKey, ConfiguredKey],
            _ => throw new ArgumentOutOfRangeException(nameof(credential)),
        };
        if (supplied.Length > 0)
        {
            request.Headers.TryAddWithoutValidation(LeadIntakeOptions.KeyHeaderName, supplied);
        }

        var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(StatusCodes.Status401Unauthorized, problem.GetProperty("status").GetInt32());
        Assert.False(await LeadExistsAsync(email));
    }

    /// <summary>The credential is checked before the body is read, so a refusal says nothing about fields.</summary>
    [Fact]
    public async Task An_invalid_body_without_the_key_is_401_not_400()
    {
        using var host = Host(ConfiguredKey);
        using var client = Client(host);

        var response = await client.PostAsJsonAsync("/api/v1/leads", new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>The boundary is this one endpoint: no other anonymous route starts asking for the key.</summary>
    [Fact]
    public async Task A_configured_key_is_not_required_anywhere_else()
    {
        using var host = Host(ConfiguredKey);
        using var client = Client(host);

        var login = await client.PostAsJsonAsync(
            "/api/v1/auth/login",
            new { email = RenoTrackApiFactory.AdminEmail, password = RenoTrackApiFactory.AdminPassword });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);

        // 404 because the token is not real: the request reached the endpoint.
        var tokenLink = await client.GetAsync("/api/v1/public/angebote/unknown-token");
        Assert.Equal(HttpStatusCode.NotFound, tokenLink.StatusCode);
    }

    // ---- The visitor address -----------------------------------------------------

    [Fact]
    public async Task With_a_valid_key_each_visitor_has_their_own_allowance()
    {
        using var host = Host(ConfiguredKey, TestPermitLimit);
        using var client = Client(host);

        for (var i = 0; i < TestPermitLimit; i++)
        {
            Assert.Equal(HttpStatusCode.Created, (await SubmitAsync(client, ConfiguredKey, VisitorA)).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await SubmitAsync(client, ConfiguredKey, VisitorA)).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await SubmitAsync(client, ConfiguredKey, VisitorB)).StatusCode);
    }

    /// <summary>
    /// Different claimed visitors still exhaust one bucket. It also proves guessing the key is
    /// throttled: the refusal becomes 429.
    /// </summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Without_a_valid_key_the_visitor_header_is_ignored(bool keyIsConfigured)
    {
        using var host = Host(keyIsConfigured ? ConfiguredKey : null, TestPermitLimit);
        using var client = Client(host);
        var untilThrottled = keyIsConfigured ? HttpStatusCode.Unauthorized : HttpStatusCode.Created;

        for (var i = 0; i < TestPermitLimit; i++)
        {
            Assert.Equal(untilThrottled, (await SubmitAsync(client, WrongKey, $"203.0.113.{10 + i}")).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await SubmitAsync(client, WrongKey, "203.0.113.99")).StatusCode);
    }

    /// <summary>Callers without the key cannot close the form for the website's visitors.</summary>
    [Fact]
    public async Task Refused_callers_do_not_use_up_the_websites_allowance()
    {
        using var host = Host(ConfiguredKey, TestPermitLimit);
        using var client = Client(host);

        for (var i = 0; i < TestPermitLimit + 1; i++)
        {
            await SubmitAsync(client, WrongKey);
        }

        // No visitor header: the fallback bucket is the one closest to the refused callers' own.
        Assert.Equal(HttpStatusCode.Created, (await SubmitAsync(client, ConfiguredKey)).StatusCode);
    }

    /// <summary>The token-link limiter reads neither header, even beside a valid key.</summary>
    [Fact]
    public async Task The_token_link_limiter_ignores_the_key_and_the_visitor_header()
    {
        using var host = Host(ConfiguredKey, publicPermitLimit: TestPermitLimit);
        using var client = Client(host);

        for (var i = 0; i < TestPermitLimit; i++)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await ReadTokenLinkAsync(client, $"203.0.113.{20 + i}")).StatusCode);
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, (await ReadTokenLinkAsync(client, "203.0.113.98")).StatusCode);
    }

    // ---- Secrecy -------------------------------------------------------------------

    /// <summary>
    /// Every level, every category, messages, state, exceptions and scopes, over an accepted, a
    /// refused, an invalid and a throttled submission.
    /// </summary>
    [Fact]
    public async Task Neither_key_appears_in_a_response_a_log_entry_or_an_audit_row()
    {
        var logs = new CapturingLoggerProvider();
        using var host = Host(ConfiguredKey, permitLimit: 2, logs: logs);
        using var client = Client(host);
        var email = NewEmail();

        using var invalid = Request(ConfiguredKey, VisitorB);
        invalid.Content = JsonContent.Create(new { name = "", phone = "", email = "" });

        HttpResponseMessage[] responses =
        [
            await SubmitAsync(client, ConfiguredKey, VisitorA, email),
            await client.SendAsync(invalid),
            await SubmitAsync(client, WrongKey),
            await SubmitAsync(client, WrongKey),
            await SubmitAsync(client, WrongKey),
        ];

        Assert.Equal(
            [HttpStatusCode.Created, HttpStatusCode.BadRequest, HttpStatusCode.Unauthorized, HttpStatusCode.Unauthorized, HttpStatusCode.TooManyRequests],
            responses.Select(response => response.StatusCode));

        var published = new List<string>();
        foreach (var response in responses)
        {
            published.Add($"{response.Headers}{response.Content.Headers}{await response.Content.ReadAsStringAsync()}");
        }

        // Not vacuous: the capture really saw Trace/Debug entries from inside these requests.
        var entries = logs.Entries;
        Assert.Contains(entries, entry => entry.Contains("Microsoft.AspNetCore.Mvc", StringComparison.Ordinal));
        Assert.Contains(entries, entry => entry.Contains("TraceId", StringComparison.Ordinal));
        published.AddRange(entries);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();
        var leadId = await dbContext.Leads.Where(lead => lead.Email == email).Select(lead => lead.Id).SingleAsync();
        var audit = await dbContext.AuditLogs.AsNoTracking()
            .Where(entry => entry.EntityType == "Lead" && entry.EntityId == leadId)
            .ToListAsync();
        Assert.NotEmpty(audit);
        published.AddRange(audit.Select(entry => entry.Details ?? string.Empty));

        Assert.False(published.Any(text => text.Contains(ConfiguredKey, StringComparison.OrdinalIgnoreCase)), "The configured key was published.");
        Assert.False(published.Any(text => text.Contains(WrongKey, StringComparison.OrdinalIgnoreCase)), "A supplied key was published.");
    }

    // ---- Helpers ---------------------------------------------------------------------

    /// <summary>Contains letters, so the "different case" refusal above is a real difference.</summary>
    private static string NewKey() => $"K{Convert.ToHexString(RandomNumberGenerator.GetBytes(32))}";

    private static string NewEmail() => $"intake-{Guid.NewGuid():N}@example.de";

    private WebApplicationFactory<Program> Host(
        string? configuredKey,
        int? permitLimit = null,
        int? publicPermitLimit = null,
        ILoggerProvider? logs = null) =>
        factory.WithWebHostBuilder(builder =>
        {
            if (configuredKey is not null)
            {
                builder.UseSetting(LeadIntakeOptions.WebsiteKeySetting, configuredKey);
            }

            if (permitLimit is { } intakeLimit)
            {
                builder.UseSetting(
                    $"{LeadIntakeRateLimitOptions.SectionName}:{nameof(LeadIntakeRateLimitOptions.PermitLimit)}",
                    $"{intakeLimit}");
            }

            if (publicPermitLimit is { } publicLimit)
            {
                builder.UseSetting(
                    $"{PublicRateLimitOptions.SectionName}:{nameof(PublicRateLimitOptions.PermitLimit)}",
                    $"{publicLimit}");
            }

            if (logs is not null)
            {
                builder.ConfigureServices(services => services.AddLogging(logging =>
                {
                    // The only sink, so Trace output reaches nothing but this test.
                    logging.ClearProviders();
                    logging.AddProvider(logs);
                    logging.Services.Configure<LoggerFilterOptions>(options => options.Rules.Add(
                        new LoggerFilterRule(logs.GetType().FullName, categoryName: null, LogLevel.Trace, filter: null)));
                }));
            }
        });

    private static HttpClient Client(WebApplicationFactory<Program> host) =>
        host.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost") });

    private static HttpRequestMessage Request(string? key, string? visitor = null, string? email = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/leads")
        {
            Content = JsonContent.Create(new
            {
                name = "Intake Case",
                phone = "+49 151 77777777",
                email = email ?? NewEmail(),
            }),
        };
        AddHeaders(request, key, visitor);
        return request;
    }

    private static void AddHeaders(HttpRequestMessage request, string? key, string? visitor)
    {
        if (key is not null)
        {
            request.Headers.Add(LeadIntakeOptions.KeyHeaderName, key);
        }

        if (visitor is not null)
        {
            request.Headers.Add(LeadIntakeOptions.VisitorAddressHeaderName, visitor);
        }
    }

    private static async Task<HttpResponseMessage> SubmitAsync(
        HttpClient client, string? key = null, string? visitor = null, string? email = null)
    {
        using var request = Request(key, visitor, email);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> ReadTokenLinkAsync(HttpClient client, string visitor)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/v1/public/angebote/unknown-token");
        AddHeaders(request, ConfiguredKey, visitor);
        return await client.SendAsync(request);
    }

    private async Task<bool> LeadExistsAsync(string email)
    {
        using var scope = factory.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>().Leads.AnyAsync(lead => lead.Email == email);
    }

    /// <summary>Message, state, exception and scopes: everything a sink could write.</summary>
    private sealed class CapturingLoggerProvider : ILoggerProvider, ISupportExternalScope
    {
        private readonly List<string> _entries = [];
        private readonly Lock _sync = new();
        private IExternalScopeProvider _scopes = new LoggerExternalScopeProvider();

        public IReadOnlyList<string> Entries
        {
            get { lock (_sync) { return [.. _entries]; } }
        }

        public ILogger CreateLogger(string categoryName) => new CapturingLogger(this, categoryName);

        public void SetScopeProvider(IExternalScopeProvider scopeProvider) => _scopes = scopeProvider;

        public void Dispose()
        {
        }

        private static string Describe(object? value) => value is IEnumerable<KeyValuePair<string, object?>> pairs
            ? string.Join(", ", pairs.Select(pair => $"{pair.Key}={pair.Value}"))
            : $"{value}";

        private sealed class CapturingLogger(CapturingLoggerProvider owner, string category) : ILogger
        {
            public IDisposable? BeginScope<TState>(TState state) where TState : notnull => owner._scopes.Push(state);

            public bool IsEnabled(LogLevel logLevel) => logLevel != LogLevel.None;

            public void Log<TState>(
                LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            {
                var scopes = new List<string>();
                owner._scopes.ForEachScope((scope, list) => list.Add(Describe(scope)), scopes);

                lock (owner._sync)
                {
                    owner._entries.Add(
                        $"{category}: {formatter(state, exception)} | {Describe(state)} | {exception} | {string.Join(" => ", scopes)}");
                }
            }
        }
    }
}
