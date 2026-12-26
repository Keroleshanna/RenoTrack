using System.Text.RegularExpressions;

namespace RenoTrack.Website.Tests;

/// <summary>
/// Where a customer's link token is allowed to appear in a rendered page, and where it is not.
/// </summary>
/// <remarks>
/// <para>
/// <b>Slices 2 and 3 asserted the token appeared nowhere at all, and Slice 4 made that impossible
/// rather than merely inconvenient.</b> The decision routes live under the token
/// (<c>/angebot/{token}/entscheidung/{choice}</c>), which is what keeps the credential in the route
/// and out of a hidden field, a query string and the request body — the Product Owner's own
/// requirement. A link to such a route necessarily contains it.
/// </para>
/// <para>
/// <b>So the rule is narrowed, not dropped, and this type is what enforces the narrower version.</b>
/// The token may appear only inside the <c>href</c> of a same-origin link, or the <c>action</c> of a
/// form (D156), within the customer's own flow. It must never appear in visible text, in an <c>input</c> of any kind, in a query string, or
/// in anything sent to a third party. That is safe for reasons that do not hold for the excluded
/// places: the browser is already on a URL containing the token, so a link to a sibling route tells
/// it nothing new; <c>Referrer-Policy: no-referrer</c> means clicking one hands the URL to nobody;
/// and no script runs on these pages to read the DOM.
/// </para>
/// <para>
/// A blanket "not anywhere" assertion would now have to be deleted outright to make this slice
/// pass, which is exactly the kind of quiet weakening that loses a security property. Replacing it
/// with a precise one keeps the guarantee testable.
/// </para>
/// </remarks>
internal static partial class TokenExposure
{
    private static readonly string[] Locations = ["href", "action"];

    /// <summary>The Angebot flow's own routes (Phase 11).</summary>
    internal const string AngebotRoutes = "/angebot/";

    /// <summary>The invoice flow's own routes: the page and its PDF (Phase 14 Slice 3b, D114).</summary>
    internal const string InvoiceRoutes = "/invoice/";

    /// <summary>
    /// Asserts <paramref name="token"/> appears nowhere in <paramref name="html"/> except inside the
    /// <c>href</c> of a same-origin link under <c>/angebot/</c>.
    /// </summary>
    internal static void AssertOnlyInSameOriginLinks(string html, string token) =>
        AssertOnlyInSameOriginLinks(html, token, AngebotRoutes);

    /// <summary>
    /// Asserts <paramref name="token"/> appears nowhere in <paramref name="html"/> except inside the
    /// <c>href</c> of a same-origin link under <paramref name="allowedRoutePrefix"/>.
    /// </summary>
    /// <remarks>
    /// <b>One prefix per flow, never both</b> (D114). An invoice page may link only within the invoice
    /// flow, and an Angebot page only within the Angebot flow. A token in a link to the other flow
    /// would be a link no design calls for.
    /// </remarks>
    internal static void AssertOnlyInSameOriginLinks(string html, string token, string allowedRoutePrefix)
    {
        // Visible text: everything outside a tag. The customer must never be able to read, select
        // or copy the credential out of the page body.
        var visibleText = Tags().Replace(html, " ");
        Assert.DoesNotContain(token, visibleText, StringComparison.Ordinal);

        // Any input element — hidden or otherwise. The antiforgery field is the only hidden input a
        // customer page carries, and it must stay that way.
        foreach (Match input in Inputs().Matches(html))
        {
            Assert.DoesNotContain(token, input.Value, StringComparison.Ordinal);
        }

        // Never as a query-string parameter, on any attribute.
        Assert.DoesNotContain($"?token={token}", html, StringComparison.Ordinal);
        Assert.DoesNotContain($"&token={token}", html, StringComparison.Ordinal);

        // Whatever is left must be an address this flow's own routes.
        foreach (Match occurrence in Attributes().Matches(html))
        {
            if (!occurrence.Value.Contains(token, StringComparison.Ordinal))
            {
                continue;
            }

            // href, or the action of the one form that posts to the flow's own route (D156).
            Assert.Contains(occurrence.Groups[1].Value.ToLowerInvariant(), Locations);
            Assert.StartsWith(allowedRoutePrefix, occurrence.Groups[2].Value, StringComparison.Ordinal);
        }
    }

    [GeneratedRegex("<[^>]*>")]
    private static partial Regex Tags();

    [GeneratedRegex("<input[^>]*>", RegexOptions.IgnoreCase)]
    private static partial Regex Inputs();

    [GeneratedRegex("([A-Za-z-]+)=\"([^\"]*)\"")]
    private static partial Regex Attributes();
}
