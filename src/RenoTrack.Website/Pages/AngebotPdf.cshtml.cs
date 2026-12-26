using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using RenoTrack.Website.PublicApi;

namespace RenoTrack.Website.Pages;

/// <summary>
/// The customer's download of their Angebot as a PDF (<b>D155</b>), the same document the email carried.
/// The twin of <see cref="InvoicePdfModel"/> and under the same rules: the API's file is read in full
/// and checked first, so every failure is still an honest page of this Website's own.
/// </summary>
/// <remarks>
/// A Razor Page, so its route carries the <c>token</c> parameter and every protection keyed on it.
/// The link is not consumed, and works after a decision too: reading stays allowed (BR-4).
/// </remarks>
public sealed class AngebotPdfModel(IPublicAngebotClient client) : PageModel
{
    [FromRoute]
    public string Token { get; set; } = string.Empty;

    public CustomerDocumentOutcome Outcome { get; private set; } = CustomerDocumentOutcome.Unavailable;

    /// <summary>The Angebot's page, offered from the state where it can still help.</summary>
    public string AngebotUrl => $"/angebot/{Uri.EscapeDataString(Token)}";

    /// <summary>The one definition of this route's address, shared with the page that links here.</summary>
    public static string UrlFor(string token) => $"/angebot/{Uri.EscapeDataString(token)}/pdf";

    public async Task<IActionResult> OnGetAsync(CancellationToken cancellationToken)
    {
        var result = await client.GetAngebotDocumentAsync(Token, cancellationToken);

        Outcome = result.Outcome;

        if (result.Outcome == CustomerDocumentOutcome.Available)
        {
            return File(result.Document!.Content, CustomerDocument.PdfContentType, result.Document.FileName);
        }

        Response.StatusCode = result.Outcome switch
        {
            CustomerDocumentOutcome.NotFound => StatusCodes.Status404NotFound,
            CustomerDocumentOutcome.Expired => StatusCodes.Status410Gone,
            _ => StatusCodes.Status503ServiceUnavailable,
        };

        return Page();
    }
}
