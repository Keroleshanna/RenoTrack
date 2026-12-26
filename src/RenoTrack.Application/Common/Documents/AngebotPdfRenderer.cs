using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common.Documents;

/// <summary>
/// Renders an Angebot as the one PDF everybody gets: staff in the Dashboard, the customer behind the
/// link, and the customer's email (<b>D155</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>One place, so the copies cannot differ.</b> The date on the document is the day it was sent,
/// or today while it has not been, and the draft mark follows the status.
/// </para>
/// <para>
/// <b>Rendered when asked, never archived</b>, unlike an issued Invoice (BR-15). An Angebot is not
/// an accounting document, and nothing on it can change once it was sent: editing is locked, and a
/// correction is a new Angebot with its own number.
/// </para>
/// <para>
/// A reader that needs an Angebot takes this class rather than <see cref="IPdfGenerator"/>. It can
/// render nothing else, which is what keeps the readers of an issued invoice unable to render one.
/// </para>
/// </remarks>
public sealed class AngebotPdfRenderer(IPdfGenerator pdfGenerator, InvoiceCalendar calendar, TimeProvider timeProvider)
{
    public RenderedDocumentFile Render(Angebot angebot, Lead lead)
    {
        ArgumentNullException.ThrowIfNull(angebot);
        ArgumentNullException.ThrowIfNull(lead);

        var issuedOn = calendar.DateOf(angebot.SentAt ?? timeProvider.GetUtcNow().UtcDateTime);
        var document = AngebotDocumentFactory.Create(angebot, lead, issuedOn);

        return new RenderedDocumentFile(
            AngebotDocumentFileName.For(angebot.AngebotNumber, document.IsDraft),
            pdfGenerator.RenderAngebot(document));
    }
}
