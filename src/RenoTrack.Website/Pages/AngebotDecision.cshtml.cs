using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using RenoTrack.Website.PublicApi;

namespace RenoTrack.Website.Pages;

/// <summary>
/// The customer's decision (SRS FR-6.3, Wireframe A3's two buttons), and the page that asks for the
/// optional reason before a rejection.
/// </summary>
/// <remarks>
/// <para>
/// <b>Accepting is one step (D156).</b> The Angebot's own page posts here, and the answer is recorded
/// at once: the Product Owner chose that over a confirmation page, because a customer who clicked by
/// mistake calls. Declining keeps its page, which has something to ask.
/// </para>
/// <para>
/// <b>A GET records nothing on either route.</b> Mail programs and virus scanners follow links, so
/// only a POST with this site's antiforgery token can answer. A GET on <c>annehmen</c>, which older
/// open pages still link to, leads back to the Angebot.
/// </para>
/// <para>
/// <b>The decision travels in the route, like the token.</b> No hidden field, no query string, no
/// cookie, no <c>TempData</c>, no session — so there is no client-supplied state a customer could
/// edit into a different decision than the one whose button they pressed, and no
/// JavaScript anywhere (D97).
/// </para>
/// <para>
/// <b>Thin, in the sense §22 requires of a controller.</b> Whether the link is valid, expired or
/// already used is the API's answer; this page re-derives none of it. The one state it reads —
/// whether the Angebot is still <c>Pending</c> — is not a rule being duplicated but the answer to
/// "is there anything here to confirm?", and the API refuses regardless if it is wrong.
/// </para>
/// </remarks>
public sealed class AngebotDecisionModel(IPublicAngebotClient client) : PageModel
{
    /// <summary>
    /// Bound from the route. Deliberately not echoed into the page, any form field, any link, any
    /// log or any error text — the URL is the credential.
    /// </summary>
    [FromRoute]
    public string Token { get; set; } = string.Empty;

    /// <summary>
    /// Bound from the route: <c>annehmen</c> or <c>ablehnen</c>. Constrained by the route template,
    /// so anything else is a 404 from routing and never reaches this model.
    /// </summary>
    [FromRoute]
    public string Choice { get; set; } = string.Empty;

    public CustomerAngebot? Angebot { get; private set; }

    /// <summary>
    /// FR-6.3's optional rejection reason (D98), bound from the confirmation form.
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>Offered on the Ablehnen page only.</b> The API refuses a reason sent with an
    /// approval, and this page does not rely on that refusal to keep the customer right: the field
    /// simply is not on the form that accepts, so the refusal is unreachable through the UI.
    /// </para>
    /// <para>
    /// <b>Re-rendered after a refusal, and that is the one place a customer's own words appear on
    /// screen.</b> The persisted reason is never sent back (Q1) — this is unsaved input being
    /// handed back within the same exchange, so the customer does not lose what they typed. It
    /// reaches the page through Razor's encoding expressions like any other free text.
    /// </para>
    /// </remarks>
    [BindProperty]
    public string? Reason { get; set; }

    /// <summary>
    /// Set when the API refused the submission itself — in practice an over-length reason. The
    /// form is re-offered rather than replaced by an error page, because the alternative discards
    /// what the customer wrote.
    /// </summary>
    public bool ReasonWasRefused { get; private set; }

    /// <summary>
    /// Mirrors the API's own limit so the browser prevents what the server would refuse. A mirrored
    /// constant with a test rather than a literal, exactly as <c>PAGE_SIZE_MAX</c> and
    /// <c>MAX_SCHEDULE_WINDOW_DAYS</c> are on the Dashboard (§23) — a screen that degrades on a
    /// server contract must not restate that contract from memory.
    /// </summary>
    public const int MaxReasonLength = 1000;

    /// <summary>The decision this route records.</summary>
    public CustomerDecisionChoice DecisionChoice => ChoiceFromRoute(Choice);

    public bool IsApproval => DecisionChoice == CustomerDecisionChoice.Approve;

    /// <summary>Where the document lives, for the Abbrechen link and every redirect.</summary>
    public string DocumentUrl => $"/angebot/{Uri.EscapeDataString(Token)}";

    /// <summary>
    /// Renders the rejection's page. Records nothing, consumes nothing, and calls no decision endpoint.
    /// </summary>
    public async Task<IActionResult> OnGetAsync(CancellationToken cancellationToken)
    {
        if (IsApproval)
        {
            return Redirect(DocumentUrl);
        }

        var result = await client.GetAngebotAsync(Token, cancellationToken);

        switch (result.Outcome)
        {
            case CustomerAngebotOutcome.Available when result.Angebot!.Decision == CustomerAngebotDecision.Pending:
                Angebot = result.Angebot;
                return Page();

            // Already answered. There is nothing to confirm, so the customer is sent to the
            // document, which shows what was actually recorded rather than what they were about to
            // choose.
            case CustomerAngebotOutcome.Available:
                return Redirect(DocumentUrl);

            default:
                return Failure(result.Outcome);
        }
    }

    /// <summary>
    /// Records the decision, then redirects to the document.
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>Post-Redirect-Get, and not only for tidiness.</b> Without the redirect a refresh, or a
    /// back-then-forward, re-posts a link that has just been consumed — showing the customer a
    /// failure for an action that in fact succeeded.
    /// </para>
    /// <para>
    /// <b><see cref="CustomerDecisionOutcome.AlreadyDecided"/> redirects to exactly the same
    /// place</b>, which is how the losing side of a race is shown the winning decision: the
    /// document page re-reads from the API, so if one customer approved and another rejected, the
    /// second is shown the Angebot as <i>approved</i>. The API and the database are authoritative;
    /// what this request attempted is not. No "already answered" sentence is carried across the
    /// redirect, because carrying one means cookie-backed <c>TempData</c> — client-side state this
    /// design exists to avoid — for a message the banner already makes true.
    /// </para>
    /// </remarks>
    public async Task<IActionResult> OnPostAsync(CancellationToken cancellationToken)
    {
        // Only a rejection may carry one. Passing null on the approval path means the API's refusal
        // cannot be triggered from this page at all, rather than being triggered and then handled.
        var reason = IsApproval ? null : Reason;

        var outcome = await client.RecordDecisionAsync(Token, DecisionChoice, reason, cancellationToken);

        return outcome switch
        {
            CustomerDecisionOutcome.Recorded => Redirect(DocumentUrl),

            // The link may in fact have been consumed by this very request before the failure —
            // so the customer is sent to re-read rather than told the decision did not happen.
            CustomerDecisionOutcome.AlreadyDecided => Redirect(DocumentUrl),

            // Re-offer the form with the text still in it, rather than replacing the page with an
            // error the customer cannot act on without retyping.
            CustomerDecisionOutcome.Invalid when !IsApproval => await RefusedAsync(cancellationToken),

            CustomerDecisionOutcome.NotFound => Failure(CustomerAngebotOutcome.NotFound),
            CustomerDecisionOutcome.Expired => Failure(CustomerAngebotOutcome.Expired),
            _ => Failure(CustomerAngebotOutcome.Unavailable),
        };
    }

    /// <summary>
    /// Re-renders the confirmation after the API refused the submission, with the customer's own
    /// text preserved. Answers 400, so a proxy or a monitor is told the same thing the reader is.
    /// </summary>
    /// <remarks>
    /// The Angebot is re-read rather than assumed still pending: between opening the confirmation
    /// and this refusal the link may have been answered elsewhere, and re-offering a form for a
    /// decision that has already been made would be worse than the refusal itself.
    /// </remarks>
    private async Task<IActionResult> RefusedAsync(CancellationToken cancellationToken)
    {
        var result = await client.GetAngebotAsync(Token, cancellationToken);

        if (result.Outcome != CustomerAngebotOutcome.Available)
        {
            return Failure(result.Outcome);
        }

        if (result.Angebot!.Decision != CustomerAngebotDecision.Pending)
        {
            return Redirect(DocumentUrl);
        }

        Angebot = result.Angebot;
        ReasonWasRefused = true;
        Response.StatusCode = StatusCodes.Status400BadRequest;
        return Page();
    }

    /// <summary>
    /// Renders one of the three failure pages the document route already uses, with the matching
    /// status — so a proxy or a crawler is told the same thing the reader is, and an outage is
    /// never reported as a success.
    /// </summary>
    private IActionResult Failure(CustomerAngebotOutcome outcome)
    {
        FailureOutcome = outcome;
        Response.StatusCode = outcome switch
        {
            CustomerAngebotOutcome.NotFound => StatusCodes.Status404NotFound,
            CustomerAngebotOutcome.Expired => StatusCodes.Status410Gone,
            _ => StatusCodes.Status503ServiceUnavailable,
        };

        return Page();
    }

    /// <summary>
    /// Non-null when the page is rendering a failure instead of the confirmation.
    /// </summary>
    public CustomerAngebotOutcome? FailureOutcome { get; private set; }

    /// <summary>
    /// The route's German segment as the choice it names.
    /// </summary>
    /// <remarks>
    /// <para>
    /// <b>Compared case-insensitively, and that is not cosmetic.</b> ASP.NET's route constraints
    /// match case-insensitively, so <c>/entscheidung/Annehmen</c> — a capitalised link from a mail
    /// client, or a hand-retyped URL — routes here perfectly happily. An ordinal comparison would
    /// then fall through to the <c>else</c> branch and <b>reject the Angebot the customer was
    /// trying to accept</b>. Found by a test asserting the capitalised form was unroutable; it was
    /// routable, and the mapping was wrong.
    /// </para>
    /// <para>
    /// The fallback is otherwise unreachable through routing, which the template constrains — it
    /// exists because a method that maps a string must answer for every string. It resolves to
    /// <c>Reject</c> deliberately: of the two, silently declining is the failure a customer can
    /// still recover from by contacting us.
    /// </para>
    /// </remarks>
    internal static CustomerDecisionChoice ChoiceFromRoute(string choice) =>
        string.Equals(choice, ApproveSegment, StringComparison.OrdinalIgnoreCase)
            ? CustomerDecisionChoice.Approve
            : CustomerDecisionChoice.Reject;

    internal const string ApproveSegment = "annehmen";
    internal const string RejectSegment = "ablehnen";
}
