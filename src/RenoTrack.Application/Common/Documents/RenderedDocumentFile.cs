namespace RenoTrack.Application.Common.Documents;

/// <summary>
/// A PDF rendered on request and handed straight to the caller: the file name it is delivered under
/// and its bytes. Nothing is stored — unlike <c>InvoiceDocumentFile</c>, which streams an archived,
/// issued invoice.
/// </summary>
public sealed record RenderedDocumentFile(string FileName, byte[] Content);
