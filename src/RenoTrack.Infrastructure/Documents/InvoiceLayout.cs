using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Shapes;
using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The invoice on the same letter paper as the Angebot (<b>D154</b>): one row for what is billed, the
/// totals with each VAT rate, the payment request with the due date and, when an account is configured, the
/// code a banking app reads. It prints what it is given and computes nothing (BR-5, D111).
/// </summary>
internal sealed class InvoiceLayout(LetterLayout letter)
{
    public Document Build(InvoiceDocument document, bool isDraft)
    {
        var name = $"Rechnung {document.InvoiceNumber}";
        var pdf = letter.NewDocument(isDraft ? $"{name} (Entwurf)" : name, isDraft);
        var section = pdf.LastSection;

        // Printed only when the Admin gave one, and never assumed: a single date (or a period that starts
        // and ends on one day) is a service date; two different days are a period.
        var dates = new List<(string Label, string Value)> { ("Rechnungsdatum", LetterLayout.Date(document.IssuedOn)) };
        if (document.ServicePeriodStart is { } start)
        {
            dates.Add(document.ServicePeriodEnd is { } end && end != start
                ? ("Leistungszeitraum", $"{LetterLayout.Date(start)} – {LetterLayout.Date(end)}")
                : ("Leistungsdatum", LetterLayout.Date(start)));
        }

        // A draft says so in its title as well as in the watermark: a printout in black and white, or a
        // reader that drops the background, still cannot pass it off as the issued invoice.
        letter.AddLetterHead(
            section,
            document.Customer,
            "Rechnungs-Nr.",
            document.InvoiceNumber,
            dates,
            document.CustomerNumber,
            isDraft ? $"{name} – ENTWURF, keine gültige Rechnung" : name);

        LetterLayout.AddText(section, "Sehr geehrte Damen und Herren,");
        LetterLayout.AddText(section, "vielen Dank für Ihren Auftrag. Hiermit stellen wir Ihnen die folgenden Leistungen in Rechnung:");

        AddPosition(section, document);
        LetterLayout.AddTotals(section, Totals(document));
        AddPayment(section, document, isDraft);
        letter.AddRegards(section);

        return pdf;
    }

    /// <summary>One position: an invoice bills one described amount (SRS Q20), net of VAT.</summary>
    private static void AddPosition(Section section, InvoiceDocument document)
    {
        var table = LetterLayout.AddItemTable(section, showVat: false);

        // The Admin's words, verbatim, with their own line breaks; the first line is the heading.
        var lines = document.Description.Split('\n');
        var row = LetterLayout.AddRow(table, ["1.", lines[0], "1,00 psch.", document.NetTotal, document.NetTotal], shaded: false, bold: false);
        row.BottomPadding = Unit.FromPoint(8);
        ((Paragraph)row.Cells[1].Elements[0]!).Format.Font.Bold = true;

        foreach (var line in lines.Skip(1))
        {
            LetterLayout.Spacing(LetterLayout.AddLine(row.Cells[1], line), 14.4);
        }
    }

    /// <summary>
    /// One line per rate billed: BR-6 allows several in one invoice, and BR-5 requires each with its own
    /// amount. With several the reader also sees the VAT total, as the stored figure, not a sum.
    /// </summary>
    private static List<(string, string)> Totals(InvoiceDocument document)
    {
        var severalRates = document.VatBreakdown.Count > 1;
        var lines = new List<(string, string)> { ("Gesamtbetrag netto", document.NetTotal) };
        lines.AddRange(document.VatBreakdown.Select(vat => (
            severalRates ? $"Umsatzsteuer {vat.VatRate} auf {vat.NetAmount}" : $"Umsatzsteuer {vat.VatRate}",
            vat.VatAmount)));

        if (severalRates)
        {
            lines.Add(("Umsatzsteuer gesamt", document.VatTotal));
        }

        lines.Add(("Gesamtbetrag brutto", document.GrossTotal));
        return lines;
    }

    private void AddPayment(Section section, InvoiceDocument document, bool isDraft)
    {
        LetterLayout.AddText(
            section,
            string.IsNullOrWhiteSpace(letter.Iban)
                ? "Bitte überweisen Sie den Betrag unter Angabe der Rechnungsnummer."
                : "Bitte überweisen Sie den Betrag unter Angabe der Rechnungsnummer auf das unten angegebene Konto.",
            gapAfter: false).Format.KeepWithNext = true;
        LetterLayout.AddText(section, $"Der Rechnungsbetrag ist bis zum {LetterLayout.Date(document.DueOn)} fällig.").Format.KeepWithNext = true;

        // Never on a draft: nobody may pay an invoice that has not been issued.
        if (isDraft || PaymentCode.Png(letter.AccountHolder, letter.Iban, letter.Bic, document.PayableAmount, document.InvoiceNumber) is not { } code)
        {
            return;
        }

        var table = section.AddTable();
        table.KeepTogether = true;
        table.AddColumn(Unit.FromPoint(72));
        table.AddColumn(Unit.FromPoint(300));
        var row = table.AddRow();
        row.VerticalAlignment = MigraDoc.DocumentObjectModel.Tables.VerticalAlignment.Center;
        var image = row.Cells[0].AddParagraph().AddImage("base64:" + Convert.ToBase64String(code));
        image.Width = Unit.FromPoint(64);
        image.LockAspectRatio = true;
        LetterLayout.AddLine(row.Cells[1], "Bequem bezahlen: Code mit Ihrer Banking-App scannen.").Format.Font.Bold = true;
        LetterLayout.AddLine(row.Cells[1], "Empfänger, Betrag und Rechnungsnummer sind dann schon eingetragen.");
    }
}
