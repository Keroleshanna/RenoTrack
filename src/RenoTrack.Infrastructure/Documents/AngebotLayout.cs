using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;
using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The Angebot on the company's letter paper (<b>D154</b>). It prints the figures it is given and computes
/// nothing (BR-11).
/// </summary>
internal sealed class AngebotLayout(LetterLayout letter)
{
    public Document Build(AngebotDocument document)
    {
        var name = $"Angebot {document.AngebotNumber}";
        var pdf = letter.NewDocument(document.IsDraft ? $"{name} (Entwurf)" : name, document.IsDraft);
        var section = pdf.LastSection;

        letter.AddLetterHead(
            section,
            document.Customer,
            "Angebots-Nr.",
            document.AngebotNumber,
            [("Datum", LetterLayout.Date(document.IssuedOn))],
            customerNumber: null,
            document.IsDraft ? $"{name} – ENTWURF" : name);

        // A revision says which earlier Angebot it replaces, so the customer knows which one counts.
        if (document.ReplacesAngebotNumber is { } replaced)
        {
            LetterLayout.AddText(section, $"Dieses Angebot ersetzt Angebot {replaced}.");
        }

        LetterLayout.AddText(section, "Sehr geehrte Damen und Herren,");
        LetterLayout.AddText(section, "vielen Dank für Ihre Anfrage. Gerne unterbreiten wir Ihnen das gewünschte freibleibende Angebot:");

        AddItems(section, document);

        LetterLayout.AddTotals(section, Totals(document));

        LetterLayout.AddText(section, "Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.", gapAfter: false).Format.KeepWithNext = true;
        LetterLayout.AddText(section, "Wir bedanken uns sehr für Ihr Vertrauen.", gapAfter: false).Format.KeepWithNext = true;
        letter.AddRegards(section);

        return pdf;
    }

    /// <summary>
    /// With one section its title stands above the table and the lines count 1., 2., 3. With several, each
    /// opens with its title and closes with its subtotal, and the lines count 1.1, 1.2, 2.1.
    /// </summary>
    private static void AddItems(Section section, AngebotDocument document)
    {
        var single = document.Sections.Count == 1;
        if (single)
        {
            LetterLayout.AddText(section, document.Sections[0].Title);
        }

        // A VAT column only when the rates differ: with one rate the totals already say it.
        var showVat = document.Sections.SelectMany(s => s.Lines).Select(line => line.VatRate).Distinct().Count() > 1;
        var table = LetterLayout.AddItemTable(section, showVat);

        for (var index = 0; index < document.Sections.Count; index++)
        {
            var part = document.Sections[index];
            if (!single)
            {
                AddBand(table, $"{index + 1}.", part.Title, amount: null).KeepWith = 1;
            }

            for (var number = 0; number < part.Lines.Count; number++)
            {
                AddItem(table, single ? $"{number + 1}." : part.Lines[number].Position, part.Lines[number], showVat);
            }

            if (!single)
            {
                AddBand(table, string.Empty, "Zwischensumme", part.Subtotal);
            }
        }
    }

    private static void AddItem(Table table, string position, DocumentLine line, bool showVat)
    {
        string[] cells = showVat
            ? [position, line.Description, line.Quantity, line.VatRate, line.UnitPrice, line.LineTotal]
            : [position, line.Description, line.Quantity, line.UnitPrice, line.LineTotal];
        var row = LetterLayout.AddRow(table, cells, shaded: false, bold: false);
        row.BottomPadding = Unit.FromPoint(8);

        var description = row.Cells[1];
        ((Paragraph)description.Elements[0]!).Format.Font.Bold = true;

        if (!string.IsNullOrWhiteSpace(line.Specification))
        {
            // The writer's words, with their own line breaks, under the bold title.
            foreach (var detail in line.Specification.Split('\n'))
            {
                LetterLayout.Spacing(LetterLayout.AddLine(description, detail), 14.4);
            }
        }
    }

    private static Row AddBand(Table table, string position, string title, string? amount)
    {
        var last = table.Columns.Count - 1;
        var row = LetterLayout.AddRow(table, [position, title], shaded: amount is null, bold: true);
        row.Cells[1].MergeRight = last - 2;

        if (amount is not null)
        {
            row.BottomPadding = Unit.FromPoint(8);
            LetterLayout.AddLine(row.Cells[last], amount).Format.Alignment = ParagraphAlignment.Right;
        }

        return row;
    }

    private static List<(string, string)> Totals(AngebotDocument document)
    {
        var severalRates = document.VatBreakdown.Count > 1;
        return
        [
            ("Gesamtbetrag netto", document.NetTotal),
            .. document.VatBreakdown.Select(vat => (
                severalRates ? $"Umsatzsteuer {vat.VatRate} auf {vat.NetAmount}" : $"Umsatzsteuer {vat.VatRate}",
                vat.VatAmount)),
            ("Gesamtbetrag brutto", document.GrossTotal),
        ];
    }
}
