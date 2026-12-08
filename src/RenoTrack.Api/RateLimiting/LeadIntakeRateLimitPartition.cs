using System.Net;
using RenoTrack.Api.Security;

namespace RenoTrack.Api.RateLimiting;

/// <summary>
/// Which bucket a contact-form submission counts against (D118).
/// </summary>
/// <remarks>
/// <para>
/// <b>Without a valid intake key this is exactly <see cref="PublicRateLimitPartition"/></b>, and the
/// visitor header is never read: believing it would let any caller mint a fresh bucket per request
/// (D65). With a valid key the caller is the company website's backend, and its header says which
/// visitor the submission belongs to.
/// </para>
/// <para>
/// <b>Submissions with a key never share a bucket with those without one</b>, even for the same
/// address. Otherwise a caller without the key could use up the website's allowance.
/// </para>
/// </remarks>
internal static class LeadIntakeRateLimitPartition
{
    private const string WebsitePrefix = "website:";

    internal static string KeyFor(HttpContext httpContext, LeadIntakeOptions intake)
    {
        var connectionKey = PublicRateLimitPartition.KeyFor(httpContext);

        if (!intake.HasValidKey(httpContext.Request))
        {
            return connectionKey;
        }

        // Parsed, so equivalent spellings of one address are one bucket. A missing or malformed value
        // shares the connection's bucket rather than getting a fresh one.
        return httpContext.Request.Headers[LeadIntakeOptions.VisitorAddressHeaderName] is [{ } supplied]
            && IPAddress.TryParse(supplied, out var visitor)
                ? $"{WebsitePrefix}{visitor}"
                : $"{WebsitePrefix}{connectionKey}";
    }
}
