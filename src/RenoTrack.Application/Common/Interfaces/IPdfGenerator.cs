using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Application.Common.Interfaces;

/// <summary>
/// Renders the company's customer-facing documents as PDF (Phase 14, <b>D110</b>;
/// <c>Architecture.md</c> §4).
/// </summary>
/// <remarks>
/// <para>
/// <b>One method per document type, named</b> — the same shape as <c>IEmailSender</c>, and for the
/// same reason: a generic <c>Render(template, data)</c> would hide which documents this system can
/// actually produce behind a string.
/// </para>
/// <para>
/// <b>It returns bytes and stores nothing.</b> Where a document is kept, and whether it is kept at
/// all, is the caller's decision — and for an invoice it is a legal one (an issued invoice is
/// archived as sent, never re-derived from data that may since have changed). Mixing generation and
/// storage would bury that decision inside a renderer.
/// </para>
/// <para>
/// <b>It grows one method per real use case</b>, exactly as the repositories do (§4). The Angebot
/// came first because every figure it prints already existed; the invoice followed in Slice 2, once
/// the description and per-rate VAT lines BR-5 requires were stored (D111).
/// </para>
/// </remarks>
public interface IPdfGenerator
{
    /// <summary>Renders an Angebot. The returned bytes are a complete PDF file.</summary>
    byte[] RenderAngebot(AngebotDocument document);

    /// <summary>
    /// Renders an Invoice (Phase 14 Slice 2, D111). The returned bytes are a complete PDF file.
    /// Build the document with <see cref="InvoiceDocumentFactory"/>, which refuses an invoice the
    /// document would misrepresent. Its one production caller is the send handler, which renders
    /// an invoice exactly once and archives the bytes as the issued document (Phase 14 Slice 3a,
    /// D113, BR-15). Nothing renders an issued invoice again.
    /// </summary>
    byte[] RenderInvoice(InvoiceDocument document);

    /// <summary>
    /// Renders a <c>Draft</c> Invoice as a preview, marked <c>ENTWURF</c> across every page and
    /// headed as a draft. It is never stored and never sent: the issued document is still rendered
    /// exactly once, by the send handler (BR-15). A preview is for the Admin to check, or to show the
    /// customer what is coming — the watermark keeps it from passing as the invoice itself.
    /// </summary>
    byte[] RenderInvoiceDraft(InvoiceDocument document);
}
