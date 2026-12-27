using MigraDoc.DocumentObjectModel;
using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The invoice on the same letter paper as the Angebot (<b>D154</b>): one row for what is billed, the
/// totals with each VAT rate, the payment request with the due date and, when an account is configured, the
/// code a banking app reads. It prints what it is given and computes nothing (BR-5, D111).
/// </summary>
internal sealed class InvoiceLayout(LetterLayout letter)
{
    /// <summary>
    /// § 14 (4) No. 9 UStG: a private customer must be told to keep an invoice for work on a property for two
    /// years. RenoTrack does not know who is a private customer, so the sentence says whom it concerns and
    /// stands on every invoice (<b>D166</b>).
    /// </summary>
    private const string RetentionNotice =
        "Hinweis: Als privater Auftraggeber sind Sie gesetzlich verpflichtet, diese Rechnung zwei Jahre lang aufzubewahren (§ 14b Abs. 1 UStG).";

    public Document Build(InvoiceDocument document, bool isDraft)
    {
        var name = $"Rechnung {document.InvoiceNumber}";
        var pdf = letter.NewDocument(
            isDraft ? $"{name} (Entwurf)" : name, $"{name} vom {LetterLayout.Date(document.IssuedOn)}", isDraft);
        var section = pdf.LastSection;

        // Never assumed: a single date (or a period that starts and ends on one day) is a service date; two
        // different days are a period; none at all is an advance payment, and the letter says so (D166).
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
        LetterLayout.AddText(section, document.ServicePeriodStart is null
            ? "vielen Dank für Ihren Auftrag. Hiermit berechnen wir Ihnen eine Abschlagszahlung für die folgenden, noch nicht vollständig ausgeführten Leistungen:"
            : "vielen Dank für Ihren Auftrag. Hiermit stellen wir Ihnen die folgenden Leistungen in Rechnung:");

        var table = AddPosition(section, document);
        table.AddTotals(Totals(document));
        table.KeepWithLastItem();

        // Its own part: with a long description it moves to the next page as a whole, and the item and its
        // total stay where they are.
        var payment = new LetterTable(section, showVat: false, withHeading: false);
        AddPayment(payment, document, isDraft);
        payment.AddText(RetentionNotice, before: 9);
        letter.AddRegards(payment);
        payment.KeepWithLastItem();

        return pdf;
    }

    /// <summary>One position: an invoice bills one described amount (SRS Q20), net of VAT.</summary>
    private static LetterTable AddPosition(Section section, InvoiceDocument document)
    {
        var table = new LetterTable(section, showVat: false);

        // The Admin's words, verbatim, with their own line breaks; the first line is the heading.
        var lines = document.Description.Split('\n');
        table.AddItem("1.", lines[0], lines.Skip(1), "1,00 psch.", document.NetTotal, document.NetTotal);
        return table;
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

    private void AddPayment(LetterTable table, InvoiceDocument document, bool isDraft)
    {
        table.AddText(
            string.IsNullOrWhiteSpace(letter.Iban)
                ? "Bitte überweisen Sie den Betrag unter Angabe der Rechnungsnummer."
                : "Bitte überweisen Sie den Betrag unter Angabe der Rechnungsnummer auf das unten angegebene Konto.",
            before: 18);
        table.AddText($"Der Rechnungsbetrag ist bis zum {LetterLayout.Date(document.DueOn)} fällig.", after: 9);

        // Never on a draft: nobody may pay an invoice that has not been issued.
        if (isDraft || PaymentCode.Png(letter.AccountHolder, letter.Iban, letter.Bic, document.PayableAmount, document.InvoiceNumber) is not { } code)
        {
            return;
        }

        var facts = new List<(string, string)> { ("Empfänger", letter.AccountHolder), ("IBAN", letter.Iban!) };
        if (!string.IsNullOrWhiteSpace(letter.Bic))
        {
            facts.Add(("BIC", letter.Bic));
        }

        facts.Add(("Betrag", document.GrossTotal));
        facts.Add(("Zweck", document.InvoiceNumber));
        table.AddBox(facts, code, "Bequem bezahlen: mit der Banking-App scannen");
    }
}
