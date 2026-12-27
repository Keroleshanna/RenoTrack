using System.Diagnostics;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using RenoTrack.Api.Auth;
using RenoTrack.Api.Branding;
using RenoTrack.Api.ErrorHandling;
using RenoTrack.Api.Hosting;
using RenoTrack.Api.OpenApi;
using RenoTrack.Api.RateLimiting;
using RenoTrack.Api.Security;
using RenoTrack.Application;
using RenoTrack.Infrastructure;
using RenoTrack.Infrastructure.Documents;
using RenoTrack.Infrastructure.Email;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Retention;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.

// Load-bearing, not tidiness: stops ASP.NET creating the per-request logging scope whose RequestPath
// is the customer's token on /api/v1/public/angebote/{token}. RouteDiagnostics redacts this API's own
// messages, but the framework creates that scope before routing runs, so every warning or error
// logged during a token request — a mapped 404/410/409, an email-delivery warning — would otherwise
// carry the credential to any sink that writes scopes: on Windows, the Application event log by
// default. Post-configuration, so no appsettings.json or environment value can undo it. See
// HostingRequestScopeSuppression.
builder.Services.AddSingleton<IPostConfigureOptions<LoggerFilterOptions>, HostingRequestScopeSuppression>();

builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);
builder.Services.AddJwtAuthentication(builder.Configuration);

// RFC 7807 error responses (Architecture.md §5.3). CustomizeProblemDetails is applied here rather
// than inside ProblemDetailsExceptionHandler so traceId is present on *every* ProblemDetails
// response, including ones ASP.NET produces itself with no exception involved (e.g. model-binding
// 400s), which a handler-only approach would miss.
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = context =>
    {
        // Not Request.Path directly: on a route whose path segment is a customer token, the raw
        // path is a credential, and error responses are retained by proxies, telemetry and support
        // tooling far more widely than the requests that produced them (RouteDiagnostics).
        // Every other route is unaffected and still reports its real path.
        context.ProblemDetails.Instance ??= RouteDiagnostics.SafeInstance(context.HttpContext);
        context.ProblemDetails.Extensions["traceId"] =
            Activity.Current?.Id ?? context.HttpContext.TraceIdentifier;
    };
});
builder.Services.AddExceptionHandler<ProblemDetailsExceptionHandler>();

// Abuse protection for the anonymous token-link surface (Architecture.md §12, D65). Scoped to the
// public controller by an opt-in named policy, so no internal route can inherit it by accident.
builder.Services.AddApiRateLimiting(builder.Configuration);

// The trust boundary D65 declined to invent, supplied by D97 now that the Website renders the
// customer page server-side. Built here so a malformed proxy entry fails startup rather than
// silently shrinking the trust list — a limiter that looks configured and is not would be worse
// than one that is openly unconfigured.
var trustedForwarders = builder.Configuration.GetSection(TrustedForwardersOptions.SectionName)
    .Get<TrustedForwardersOptions>() ?? new TrustedForwardersOptions();
var forwardedHeadersOptions = trustedForwarders.Build();

// The company's name and logo on the sign-in page and in the navigation (D145). Read once, here.
var branding = CompanyBranding.Load(
    builder.Configuration.GetSection(BrandingOptions.SectionName).Get<BrandingOptions>() ?? new BrandingOptions());
builder.Services.AddSingleton(branding);

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        // Enums serialize as names ("Website"), not ordinals (0). Three reasons, in order of
        // weight: an ordinal contract silently changes meaning if anyone reorders an enum, which is
        // an invisible breaking change for every existing client; the database already stores these
        // same enums as strings for exactly the readability reason ERD.md gives; and every project
        // document refers to statuses by name, so a numeric wire format would be the only place in
        // the system where they are not.
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
    });
// Learn more about configuring OpenAPI at https://aka.ms/aspnet/openapi
builder.Services.AddOpenApi(options =>
{
    options.AddDocumentTransformer<BearerSecuritySchemeTransformer>();
});

var app = builder.Build();

// Restores ASP.NET's per-request Activity, and with it TraceId/SpanId on every log entry and the W3C
// ProblemDetails traceId, which the scope suppression above would otherwise take away. It listens to
// the activity source only and changes no logging rule, so the token-bearing RequestPath scope stays
// gone. See RequestActivityTracing.
RequestActivityTracing.Enable(app);

foreach (var problem in branding.Problems)
{
    app.Logger.LogWarning("A configured branding picture is not shown. {Problem}", problem);
}

foreach (var warning in app.Services.GetRequiredService<CompanyLegalIdentityOptions>().StartupWarnings())
{
    app.Logger.LogWarning("{Warning}", warning);
}

// Said on every start, because a privacy notice may promise this erasure (BR-17, D165).
if (!app.Environment.IsDevelopment() && !app.Services.GetRequiredService<LeadRetentionOptions>().Enabled)
{
    app.Logger.LogWarning(
        "Closed enquiries are not erased: {Key} is not true.",
        $"{LeadRetentionOptions.SectionName}:{nameof(LeadRetentionOptions.Enabled)}");
}

// Email readiness (Phase 9 Slice 1, S1-3). A no-op outside Production; in Production it refuses to
// start unless Email:Enabled is explicitly true, so a host cannot serve normally while silently
// delivering none of FR-9.1/FR-9.2's notifications. Deliberately before the database step: it reads
// nothing and touches nothing, so a configuration mistake is reported without first waiting on a
// database connection that may itself be slow to fail.
using (var scope = app.Services.CreateScope())
{
    scope.ServiceProvider.GetRequiredService<EmailConfigurationVerifier>().Verify();
}

// Database readiness (D63). In Production this only *verifies* — migration history matches this
// build, required roles exist — and never writes, so the runtime login needs no DDL permission;
// schema changes are applied by an explicit deployment step beforehand. Development may set
// Database:Mode to Migrate to have startup apply migrations and seed roles instead. Failing here
// deliberately prevents the application from serving requests: an unreachable database, an
// incompatible migration history, or a missing role each mean traffic would misbehave rather than
// fail cleanly. No user account is ever created here — that is a separate step below, and it is
// unreachable in Production (D117).
using (var scope = app.Services.CreateScope())
{
    var databaseInitializer = scope.ServiceProvider.GetRequiredService<DatabaseInitializer>();
    await databaseInitializer.InitializeAsync();
}

// Development login accounts (D64). A deliberately separate step, in its own scope, immediately
// after the database is known to be ready: "the database can serve requests" and "a convenience
// account exists" are different claims, and DatabaseInitializer makes only the first. This is a
// no-op unless DevelopmentBootstrap:Enabled is true, and it refuses outright in any environment
// other than Development, so no code path here can create an account in Production.
using (var scope = app.Services.CreateScope())
{
    var developmentBootstrap = scope.ServiceProvider.GetRequiredService<DevelopmentBootstrap>();
    await developmentBootstrap.RunAsync();
}

// Configure the HTTP request pipeline.

// First in the pipeline, so it catches exceptions thrown by everything after it.
app.UseExceptionHandler();

app.UseNoStoreForApi();

// The Dashboard is part of the API's runtime package, not of every build (D119). Decided once, here:
// without it, none of the Dashboard middleware below is registered.
var dashboardPackaged = app.IsDashboardPackaged();

if (dashboardPackaged)
{
    app.UseDashboardSecurityHeaders();
}
else if (!app.Environment.IsDevelopment())
{
    app.Logger.LogWarning(
        "This API was published without the Dashboard (no wwwroot/index.html), so it serves the API only.");
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    // Interactive API documentation over the document MapOpenApi already serves. Development-only,
    // matching MapOpenApi's own existing guard — the docs are a developer tool, not a public surface.
    app.MapScalarApiReference();
}

// Before UseRateLimiter, which reads Connection.RemoteIpAddress to choose a partition, and before
// UseHttpsRedirection, which reads the scheme. With no forwarder configured this is skipped
// entirely, so the limiter keeps partitioning on the immediate peer exactly as it did before D97 —
// less precise behind a proxy, never wrong, and never spoofable.
if (trustedForwarders.IsConfigured)
{
    app.UseForwardedHeaders(forwardedHeadersOptions);
}

// After the forwarded headers, because HstsMiddleware stays silent on a request it believes is plain
// HTTP, which behind a TLS-terminating proxy is every request until X-Forwarded-Proto has been applied.
// The framework defaults are the decision (D119): 30 days, no subdomains, no preload.
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}

app.UseHttpsRedirection();

// Explicit, because the next middleware depends on an endpoint having been selected. Without this
// call routing would still run, but only immediately before MapControllers — after the capture
// below, which would then see nothing.
app.UseRouting();

// Records the matched route template while it still exists. ASP.NET's exception middleware clears
// the endpoint and route values before any IExceptionHandler runs, so a token-bearing path cannot
// be recognised as such later — and would be echoed verbatim into logs and ProblemDetails
// `instance`. See RouteDiagnostics for the full reasoning and how it was found. The same constraint
// applies to an endpoint's generic-409 marker (D115) and id-free-404 marker (D117), so both are
// captured here too.
app.Use(async (context, next) =>
{
    RouteDiagnostics.Capture(context);
    GenericConflictResponseAttribute.Capture(context);
    IdFreeNotFoundResponseAttribute.Capture(context);
    await next(context);
});

if (dashboardPackaged)
{
    app.UseDashboardDeepLinks();
}

// After routing (the policy is selected from endpoint metadata) and after the capture above (so a
// 429 on a token route is redacted like every other response), and before authentication — the
// surface it protects is anonymous, so there is no identity to establish first, and throttling
// before authentication means an abusive caller cannot make the server do that work either.
app.UseRateLimiter();

// Authentication must precede authorization: the former establishes who the caller is, the latter
// decides what they may do with that identity.
app.UseAuthentication();
app.UseAuthorization();

// After authorization, so it sees the authenticated caller and the matched endpoint's metadata, and
// before the endpoint runs: a caller who must change their password reaches nothing but the password
// change and the (anonymous) refresh (D117).
app.UseMiddleware<ForcedPasswordChangeMiddleware>();

app.MapControllers();

if (dashboardPackaged)
{
    app.MapStaticAssets();
}

app.Run();
