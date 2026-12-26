using System.Net;
using RenoTrack.Website.PublicApi;

namespace RenoTrack.Website.Tests.Pages;

/// <summary>
/// <c>/angebot/{token}/pdf</c> as it is actually served (D155): the API's file as an attachment, and
/// this Website's own page with its own status when there is none.
/// </summary>
public sealed class AngebotPdfPageTests : IClassFixture<CustomerWebsiteFactory>
{
    private const string Token = "Pdf9-Nm3xQ2wYc0KpL7sTvE1aZoI4hJd6UgXbn5MtCk";
    private static readonly CustomerDocument Document = new("Angebot-ANG-2026-00042.pdf", CustomerInvoiceBuilder.PdfBytes);
    private const string PdfUrl = $"/angebot/{Token}/pdf";

    private readonly CustomerWebsiteFactory factory;

    public AngebotPdfPageTests(CustomerWebsiteFactory factory)
    {
        this.factory = factory;
        factory.RequestedTokens.Clear();
        factory.DocumentResult = CustomerDocumentResult.Available(Document);
    }

    private async Task<HttpResponseMessage> GetAsync(CustomerDocumentResult result)
    {
        factory.DocumentResult = result;
        using var client = factory.CreateClient();
        return await client.GetAsync(PdfUrl);
    }

    // ---- The document --------------------------------------------------------------

    [Fact]
    public async Task The_pdf_is_served_byte_for_byte_as_an_attachment()
    {
        using var response = await GetAsync(CustomerDocumentResult.Available(Document));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/pdf", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal("attachment", response.Content.Headers.ContentDisposition!.DispositionType);
        Assert.Equal(
            "Angebot-ANG-2026-00042.pdf",
            response.Content.Headers.ContentDisposition.FileName?.Trim('"'));
        Assert.Equal(CustomerInvoiceBuilder.PdfBytes, await response.Content.ReadAsByteArrayAsync());
        Assert.Equal(Token, Assert.Single(factory.RequestedTokens));
    }

    /// <summary>
    /// The file carries the token-route headers too: no shared or browser cache keeps it, no
    /// crawler indexes it, and it is only ever treated as the PDF it declares.
    /// </summary>
    [Fact]
    public async Task The_pdf_response_carries_the_token_route_headers()
    {
        using var response = await GetAsync(CustomerDocumentResult.Available(Document));

        Assert.Contains("no-store", Header(response, "Cache-Control"), StringComparison.Ordinal);
        Assert.Contains("noindex", Header(response, "X-Robots-Tag"), StringComparison.Ordinal);
        Assert.Equal("no-referrer", Header(response, "Referrer-Policy"));
        Assert.Equal("nosniff", Header(response, "X-Content-Type-Options"));
    }

    /// <summary>No header of the file response names the token, the API or a storage location.</summary>
    [Fact]
    public async Task No_header_of_the_pdf_response_carries_the_token_or_the_api()
    {
        using var response = await GetAsync(CustomerDocumentResult.Available(Document));

        var headers = string.Join('\n', response.Headers.Concat(response.Content.Headers)
            .Select(h => $"{h.Key}: {string.Join(',', h.Value)}"));
        Assert.DoesNotContain(Token, headers, StringComparison.Ordinal);
        Assert.DoesNotContain("api.example.test", headers, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("angebote/", headers, StringComparison.Ordinal);
    }

    // ---- Failure states ------------------------------------------------------------------

    [Theory]
    [InlineData(CustomerDocumentOutcome.NotFound, HttpStatusCode.NotFound, "Dieser Link ist nicht gültig")]
    [InlineData(CustomerDocumentOutcome.Expired, HttpStatusCode.Gone, "Dieser Link ist abgelaufen")]
    [InlineData(CustomerDocumentOutcome.Unavailable, HttpStatusCode.ServiceUnavailable, "Das PDF ist gerade nicht abrufbar")]
    public async Task Each_failure_renders_the_websites_own_page_with_its_own_status(
        CustomerDocumentOutcome outcome, HttpStatusCode expected, string heading)
    {
        using var response = await GetAsync(CustomerDocumentResult.Of(outcome));
        var html = await response.Content.ReadAsStringAsync();

        Assert.Equal(expected, response.StatusCode);
        Assert.Equal("text/html", response.Content.Headers.ContentType!.MediaType);
        Assert.Contains("customer-card", html, StringComparison.Ordinal);
        Assert.Contains(heading, html, StringComparison.Ordinal);
        Assert.Null(response.Content.Headers.ContentDisposition);
    }

    /// <summary>The page offers the download while the decision is open and after it.</summary>
    [Theory]
    [InlineData(CustomerAngebotDecision.Pending)]
    [InlineData(CustomerAngebotDecision.Approved)]
    [InlineData(CustomerAngebotDecision.Rejected)]
    public async Task The_angebot_page_links_to_its_pdf(CustomerAngebotDecision decision)
    {
        factory.Result = CustomerAngebotResult.Available(CustomerAngebotBuilder.Typical(decision));
        using var client = factory.CreateClient();

        var html = await client.GetStringAsync($"/angebot/{Token}");

        Assert.Contains($"href=\"{PdfUrl}\"", html, StringComparison.Ordinal);
        Assert.Contains("Angebot als PDF herunterladen", html, StringComparison.Ordinal);
        TokenExposure.AssertOnlyInSameOriginLinks(html, Token);
    }

    [Theory]
    [InlineData(CustomerDocumentOutcome.NotFound)]
    [InlineData(CustomerDocumentOutcome.Expired)]
    [InlineData(CustomerDocumentOutcome.Unavailable)]
    public async Task Every_failure_page_carries_the_token_route_headers_and_keeps_the_token_in_links_only(
        CustomerDocumentOutcome outcome)
    {
        using var response = await GetAsync(CustomerDocumentResult.Of(outcome));
        var html = await response.Content.ReadAsStringAsync();

        Assert.Contains("no-store", Header(response, "Cache-Control"), StringComparison.Ordinal);
        Assert.Contains("noindex", Header(response, "X-Robots-Tag"), StringComparison.Ordinal);
        Assert.Equal("no-referrer", Header(response, "Referrer-Policy"));
        TokenExposure.AssertOnlyInSameOriginLinks(html, Token, TokenExposure.AngebotRoutes);
        Assert.DoesNotContain("<script", html, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// The literal segment selects nothing. Like every ASP.NET route literal it matches
    /// case-insensitively (CLAUDE.md §24), and either case serves the same document.
    /// </summary>
    [Fact]
    public async Task The_pdf_segment_matches_case_insensitively()
    {
        factory.DocumentResult = CustomerDocumentResult.Available(Document);
        using var client = factory.CreateClient();

        using var response = await client.GetAsync($"/angebot/{Token}/PDF");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(CustomerInvoiceBuilder.PdfBytes, await response.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public void The_pdf_link_is_built_from_one_definition()
    {
        Assert.Equal("/angebot/a%2Fb/pdf", RenoTrack.Website.Pages.AngebotPdfModel.UrlFor("a/b"));
    }

    private static string Header(HttpResponseMessage response, string name)
    {
        if (response.Headers.TryGetValues(name, out var values))
        {
            return string.Join(", ", values);
        }

        return response.Content.Headers.TryGetValues(name, out var contentValues)
            ? string.Join(", ", contentValues)
            : string.Empty;
    }
}
