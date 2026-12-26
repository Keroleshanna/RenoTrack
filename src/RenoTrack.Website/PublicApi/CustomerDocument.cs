namespace RenoTrack.Website.PublicApi;

/// <summary>
/// What happened when the Website asked the API for the archived PDF behind a token link.
/// </summary>
public enum CustomerDocumentOutcome
{
    /// <summary>The API served a PDF that passed every check. 200.</summary>
    Available,

    /// <summary>No such link, or a link to something other than an Invoice. 404.</summary>
    NotFound,

    /// <summary>The link's validity window has closed. 410.</summary>
    Expired,

    /// <summary>
    /// The link is valid and the Invoice has no archived document. The API answers 409: the Invoice
    /// was sent before invoice documents were archived (D113), and none is ever made for it.
    /// </summary>
    NoDocument,

    /// <summary>
    /// The API could not answer, or answered with something that is not a PDF this Website will pass
    /// on: the wrong media type, no <c>%PDF-</c> signature, or more than
    /// <see cref="CustomerDocument.MaxBytes"/>.
    /// </summary>
    Unavailable,
}

/// <summary>
/// An archived invoice PDF, fully read and checked, on its way to the customer.
/// </summary>
/// <remarks>
/// <b>Buffered, not streamed, deliberately (D114).</b> A body that has started streaming cannot be
/// turned back into an honest error page, and a PDF cannot be checked until it has been read. An
/// invoice is tens of kilobytes, so <see cref="MaxBytes"/> is far above any real document while still
/// bounding what this server will hold in memory for one request.
/// </remarks>
public sealed record CustomerDocument(string FileName, byte[] Content)
{
    /// <summary>10 MiB: the most this Website reads for one document.</summary>
    public const int MaxBytes = 10 * 1024 * 1024;

    /// <summary>The media type the API declares and this Website serves.</summary>
    public const string PdfContentType = "application/pdf";
}

/// <summary>The outcome of one document request, and the checked document when there is one.</summary>
public sealed record CustomerDocumentResult(
    CustomerDocumentOutcome Outcome,
    CustomerDocument? Document)
{
    public static CustomerDocumentResult Available(CustomerDocument document) =>
        new(CustomerDocumentOutcome.Available, document);

    public static CustomerDocumentResult Of(CustomerDocumentOutcome outcome) =>
        outcome == CustomerDocumentOutcome.Available
            ? throw new ArgumentException("An available result carries a document.", nameof(outcome))
            : new(outcome, null);
}
