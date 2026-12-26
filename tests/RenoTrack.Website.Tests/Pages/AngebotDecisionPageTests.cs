using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;
using RenoTrack.Website.Pages;
using RenoTrack.Website.PublicApi;

namespace RenoTrack.Website.Tests.Pages;

/// <summary>
/// The customer's decision as it is actually served: accepting with one click from the document
/// (D156), declining through a page with an optional reason, and the POST that records either.
/// </summary>
/// <remarks>
/// <para>
/// <b>The load-bearing test in this file is
/// <see cref="A_get_records_nothing"/>.</b> Everything else here checks that the flow works; that one
/// checks that following a link cannot answer an Angebot, which a mail scanner would otherwise do.
/// </para>
/// <para>
/// No database and no API process, so this runs in CI's Linux job like the rest of the customer
/// suite (D56).
/// </para>
/// </remarks>
public sealed partial class AngebotDecisionPageTests : IClassFixture<CustomerWebsiteFactory>
{
    private const string Token = "9RfB-Nm3xQ2wYc0KpL7sTvE1aZoI4hJd6UgXbn5MtCk";
    private const string ApproveUrl = $"/angebot/{Token}/entscheidung/annehmen";
    private const string RejectUrl = $"/angebot/{Token}/entscheidung/ablehnen";
    private const string DocumentUrl = $"/angebot/{Token}";

    private readonly CustomerWebsiteFactory factory;

    public AngebotDecisionPageTests(CustomerWebsiteFactory factory)
    {
        this.factory = factory;
        factory.RequestedTokens.Clear();
        factory.RecordedDecisions.Clear();
        factory.Result = CustomerAngebotResult.Available(CustomerAngebotBuilder.Typical());
        factory.DecisionOutcome = CustomerDecisionOutcome.Recorded;
    }

    /// <summary>Redirects are the thing under test here, so they are never followed silently.</summary>
    private HttpClient CreateClient() =>
        factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

    // ---- Step one: the buttons on the document -----------------------------

    [Fact]
    public async Task A_pending_angebot_offers_both_choices()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(DocumentUrl);

        Assert.Contains("Angebot verbindlich annehmen", html, StringComparison.Ordinal);
        Assert.Contains("Angebot ablehnen", html, StringComparison.Ordinal);
        Assert.Contains(ApproveUrl, html, StringComparison.Ordinal);
        Assert.Contains(RejectUrl, html, StringComparison.Ordinal);
    }

    /// <summary>
    /// BR-4 makes the decision final and no reopen path exists, so an answered Angebot offers
    /// nothing to click — §23's "a state whose next step is not a button gets an explanation".
    /// </summary>
    [Theory]
    [InlineData(CustomerAngebotDecision.Approved)]
    [InlineData(CustomerAngebotDecision.Rejected)]
    public async Task A_decided_angebot_offers_neither_choice(CustomerAngebotDecision decision)
    {
        factory.Result = CustomerAngebotResult.Available(CustomerAngebotBuilder.Typical(decision));
        using var client = CreateClient();

        var html = await client.GetStringAsync(DocumentUrl);

        Assert.DoesNotContain("entscheidung", html, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("verbindlich annehmen", html, StringComparison.Ordinal);
        Assert.DoesNotContain("Angebot ablehnen", html, StringComparison.Ordinal);
    }

    /// <summary>Accepting is a form on the document itself, never a link (D156).</summary>
    [Fact]
    public async Task Accepting_is_a_form_and_declining_a_link()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(DocumentUrl);

        Assert.Matches($"<form method=\"post\" action=\"{ApproveUrl}\"", html);
        Assert.DoesNotContain($"href=\"{ApproveUrl}\"", html, StringComparison.Ordinal);
        Assert.Contains($"href=\"{RejectUrl}\"", html, StringComparison.Ordinal);
        TokenExposure.AssertOnlyInSameOriginLinks(html, Token);
    }

    // ---- Step two: the rejection's page ----------------------------------------

    [Fact]
    public async Task The_rejection_page_names_the_angebot_and_offers_both_ways_out()
    {
        using var client = CreateClient();

        using var response = await client.GetAsync(RejectUrl);
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains(CustomerAngebotBuilder.Number, html, StringComparison.Ordinal);
        Assert.Contains("Ablehnung bestätigen", html, StringComparison.Ordinal);
        Assert.Contains("Abbrechen", html, StringComparison.Ordinal);
        Assert.Contains(DocumentUrl, html, StringComparison.Ordinal);
    }

    /// <summary>
    /// <b>The reason accepting is a POST.</b> A mail program's preview or a virus scanner that follows
    /// every link must not have decided anything.
    /// </summary>
    [Theory]
    [InlineData(ApproveUrl)]
    [InlineData(RejectUrl)]
    public async Task A_get_records_nothing(string url)
    {
        using var client = CreateClient();

        using var response = await client.GetAsync(url);

        Assert.Empty(factory.RecordedDecisions);
    }

    /// <summary>A page opened before D156 still links to it. It leads back to the Angebot.</summary>
    [Fact]
    public async Task A_get_on_the_accepting_route_leads_back_to_the_angebot()
    {
        using var client = CreateClient();

        using var response = await client.GetAsync(ApproveUrl);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(DocumentUrl, response.Headers.Location?.ToString());
    }

    /// <summary>Nothing is left to confirm, so the customer is sent to what was actually recorded.</summary>
    [Fact]
    public async Task Confirming_an_already_decided_angebot_redirects_to_the_document()
    {
        factory.Result = CustomerAngebotResult.Available(
            CustomerAngebotBuilder.Typical(CustomerAngebotDecision.Approved));
        using var client = CreateClient();

        using var response = await client.GetAsync(RejectUrl);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(DocumentUrl, response.Headers.Location?.ToString());
        Assert.Empty(factory.RecordedDecisions);
    }

    /// <summary>Anything that is not one of the two documented choices is not a route at all.</summary>
    [Theory]
    [InlineData("vielleicht")]
    [InlineData("approve")]
    [InlineData("annehmen-bitte")]
    public async Task An_unknown_choice_segment_is_not_routable(string choice)
    {
        using var client = CreateClient();

        using var response = await client.GetAsync($"/angebot/{Token}/entscheidung/{choice}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Empty(factory.RecordedDecisions);
    }

    /// <summary>
    /// <b>A defect this test found rather than confirmed.</b> ASP.NET matches route constraints
    /// case-insensitively, so a capitalised link — from a mail client that title-cases URLs, or a
    /// customer retyping one — routes here perfectly happily. The first implementation compared the
    /// segment ordinally and fell through to the <c>else</c>, so <c>/entscheidung/Annehmen</c> would
    /// have <b>rejected</b> the Angebot the customer was accepting. There is no worse failure
    /// available in this flow.
    /// </summary>
    [Theory]
    [InlineData("Annehmen", CustomerDecisionChoice.Approve)]
    [InlineData("ANNEHMEN", CustomerDecisionChoice.Approve)]
    [InlineData("Ablehnen", CustomerDecisionChoice.Reject)]
    public async Task A_capitalised_route_records_the_choice_it_names(
        string choice,
        CustomerDecisionChoice expected)
    {
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, $"/angebot/{Token}/entscheidung/{choice}");

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(expected, Assert.Single(factory.RecordedDecisions).Choice);
    }

    // ---- Step three: the decision ------------------------------------------

    [Theory]
    [InlineData(ApproveUrl, CustomerDecisionChoice.Approve)]
    [InlineData(RejectUrl, CustomerDecisionChoice.Reject)]
    public async Task Confirming_records_the_choice_named_by_the_route(
        string url,
        CustomerDecisionChoice expected)
    {
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, url);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        var recorded = Assert.Single(factory.RecordedDecisions);
        Assert.Equal(Token, recorded.Token);
        Assert.Equal(expected, recorded.Choice);
    }

    /// <summary>
    /// Post-Redirect-Get. Without it a refresh re-posts a consumed link and shows a failure for an
    /// action that succeeded.
    /// </summary>
    [Fact]
    public async Task A_recorded_decision_redirects_to_the_document()
    {
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, ApproveUrl);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(DocumentUrl, response.Headers.Location?.ToString());
    }

    /// <summary>
    /// Two customers, one link. The loser must be shown the decision that was actually persisted —
    /// never a page about the answer they attempted.
    /// </summary>
    [Fact]
    public async Task A_link_answered_by_someone_else_shows_the_persisted_decision()
    {
        factory.DecisionOutcome = CustomerDecisionOutcome.AlreadyDecided;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, RejectUrl);

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(DocumentUrl, response.Headers.Location?.ToString());

        // The redirect target re-reads, and shows what the API says — approved, though this
        // customer pressed "ablehnen".
        factory.Result = CustomerAngebotResult.Available(
            CustomerAngebotBuilder.Typical(CustomerAngebotDecision.Approved));
        var html = await client.GetStringAsync(DocumentUrl);

        Assert.Contains("Sie haben dieses Angebot angenommen.", html, StringComparison.Ordinal);
        Assert.DoesNotContain("abgelehnt", html, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(CustomerDecisionOutcome.NotFound, HttpStatusCode.NotFound, "nicht gültig")]
    [InlineData(CustomerDecisionOutcome.Expired, HttpStatusCode.Gone, "abgelaufen")]
    [InlineData(CustomerDecisionOutcome.Unavailable, HttpStatusCode.ServiceUnavailable, "nicht gespeichert werden")]
    public async Task A_refused_decision_answers_with_its_own_status_and_message(
        CustomerDecisionOutcome outcome,
        HttpStatusCode expectedStatus,
        string expectedText)
    {
        factory.DecisionOutcome = outcome;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, ApproveUrl);
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(expectedStatus, response.StatusCode);
        Assert.Contains(expectedText, html, StringComparison.Ordinal);
    }

    /// <summary>
    /// An outage on this route means something the read route's outage never does: the decision may
    /// have been recorded before the failure. So the customer is asked to look again, never told
    /// their answer was lost.
    /// </summary>
    [Fact]
    public async Task An_outage_does_not_claim_the_decision_was_not_recorded()
    {
        factory.DecisionOutcome = CustomerDecisionOutcome.Unavailable;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, ApproveUrl);
        var html = await response.Content.ReadAsStringAsync();

        Assert.Contains("ob Ihre Antwort angekommen ist", html, StringComparison.Ordinal);
        Assert.DoesNotContain("nicht gültig", html, StringComparison.Ordinal);
    }

    // ---- Antiforgery and the token -----------------------------------------

    /// <summary>
    /// Without it, any other site could post an answer in the customer's name.
    /// </summary>
    [Fact]
    public async Task A_post_without_an_antiforgery_token_is_refused()
    {
        using var client = CreateClient();

        using var response = await client.PostAsync(
            ApproveUrl,
            new FormUrlEncodedContent(Array.Empty<KeyValuePair<string, string>>()));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty(factory.RecordedDecisions);
    }

    /// <summary>
    /// The URL is the credential. It stays in the route: never a hidden field, never a query string,
    /// never the POST body, never visible text — so the antiforgery token is the only hidden input
    /// this page carries.
    /// </summary>
    [Fact]
    public async Task The_link_token_appears_only_where_it_must()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(RejectUrl);

        TokenExposure.AssertOnlyInSameOriginLinks(html, Token);
    }

    /// <summary>
    /// The confirmation page carries a credential in its URL exactly as the document does, and the
    /// headers are keyed on the route parameter rather than the path — this proves that keying
    /// actually reaches the new route.
    /// </summary>
    [Fact]
    public async Task The_confirmation_page_carries_the_token_route_headers()
    {
        using var client = CreateClient();

        using var response = await client.GetAsync(RejectUrl);

        Assert.Contains("no-store", response.Headers.CacheControl?.ToString() ?? string.Empty, StringComparison.Ordinal);
        Assert.Equal("noindex, nofollow, noarchive", Assert.Single(response.Headers.GetValues("X-Robots-Tag")));
        Assert.Equal("no-referrer", Assert.Single(response.Headers.GetValues("Referrer-Policy")));
    }

    /// <summary>No script reaches a customer page (D97), and a form does not change that.</summary>
    [Fact]
    public async Task The_confirmation_page_loads_no_script()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(RejectUrl);

        Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
    }

    // ---- Helpers -----------------------------------------------------------

    /// <summary>
    /// Walks the flow as a browser does: GET the page that holds the form (the Angebot for accepting,
    /// the rejection's page for declining), take the antiforgery token it carries, and POST it. Cookies flow through the factory's own handler.
    /// </summary>
    private static async Task<HttpResponseMessage> PostConfirmationAsync(
        HttpClient client,
        string url,
        string? reason = null)
    {
        var isApproval = url.Contains("annehmen", StringComparison.OrdinalIgnoreCase);
        var html = await client.GetStringAsync(isApproval ? DocumentUrl : url);
        var token = AntiforgeryField().Match(html);
        Assert.True(token.Success, "The confirmation form carried no antiforgery token.");

        List<KeyValuePair<string, string>> fields =
            [new("__RequestVerificationToken", token.Groups[1].Value)];

        if (reason is not null)
        {
            fields.Add(new KeyValuePair<string, string>("Reason", reason));
        }

        return await client.PostAsync(url, new FormUrlEncodedContent(fields));
    }

    [GeneratedRegex("name=\"__RequestVerificationToken\"[^>]*value=\"([^\"]+)\"")]
    private static partial Regex AntiforgeryField();

    // ---- FR-6.3's optional reason (Slice 5, D98) ---------------------------

    /// <summary>
    /// Offered on the rejection's page only. The API refuses a reason sent with an approval,
    /// and this page does not rely on that refusal to keep the customer right — the field is simply
    /// not there, so the refusal is unreachable through the UI.
    /// </summary>
    [Fact]
    public async Task The_reject_confirmation_offers_an_optional_reason()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(RejectUrl);

        Assert.Contains("name=\"Reason\"", html, StringComparison.Ordinal);
        Assert.Contains("<textarea", html, StringComparison.Ordinal);
        Assert.Contains("(optional)", html, StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_form_that_accepts_offers_no_reason_field()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(DocumentUrl);

        Assert.DoesNotContain("<textarea", html, StringComparison.Ordinal);
        Assert.DoesNotContain("name=\"Reason\"", html, StringComparison.Ordinal);
    }

    /// <summary>
    /// The browser enforces the API's own limit, so the 400 is unreachable by ordinary typing. A
    /// mirrored constant rather than a literal, because a screen that degrades on a server contract
    /// must not restate that contract from memory (§23).
    /// </summary>
    [Fact]
    public async Task The_reason_field_carries_the_api_limit()
    {
        using var client = CreateClient();

        var html = await client.GetStringAsync(RejectUrl);

        Assert.Contains($"maxlength=\"{AngebotDecisionModel.MaxReasonLength}\"", html, StringComparison.Ordinal);
        Assert.Equal(1000, AngebotDecisionModel.MaxReasonLength);
    }

    [Fact]
    public async Task A_submitted_reason_reaches_the_client()
    {
        using var client = CreateClient();

        await PostConfirmationAsync(client, RejectUrl, reason: "Zu teuer für unser Budget.");

        var recorded = Assert.Single(factory.RecordedDecisions);
        Assert.Equal(CustomerDecisionChoice.Reject, recorded.Choice);
        Assert.Equal("Zu teuer für unser Budget.", recorded.Reason);
    }

    /// <summary>
    /// Blank stays blank all the way down. The aggregate normalises it too, but a page that turned
    /// "no answer" into an empty string would be inventing content the customer did not give.
    /// </summary>
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public async Task An_empty_reason_is_submitted_as_written_and_never_invented(string reason)
    {
        using var client = CreateClient();

        await PostConfirmationAsync(client, RejectUrl, reason);

        var recorded = Assert.Single(factory.RecordedDecisions);
        Assert.True(string.IsNullOrWhiteSpace(recorded.Reason));
    }

    /// <summary>
    /// An approval can never carry one, even if a field were forged into the request: the page
    /// passes null on that path rather than trusting the form's shape.
    /// </summary>
    [Fact]
    public async Task An_approval_never_carries_a_reason_even_when_one_is_posted()
    {
        using var client = CreateClient();

        await PostConfirmationAsync(client, ApproveUrl, reason: "Sehr gerne!");

        var recorded = Assert.Single(factory.RecordedDecisions);
        Assert.Equal(CustomerDecisionChoice.Approve, recorded.Choice);
        Assert.Null(recorded.Reason);
    }

    /// <summary>
    /// A refusal re-offers the form with the text still in it — replacing the page with an error
    /// the customer cannot act on without retyping would lose what they wrote.
    /// </summary>
    [Fact]
    public async Task A_refused_reason_re_offers_the_form_with_the_text_preserved()
    {
        factory.DecisionOutcome = CustomerDecisionOutcome.Invalid;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, RejectUrl, reason: "Viel zu lang.");
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("zu lang", html, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("Viel zu lang.", html, StringComparison.Ordinal);
        Assert.Contains("<textarea", html, StringComparison.Ordinal);
    }

    /// <summary>
    /// The one place a customer's own words return to the screen, so the one place this must be
    /// proven rather than assumed. Razor's encoding expression, no Html.Raw anywhere.
    /// </summary>
    [Fact]
    public async Task A_hostile_reason_returns_to_the_page_inert()
    {
        factory.DecisionOutcome = CustomerDecisionOutcome.Invalid;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(
            client, RejectUrl, reason: "<script>alert(1)</script>");
        var html = await response.Content.ReadAsStringAsync();

        Assert.DoesNotContain("<script>alert(1)</script>", html, StringComparison.Ordinal);
        Assert.Contains("&lt;script&gt;", html, StringComparison.Ordinal);
        Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>The credential stays where Slice 4 put it, form field or not.</summary>
    [Fact]
    public async Task The_reason_form_does_not_move_the_token_anywhere_new()
    {
        factory.DecisionOutcome = CustomerDecisionOutcome.Invalid;
        using var client = CreateClient();

        using var response = await PostConfirmationAsync(client, RejectUrl, reason: "Zu teuer.");
        var html = await response.Content.ReadAsStringAsync();

        TokenExposure.AssertOnlyInSameOriginLinks(html, Token);
    }
}
