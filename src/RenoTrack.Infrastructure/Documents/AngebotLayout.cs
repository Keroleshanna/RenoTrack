using MigraDoc.DocumentObjectModel;
using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The Angebot on the company's letter paper (<b>D154</b>, <b>D159</b>). It prints the figures it is given
/// and computes nothing (BR-11).
/// </summary>
internal sealed class AngebotLayout(LetterLayout letter)
{
    public Document Build(AngebotDocument document)
    {
        var name = $"Angebot {document.AngebotNumber}";
        var date = LetterLayout.Date(document.IssuedOn);
        var pdf = letter.NewDocument(document.IsDraft ? $"{name} (Entwurf)" : name, $"{name} vom {date}", document.IsDraft);
        var section = pdf.LastSection;

        letter.AddLetterHead(
            section,
            document.Customer,
            "Angebots-Nr.",
            document.AngebotNumber,
            [("Datum", date)],
            customerNumber: null,
            document.IsDraft ? $"{name} – ENTWURF" : name);

        // A revision says which earlier Angebot it replaces, so the customer knows which one counts.
        if (document.ReplacesAngebotNumber is { } replaced)
        {
            LetterLayout.AddText(section, $"Dieses Angebot ersetzt Angebot {replaced}.");
        }

        LetterLayout.AddText(section, "Sehr geehrte Damen und Herren,");
        LetterLayout.AddText(section, "vielen Dank für Ihre Anfrage. Gerne unterbreiten wir Ihnen das gewünschte freibleibende Angebot:");

        var table = AddItems(section, document);
        table.AddTotals(Totals(document));
        table.AddText("Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.", before: 18);
        table.AddText("Wir bedanken uns sehr für Ihr Vertrauen.");
        letter.AddRegards(table);
        table.KeepWithLastItem();

        return pdf;
    }

    /// <summary>
    /// With one section its title stands above the table and the lines count 1., 2., 3. With several, each
    /// opens with its title and closes with its subtotal, and the lines count 1.1, 1.2, 2.1.
    /// </summary>
    private static LetterTable AddItems(Section section, AngebotDocument document)
    {
        var single = document.Sections.Count == 1;
        if (single)
        {
            LetterLayout.AddText(section, document.Sections[0].Title).Format.Font.Bold = true;
        }

        // A VAT column only when the rates differ: with one rate the totals already say it.
        var showVat = document.Sections.SelectMany(s => s.Lines).Select(line => line.VatRate).Distinct().Count() > 1;
        var table = new LetterTable(section, showVat);

        for (var index = 0; index < document.Sections.Count; index++)
        {
            var part = document.Sections[index];
            if (!single)
            {
                table.AddSectionTitle($"{index + 1}.", part.Title);
            }

            for (var number = 0; number < part.Lines.Count; number++)
            {
                var line = part.Lines[number];
                table.AddItem(
                    single ? $"{number + 1}." : line.Position,
                    line.Description,
                    // The writer's words, with their own line breaks, under the bold title.
                    string.IsNullOrWhiteSpace(line.Specification) ? [] : line.Specification.Split('\n'),
                    showVat
                        ? [line.Quantity, line.VatRate, line.UnitPrice, line.LineTotal]
                        : [line.Quantity, line.UnitPrice, line.LineTotal]);
            }

            if (!single)
            {
                table.AddSubtotal("Zwischensumme", part.Subtotal);
                table.KeepWithLastItem();
            }
        }

        return table;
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
