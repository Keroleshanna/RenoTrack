using MigraDoc.DocumentObjectModel;
using MigraDoc.Rendering;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// Renders the company's documents with MigraDoc/PDFsharp (Phase 14, <b>D110</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>A document model, not HTML.</b> <c>Architecture.md</c> §4 anticipated an HTML→PDF step; the
/// library actually chosen composes the document directly. The reasoning is recorded in D110 — in
/// short, every HTML→PDF route either ships a browser into the deployment or carries a licence with
/// a revenue trigger, and this product is sold to companies.
/// </para>
/// <para>
/// <b>It prints what it is given and computes nothing.</b> Every figure arrives formatted
/// (<see cref="AngebotDocument"/>), because BR-11's rounding is the Domain's and a renderer that
/// re-derives a total is a second opinion about what the company charges.
/// </para>
/// <para>
/// <b>The company's legal identity is read here</b>, from configuration, and an incomplete identity
/// is refused rather than printed around (D110).
/// </para>
/// <para>
/// <b>Every failure here is a server fault, and is typed so the API reports it as one (Phase 14
/// Slice 3a, D113).</b> An incomplete identity throws <see cref="DocumentConfigurationException"/>,
/// and anything thrown while composing or rendering is wrapped in
/// <see cref="DocumentRenderingException"/>. Neither derives from <see cref="InvalidOperationException"/>
/// or <see cref="ArgumentException"/>, so neither can reach the 409/400 arms D59 reserves for Domain
/// guards: both are unmapped 500s with no detail. Missing <em>business</em> data — a customer address,
/// an invoice description — is refused before this class is called, by <c>InvoiceDocumentFactory</c>,
/// as the 409 an Admin can act on.
/// </para>
/// </remarks>
public sealed class MigraDocPdfGenerator(CompanyLegalIdentityOptions companyIdentity) : IPdfGenerator
{
    /// <summary>
    /// One document at a time in the whole process. PDFsharp keeps its fonts in shared state that is not
    /// safe for concurrent use: rendered in parallel, one document in four had words in the wrong size or
    /// place, and no exception said so (<b>D159</b>).
    /// </summary>
    private static readonly Lock Rendering = new();

    private readonly LetterLayout letter = new(companyIdentity);

    public byte[] RenderAngebot(AngebotDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => new AngebotLayout(letter).Build(document));
    }

    public byte[] RenderInvoice(InvoiceDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => new InvoiceLayout(letter).Build(document, isDraft: false));
    }

    public byte[] RenderInvoiceDraft(InvoiceDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => new InvoiceLayout(letter).Build(document, isDraft: true));
    }

    /// <summary>
    /// Refuses before anything is composed when the issuer's identity is incomplete. Names every
    /// missing key and never a value (D110, D113).
    /// </summary>
    private void EnsureCompanyIdentityIsComplete()
    {
        if (!companyIdentity.IsComplete)
        {
            throw new DocumentConfigurationException(
                "A document cannot be generated without the company's own legal identity. Missing configuration: "
                + string.Join("', '", companyIdentity.MissingKeys().Select(key => $"'{key}'"))
                + ". These are the issuing company's own facts and are never invented; supply them per deployment "
                + "(see DEPLOYMENT_CONFIGURATION.md).");
        }
    }

    /// <summary>
    /// Composes and renders, converting any fault into <see cref="DocumentRenderingException"/> so a
    /// BCL exception type thrown deep inside the library can never be mistaken for a Domain refusal
    /// (D113). Font installation is inside the boundary too: an unresolvable font is a rendering
    /// fault like any other.
    /// </summary>
    private static byte[] RenderWrapped(Func<Document> compose)
    {
        try
        {
            EmbeddedFontResolver.EnsureInstalled();

            lock (Rendering)
            {
                return Render(compose());
            }
        }
        catch (Exception exception)
        {
            throw new DocumentRenderingException(exception);
        }
    }

    private static byte[] Render(Document document)
    {
        var renderer = new PdfDocumentRenderer { Document = document };
        renderer.RenderDocument();

        using var stream = new MemoryStream();
        renderer.PdfDocument.Save(stream, false);
        return stream.ToArray();
    }
}
