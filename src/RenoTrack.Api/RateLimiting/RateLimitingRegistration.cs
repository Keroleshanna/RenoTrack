using System.Globalization;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using RenoTrack.Api.Security;

namespace RenoTrack.Api.RateLimiting;

/// <summary>
/// Registers the API's rate-limiting policies: the public token-link surface (D65), the anonymous
/// contact form (Phase 13 Slice 7) and signing in (D128).
/// </summary>
/// <remarks>
/// One registration point, three named policies, each with its own options type and its own bucket.
/// They are opt-in through <c>[EnableRateLimiting]</c>, so no route is covered by accident and none
/// of them shares an allowance with another.
/// </remarks>
public static class RateLimitingRegistration
{
    public static IServiceCollection AddApiRateLimiting(this IServiceCollection services, IConfiguration configuration)
    {
        // Eagerly validated and registered as a Singleton, matching every other options type here:
        // a nonsensical limit must fail startup naming the key rather than take the customer-facing
        // surface offline at the first request.
        var options = configuration.GetSection(PublicRateLimitOptions.SectionName).Get<PublicRateLimitOptions>()
            ?? new PublicRateLimitOptions();
        options.Validate();
        services.AddSingleton(options);

        var leadIntake = configuration.GetSection(LeadIntakeRateLimitOptions.SectionName).Get<LeadIntakeRateLimitOptions>()
            ?? new LeadIntakeRateLimitOptions();
        leadIntake.Validate();
        services.AddSingleton(leadIntake);

        var login = configuration.GetSection(LoginRateLimitOptions.SectionName).Get<LoginRateLimitOptions>()
            ?? new LoginRateLimitOptions();
        login.Validate();
        services.AddSingleton(login);

        // The website intake key (D118). Built here because the lead-intake partition depends on it,
        // and eagerly, so an unusable key fails startup rather than the first enquiry.
        var intake = new LeadIntakeOptions(configuration[LeadIntakeOptions.WebsiteKeySetting]);
        services.AddSingleton(intake);

        services.AddRateLimiter(limiter =>
        {
            // A *named policy*, applied by [EnableRateLimiting] on PublicController, rather than a
            // GlobalLimiter. That is what keeps authenticated and internal routes out of it: an
            // endpoint is covered only by opting in, so a future controller cannot inherit the
            // public allowance by accident.
            limiter.AddPolicy(PublicRateLimitOptions.PolicyName, httpContext =>
                RateLimitPartition.GetFixedWindowLimiter(
                    PublicRateLimitPartition.KeyFor(httpContext),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = options.PermitLimit,
                        Window = options.Window,

                        // No queue: a rejected caller is told to come back, never parked holding a
                        // server resource. Queueing would let an abusive client consume capacity
                        // precisely by exceeding the limit.
                        QueueLimit = 0,
                    }));

            // The contact form: anonymous like the policy above, but it writes, so its own bucket
            // and its own far tighter allowance. Partitioned like the policy above, except that the
            // company website's backend may name its visitor once it proves the intake key (D118).
            limiter.AddPolicy(LeadIntakeRateLimitOptions.PolicyName, httpContext =>
                RateLimitPartition.GetFixedWindowLimiter(
                    LeadIntakeRateLimitPartition.KeyFor(httpContext, intake),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = leadIntake.PermitLimit,
                        Window = leadIntake.Window,
                        QueueLimit = 0,
                    }));

            // Signing in: anonymous, and every attempt costs a password hash (D128).
            limiter.AddPolicy(LoginRateLimitOptions.PolicyName, httpContext =>
                RateLimitPartition.GetFixedWindowLimiter(
                    PublicRateLimitPartition.KeyFor(httpContext),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = login.PermitLimit,
                        Window = login.Window,
                        QueueLimit = 0,
                    }));

            limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            limiter.OnRejected = async (context, cancellationToken) =>
            {
                context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;

                // The limiter reports how long the current window has left when it can. When it
                // cannot, the correct upper bound is the window of the policy that actually
                // rejected this request — reading the public window here would understate a
                // contact-form rejection by an order of magnitude.
                var rejectedPolicyWindow =
                    context.HttpContext.GetEndpoint()?.Metadata.GetMetadata<EnableRateLimitingAttribute>()?.PolicyName switch
                    {
                        LeadIntakeRateLimitOptions.PolicyName => leadIntake.Window,
                        LoginRateLimitOptions.PolicyName => login.Window,
                        _ => options.Window,
                    };

                var retryAfter = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var metadata)
                    ? metadata
                    : rejectedPolicyWindow;
                context.HttpContext.Response.Headers.RetryAfter =
                    ((int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);

                // Written through IProblemDetailsService, not hand-serialised, so a 429 obeys the
                // same RFC 7807 contract as every other error (CLAUDE.md §22) and passes through
                // CustomizeProblemDetails — which is what adds traceId and, critically, sets
                // `instance` from RouteDiagnostics so a throttled token request cannot leak the
                // token that was throttled.
                var problemDetailsService = context.HttpContext.RequestServices.GetRequiredService<IProblemDetailsService>();
                await problemDetailsService.TryWriteAsync(new ProblemDetailsContext
                {
                    HttpContext = context.HttpContext,
                    ProblemDetails = new ProblemDetails
                    {
                        Status = StatusCodes.Status429TooManyRequests,
                        Title = "Too Many Requests",
                        Detail = "Too many requests. Please wait a moment and try again.",
                    },
                });
            };
        });

        return services;
    }
}
