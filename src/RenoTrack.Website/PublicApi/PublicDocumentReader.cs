using System.Net;

namespace RenoTrack.Website.PublicApi;

/// <summary>
/// Fetches the PDF behind a customer's link, for both flows that have one: the invoice (D114) and the
/// Angebot (D155). One implementation, so neither download can lose a check the other has.
/// </summary>
/// <remarks>
/// <b>Read in full and checked before a byte is returned</b>: the declared type, the PDF signature and
/// a size limit. <b>Neither the token nor the address is ever logged.</b>
/// </remarks>
internal static class PublicDocumentReader
{
    private static readonly byte[] PdfSignature = "%PDF-"u8.ToArray();

    /// <param name="surface">The API's route segment before the token: <c>invoices</c> or <c>angebote</c>.</param>
    /// <param name="fallbackFileName">The name to save under when the API declared no usable one.</param>
    public static async Task<CustomerDocumentResult> GetAsync(
        HttpClient httpClient,
        ILogger logger,
        string surface,
        string token,
        string fallbackFileName,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.NotFound);
        }

        try
        {
            // Headers first, so a declared length over the bound is refused before any body is read.
            using var response = await httpClient.GetAsync(
                $"api/v1/public/{surface}/{Uri.EscapeDataString(token)}/document",
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);

            switch (response.StatusCode)
            {
                case HttpStatusCode.OK:
                    return await ReadAsync(response, logger, fallbackFileName, cancellationToken);

                case HttpStatusCode.NotFound:
                    return CustomerDocumentResult.Of(CustomerDocumentOutcome.NotFound);

                case HttpStatusCode.Gone:
                    return CustomerDocumentResult.Of(CustomerDocumentOutcome.Expired);

                // A valid link to an Invoice that has no archived document (D113). A state to report,
                // not a fault, so it is not logged as one.
                case HttpStatusCode.Conflict:
                    return CustomerDocumentResult.Of(CustomerDocumentOutcome.NoDocument);

                case HttpStatusCode.BadRequest:
                    logger.LogError("The public document endpoint rejected this Website's request as malformed.");
                    return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);

                default:
                    logger.LogWarning(
                        "The public document endpoint answered {StatusCode}.",
                        (int)response.StatusCode);
                    return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or IOException)
        {
            logger.LogError(exception, "The public document endpoint could not be reached.");
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
        }
    }

    /// <summary>
    /// Reads a 200 in full and passes it on only if it is what it claims to be: declared as
    /// <c>application/pdf</c>, at most <see cref="CustomerDocument.MaxBytes"/>, and beginning
    /// with the PDF signature. Anything else is an outage. This Website never forwards an HTML error
    /// page, or an unbounded body, as a customer's document.
    /// </summary>
    private static async Task<CustomerDocumentResult> ReadAsync(
        HttpResponseMessage response,
        ILogger logger,
        string fallbackFileName,
        CancellationToken cancellationToken)
    {
        var mediaType = response.Content.Headers.ContentType?.MediaType;
        if (!string.Equals(mediaType, CustomerDocument.PdfContentType, StringComparison.OrdinalIgnoreCase))
        {
            logger.LogError("The public document endpoint returned 200 with a media type that is not a PDF.");
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
        }

        if (response.Content.Headers.ContentLength > CustomerDocument.MaxBytes)
        {
            logger.LogError("The public document endpoint declared a document over this Website's size limit.");
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
        }

        var content = await ReadBoundedAsync(response.Content, cancellationToken);
        if (content is null)
        {
            logger.LogError("The public document endpoint sent a document over this Website's size limit.");
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
        }

        if (!content.AsSpan().StartsWith(PdfSignature))
        {
            logger.LogError("The public document endpoint returned 200 with a body that is not a PDF.");
            return CustomerDocumentResult.Of(CustomerDocumentOutcome.Unavailable);
        }

        var disposition = response.Content.Headers.ContentDisposition;
        var fileName = CustomerDocumentFileName.From(disposition?.FileNameStar ?? disposition?.FileName, fallbackFileName);

        return CustomerDocumentResult.Available(new CustomerDocument(fileName, content));
    }

    /// <summary>
    /// Reads at most <see cref="CustomerDocument.MaxBytes"/>, and returns null if the body
    /// holds more. A declared length can be absent or wrong, so the bound is enforced on the bytes
    /// themselves.
    /// </summary>
    private static async Task<byte[]?> ReadBoundedAsync(HttpContent content, CancellationToken cancellationToken)
    {
        await using var source = await content.ReadAsStreamAsync(cancellationToken);
        using var buffer = new MemoryStream();
        var chunk = new byte[81920];

        int read;
        while ((read = await source.ReadAsync(chunk, cancellationToken)) > 0)
        {
            if (buffer.Length + read > CustomerDocument.MaxBytes)
            {
                return null;
            }

            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }
}
