using System.Globalization;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Common.Documents;

/// <summary>
/// Builds the <see cref="AngebotDocument"/> an Angebot prints as — the twin of
/// <see cref="InvoiceDocumentFactory"/>, and the first production route to
/// <c>IPdfGenerator.RenderAngebot</c>.
/// </summary>
/// <remarks>
/// <para>
/// <b>Every figure is the aggregate's own</b> (line totals, section subtotals, the per-rate VAT
/// breakdown and the totals, all rounded by the Domain per BR-11). This only formats them.
/// </para>
/// <para>
/// <b>The recipient is the Lead</b> — the person the offer is made to. An Angebot exists before any
/// Customer does (a Customer is created when an accepted offer becomes a Project).
/// </para>
/// <para>
/// <b>Draft until approved.</b> An offer that has not reached <c>ApprovedInternally</c> is printed
/// as a draft (<see cref="AngebotDocument.IsDraft"/>): it can be downloaded to read or discuss, but
/// never looks like the company's final word.
/// </para>
/// </remarks>
public static class AngebotDocumentFactory
{
    private static readonly CultureInfo German = CultureInfo.GetCultureInfo("de-DE");

    /// <summary>The statuses in which the company has not yet approved the offer.</summary>
    private static readonly AngebotStatus[] DraftStatuses =
    [
        AngebotStatus.Draft,
        AngebotStatus.InReview,
        AngebotStatus.ChangesRequested,
    ];

    public static AngebotDocument Create(Angebot angebot, Lead lead, DateOnly issuedOn)
    {
        ArgumentNullException.ThrowIfNull(angebot);
        ArgumentNullException.ThrowIfNull(lead);

        var sections = angebot.Sections
            .OrderBy(section => section.SortOrder)
            .Select(section => new DocumentSection(
                section.Title,
                section.Items
                    .Select((item, index) => new DocumentLine(
                        $"{section.SortOrder}.{index + 1}",
                        item.Description,
                        string.IsNullOrWhiteSpace(item.Specification) ? null : item.Specification,
                        $"{item.Quantity.ToString("0.###", German)} {UnitLabel(item.Unit.Code)}",
                        DocumentFormatting.Money(item.UnitPrice.Amount),
                        DocumentFormatting.VatRate(item.VatRate),
                        DocumentFormatting.Money(item.LineTotal.Amount)))
                    .ToList(),
                DocumentFormatting.Money(section.Subtotal.Amount)))
            .ToList();

        return new AngebotDocument(
            angebot.AngebotNumber,
            issuedOn,
            new DocumentRecipient(lead.Name, lead.Address),
            sections,
            angebot.VatBreakdown
                .Select(line => new DocumentVatLine(
                    DocumentFormatting.VatRate(line.Rate),
                    DocumentFormatting.Money(line.NetAmount.Amount),
                    DocumentFormatting.Money(line.VatAmount.Amount)))
                .ToList(),
            DocumentFormatting.Money(angebot.NetTotal.Amount),
            DocumentFormatting.Money(angebot.GrossTotal.Amount),
            IsDraft: DraftStatuses.Contains(angebot.Status),
            ReplacesAngebotNumber: angebot.RevisesAngebotNumber);
    }

    /// <summary>The stored unit code as a reader expects it on paper: <c>m2</c> prints as <c>m²</c>.</summary>
    private static string UnitLabel(string code) => code == "m2" ? "m²" : code;
}
