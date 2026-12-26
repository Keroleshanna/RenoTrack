using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The table that carries an Angebot or an invoice: the items, the totals and the closing words
/// (<b>D159</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>One table, because of the page break.</b> MigraDoc keeps rows of a table together, but not a table
/// with what follows it. As separate parts the totals landed alone on a second page. Here they travel with
/// the last item, under the repeated heading, and the greeting travels with them.
/// </para>
/// <para>
/// <b>MigraDoc never splits a row.</b> A text of a few lines stays whole. A longer one is laid out as
/// several rows without a line between them, so it fills the page and goes on overleaf instead of leaving
/// half a page empty, or running off its foot.
/// </para>
/// </remarks>
internal sealed class LetterTable
{
    private const double Padding = 3.5;
    private const double LineHeight = 12.6;

    /// <summary>Up to this many lines an item is never split.</summary>
    private const int LinesKeptWhole = 8;

    /// <summary>The lines per row of a longer item. The last row takes a short rest along.</summary>
    private const int LinesPerRow = 4;

    private static readonly Color Ink = new(38, 50, 66);
    private static readonly Color Muted = new(84, 94, 108);
    private static readonly Color Band = new(238, 241, 245);
    private static readonly Color Hairline = new(214, 219, 226);

    private readonly Table table;
    private readonly double descriptionWidth;

    /// <summary>The first row of the part that must not be separated from what comes next.</summary>
    private int keptFrom = -1;

    /// <param name="section">The page the table stands on.</param>
    /// <param name="showVat">Whether each item names its own VAT rate.</param>
    /// <param name="withHeading">
    /// False for a part without items, such as the payment: a repeated "Pos., Menge, Preis" above it would
    /// announce what is not there.
    /// </param>
    public LetterTable(Section section, bool showVat, bool withHeading = true)
    {
        table = section.AddTable();
        table.LeftPadding = Unit.FromPoint(Padding);
        table.RightPadding = Unit.FromPoint(Padding);
        table.Rows.LeftIndent = 0;

        double[] fixedWidths = showVat ? [30, 60, 38, 72, 76] : [30, 60, 74, 78];
        descriptionWidth = LetterLayout.TableWidth - fixedWidths.Sum();
        double[] widths = [fixedWidths[0], descriptionWidth, .. fixedWidths.Skip(1)];
        foreach (var width in widths)
        {
            table.AddColumn(Unit.FromPoint(width));
        }

        if (!withHeading)
        {
            keptFrom = 0;
            return;
        }

        string[] titles = showVat
            ? ["Pos.", "Beschreibung", "Menge", "MwSt.", "Einzelpreis", "Gesamtpreis"]
            : ["Pos.", "Beschreibung", "Menge", "Einzelpreis", "Gesamtpreis"];
        var heading = NewRow(5, 5);
        heading.HeadingFormat = true;
        heading.Shading.Color = Ink;
        for (var index = 0; index < titles.Length; index++)
        {
            Write(heading, index, titles[index], bold: true, Colors.White);
        }
    }

    private int LastColumn => table.Columns.Count - 1;

    private double DescriptionTextWidth => descriptionWidth - (2 * Padding);

    /// <summary>The title of a section. Never the last thing on a page.</summary>
    public void AddSectionTitle(string position, string title)
    {
        var row = NewRow(5, 5);
        row.Shading.Color = Band;
        row.KeepWith = 1;
        row.Cells[1].MergeRight = LastColumn - 1;
        Write(row, 0, position, bold: true, Ink);
        Write(row, 1, title, bold: true, Ink);
        keptFrom = -1;
    }

    /// <summary>One item: its title in bold, the writer's own lines below it, the figures beside it.</summary>
    public void AddItem(string position, string title, IEnumerable<string> details, params string[] figures)
    {
        var parts = Split(
        [
            .. Lines(title, bold: true),
            .. details.SelectMany(detail => Lines(detail, bold: false)),
        ]);

        for (var index = 0; index < parts.Count; index++)
        {
            var row = NewRow(index == 0 ? 6 : 0, index == parts.Count - 1 ? 7 : 0);
            foreach (var paragraph in Paragraphs(parts[index]))
            {
                Write(row, 1, paragraph.Text, paragraph.Bold, paragraph.Bold ? Ink : Muted);
            }

            if (index == 0)
            {
                Write(row, 0, position, bold: false, Ink);
                for (var figure = 0; figure < figures.Length; figure++)
                {
                    Write(row, figure + 2, figures[figure], bold: figure == figures.Length - 1, Ink);
                }

                // A title alone at the foot of a page says nothing about what follows it.
                if (parts.Count > 1)
                {
                    row.KeepWith = 1;
                }
            }
        }

        var last = table.Rows[^1];
        last.Borders.Bottom.Width = 0.5;
        last.Borders.Bottom.Color = Hairline;
        keptFrom = table.Rows.Count - 1;
    }

    /// <summary>The section's subtotal, kept with its last item.</summary>
    public void AddSubtotal(string label, string amount)
    {
        var row = NewRow(5, 9);
        row.Cells[0].MergeRight = LastColumn - 1;
        AlignRight(Write(row, 0, label, bold: true, Ink));
        Write(row, LastColumn, amount, bold: true, Ink);
    }

    /// <summary>Net, each VAT rate, and the gross amount as the one figure nobody can overlook.</summary>
    public void AddTotals(IReadOnlyList<(string Label, string Amount)> lines)
    {
        for (var index = 0; index < lines.Count; index++)
        {
            var isGross = index == lines.Count - 1;
            var row = NewRow(isGross ? 6 : index == 0 ? 9 : 3, isGross ? 6 : index == lines.Count - 2 ? 7 : 2);
            var color = isGross ? Colors.White : Ink;
            row.Cells[0].MergeRight = LastColumn - 1;
            AlignRight(Write(row, 0, lines[index].Label, isGross, color));
            Write(row, LastColumn, lines[index].Amount, isGross, color);
            if (isGross)
            {
                row.Shading.Color = Ink;
            }
        }
    }

    /// <summary>A line of the letter below the totals, over the whole width.</summary>
    public Paragraph AddText(string text, double before = 0, double after = 0, bool bold = false)
    {
        var row = NewRow(before, after);
        row.Cells[0].MergeRight = LastColumn;
        // Flush with the letter's other paragraphs, not with the text inside the table.
        var paragraph = Write(row, 0, text, bold, Colors.Black);
        paragraph.Format.LeftIndent = Unit.FromPoint(-Padding);
        return paragraph;
    }

    /// <summary>A shaded box in two halves: text on the left, a small picture on the right.</summary>
    public void AddBox(IReadOnlyList<(string Label, string Value)> facts, byte[] picture, string caption)
    {
        var row = NewRow(7, 7);
        row.Shading.Color = Band;
        row.VerticalAlignment = VerticalAlignment.Center;

        var left = row.Cells[0];
        left.MergeRight = 1;
        foreach (var (label, value) in facts)
        {
            var line = Write(row, 0, label, bold: false, Muted);
            line.Format.LeftIndent = Unit.FromPoint(76);
            line.Format.FirstLineIndent = Unit.FromPoint(-70);
            line.Format.TabStops.ClearAll();
            line.Format.TabStops.AddTabStop(Unit.FromPoint(76));
            line.AddTab();
            line.AddFormattedText(LetterLayout.Text(value), TextFormat.Bold).Color = Ink;
        }

        var right = row.Cells[2];
        right.MergeRight = LastColumn - 2;
        var code = right.AddParagraph();
        code.Format.Alignment = ParagraphAlignment.Center;
        var image = code.AddImage("base64:" + Convert.ToBase64String(picture));
        image.Width = Unit.FromPoint(70);
        image.LockAspectRatio = true;

        var note = right.AddParagraph(LetterLayout.Text(caption));
        note.Format.Alignment = ParagraphAlignment.Center;
        note.Format.SpaceBefore = Unit.FromPoint(3);
        note.Format.Font.Size = Unit.FromPoint(7);
        note.Format.Font.Color = Muted;
    }

    /// <summary>
    /// Ties everything after the last item to that item, so that no total ever stands alone on a page. Call
    /// it once a section, or the table, is complete. A table without items is kept together as a whole.
    /// </summary>
    public void KeepWithLastItem()
    {
        if (keptFrom >= 0 && table.Rows.Count - 1 > keptFrom)
        {
            table.Rows[keptFrom].KeepWith = table.Rows.Count - 1 - keptFrom;
        }
    }

    private Row NewRow(double top, double bottom)
    {
        var row = table.AddRow();
        row.TopPadding = Unit.FromPoint(top);
        row.BottomPadding = Unit.FromPoint(bottom);
        return row;
    }

    private Paragraph Write(Row row, int column, string text, bool bold, Color color)
    {
        var width = column == 1 && row.Cells[1].MergeRight == 0 ? DescriptionTextWidth : double.MaxValue;
        var paragraph = row.Cells[column].AddParagraph(
            width == double.MaxValue
                ? LetterLayout.Text(text)
                : TextFitting.BreakLongWords(LetterLayout.Text(text), width, LetterLayout.TextSize, bold));
        LetterLayout.Spacing(paragraph, LineHeight);
        paragraph.Format.Font.Bold = bold;
        paragraph.Format.Font.Color = color;
        paragraph.Format.Alignment = column < 2 ? ParagraphAlignment.Left : ParagraphAlignment.Right;
        return paragraph;
    }

    private static void AlignRight(Paragraph paragraph) => paragraph.Format.Alignment = ParagraphAlignment.Right;

    private readonly record struct Line(string Text, bool Bold, bool StartsParagraph);

    private IEnumerable<Line> Lines(string text, bool bold)
    {
        var fitted = TextFitting.BreakLongWords(LetterLayout.Text(text), DescriptionTextWidth, LetterLayout.TextSize, bold);
        return TextFitting.Wrap(fitted, DescriptionTextWidth, LetterLayout.TextSize, bold)
            .Select((line, index) => new Line(line, bold, index == 0));
    }

    private static List<IReadOnlyList<Line>> Split(List<Line> lines)
    {
        if (lines.Count <= LinesKeptWhole)
        {
            return [lines];
        }

        var parts = new List<IReadOnlyList<Line>>();
        for (var start = 0; start < lines.Count;)
        {
            var rest = lines.Count - start;
            var take = rest < 2 * LinesPerRow ? rest : LinesPerRow;
            parts.Add(lines.GetRange(start, take));
            start += take;
        }

        return parts;
    }

    /// <summary>The lines of one row as paragraphs again, so that copying the text gives whole sentences.</summary>
    private static IEnumerable<Line> Paragraphs(IReadOnlyList<Line> lines)
    {
        Line? current = null;
        foreach (var line in lines)
        {
            if (current is { } open && !line.StartsParagraph)
            {
                current = open with { Text = $"{open.Text} {line.Text}" };
                continue;
            }

            if (current is { } finished)
            {
                yield return finished;
            }

            current = line;
        }

        if (current is { } rest)
        {
            yield return rest;
        }
    }
}
