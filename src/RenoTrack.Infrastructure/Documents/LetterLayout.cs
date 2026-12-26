using System.Globalization;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Shapes;
using MigraDoc.DocumentObjectModel.Tables;
using RenoTrack.Application.Common.Documents;
using SkiaSharp;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The company's letter paper, shared by the Angebot and the invoice (<b>D154</b>): logo, address window,
/// facts block, item table, totals, fold marks and footer.
/// </summary>
/// <remarks>
/// <b>Every measure here is one of the trade quote's the Product Owner chose as the model</b>, in points
/// from the page's top left corner: 9 pt text, a 12 pt title, 11 pt for the document number and 7 pt for
/// the facts and the footer. Change one only together with the model.
/// </remarks>
internal sealed class LetterLayout(CompanyLegalIdentityOptions company)
{
    public const double TextSize = 9;
    private const double SmallSize = 7;

    /// <summary>Beginning and width of the text and of the item table.</summary>
    public const double Left = 62.7;
    public const double TableWidth = 478.8;

    private const double AddressLeft = 59.5;
    private const double FactsLeft = 362.8;
    private const double FactsWidth = 183;

    private const double LogoRight = 544.3;
    private const double LogoTop = 34;
    private const double LogoWidth = 136.1;
    private const double LogoHeight = 68;

    private static readonly Color Grey = new(235, 235, 235);

    public string? ContactPerson => company.ContactPerson;

    public string? Iban => company.Iban;

    public string? Bic => company.Bic;

    public string AccountHolder => string.IsNullOrWhiteSpace(company.AccountHolder) ? company.LegalName! : company.AccountHolder;

    /// <summary>A page with everything that repeats on each sheet already on it.</summary>
    public Document NewDocument(string title, bool isDraft)
    {
        var pdf = new Document { Info = { Title = title } };
        var normal = pdf.Styles["Normal"]!;
        normal.Font.Name = EmbeddedFontResolver.FontFamily;
        normal.Font.Size = Unit.FromPoint(TextSize);

        var section = pdf.AddSection();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.LeftMargin = Unit.FromPoint(Left);
        section.PageSetup.RightMargin = Unit.FromPoint(595.3 - Left - TableWidth);
        section.PageSetup.TopMargin = Unit.FromPoint(141.7);
        section.PageSetup.BottomMargin = Unit.FromPoint(100);

        // First, so that everything else is printed over it.
        if (isDraft)
        {
            AddDraftWatermark(section);
        }

        AddFoldMarks(section);
        AddLogo(section);
        AddFooter(section);

        return pdf;
    }

    /// <summary>
    /// The sender line and the recipient on the left; the number, the dates, the customer number and the
    /// contact person on the right. Then the title.
    /// </summary>
    public void AddLetterHead(
        Section section,
        DocumentRecipient recipient,
        string numberLabel,
        string number,
        IReadOnlyList<(string Label, string Value)> dates,
        string? customerNumber,
        string title)
    {
        var sender = Frame(section.AddTextFrame(), AddressLeft, 136.0, 290, 12);
        Line(sender, $"{company.LegalName}  -  {company.StreetAddress}  -  {company.PostalCode} {company.Locality}", 6, 9);

        var address = Frame(section.AddTextFrame(), AddressLeft, 173.4, 270, 80);
        foreach (var line in AddressLines(recipient))
        {
            Line(address, line, TextSize, 10.8);
        }

        var facts = Frame(section.AddTextFrame(), FactsLeft, 151.3, FactsWidth, 90);
        Fact(facts, numberLabel, number, 11, 15.5);
        foreach (var (label, value) in dates)
        {
            Fact(facts, label, value, SmallSize, 10.6);
        }

        Line(facts, string.Empty, SmallSize, 8.6);
        if (!string.IsNullOrWhiteSpace(customerNumber))
        {
            Fact(facts, "Ihre Kundennummer", customerNumber, SmallSize, 10.6);
        }

        if (!string.IsNullOrWhiteSpace(ContactPerson))
        {
            Fact(facts, "Ihr Ansprechpartner", ContactPerson, SmallSize, 10.6);
        }

        // Down to where the letter begins: the address window above is placed, not flowed.
        var gap = section.AddParagraph();
        gap.Format.LineSpacingRule = LineSpacingRule.Exactly;
        gap.Format.LineSpacing = Unit.FromPoint(121.3);

        var heading = section.AddParagraph(Text(title));
        heading.Format.Font.Bold = true;
        heading.Format.Font.Size = Unit.FromPoint(12);
        heading.Format.SpaceAfter = Unit.FromPoint(21.4);
    }

    /// <summary>A paragraph of the letter, followed by the model's gap.</summary>
    public static Paragraph AddText(Section section, string text, bool gapAfter = true)
    {
        var paragraph = section.AddParagraph(Text(text));
        Spacing(paragraph, 10.8);
        paragraph.Format.SpaceAfter = Unit.FromPoint(gapAfter ? 9 : 0);
        return paragraph;
    }

    /// <summary>The closing lines, the greeting and the name of whoever signs.</summary>
    public void AddRegards(Section section)
    {
        var regards = AddText(section, "Mit freundlichen Grüßen", gapAfter: false);
        regards.Format.SpaceBefore = Unit.FromPoint(9);
        regards.Format.KeepWithNext = true;

        if (!string.IsNullOrWhiteSpace(ContactPerson))
        {
            AddText(section, ContactPerson);
        }
    }

    /// <summary>
    /// Pos. | Beschreibung | Menge | Einzelpreis | Gesamtpreis, the grey heading repeated on every page.
    /// </summary>
    public static Table AddItemTable(Section section, bool showVat)
    {
        // The text above the table ends a little further from it than a paragraph's own gap.
        section.LastParagraph!.Format.SpaceAfter = Unit.FromPoint(11.6);

        var table = section.AddTable();
        table.LeftPadding = Unit.FromPoint(2.8);
        table.RightPadding = Unit.FromPoint(2.8);
        table.Rows.LeftIndent = 0;

        double[] widths = showVat ? [28.4, 204.7, 53.9, 36, 76.4, 79.4] : [28.4, 240.7, 53.9, 76.4, 79.4];
        foreach (var width in widths)
        {
            table.AddColumn(Unit.FromPoint(width));
        }

        string[] titles = showVat
            ? ["Pos.", "Beschreibung", "Menge", "MwSt.", "Einzelpreis", "Gesamtpreis"]
            : ["Pos.", "Beschreibung", "Menge", "Einzelpreis", "Gesamtpreis"];
        var header = AddRow(table, [.. titles], shaded: true, bold: true);
        header.HeadingFormat = true;

        return table;
    }

    /// <summary>One line of a table: the first two cells to the left, the others to the right.</summary>
    public static Row AddRow(Table table, string?[] cells, bool shaded, bool bold)
    {
        var row = table.AddRow();
        row.TopPadding = Unit.FromPoint(2.3);
        row.BottomPadding = Unit.FromPoint(2.5);
        row.Format.Font.Bold = bold;
        if (shaded)
        {
            row.Shading.Color = Grey;
        }

        for (var index = 0; index < cells.Length; index++)
        {
            if (cells[index] is { } text)
            {
                var paragraph = AddLine(row.Cells[index], text);
                paragraph.Format.Alignment = index < 2 ? ParagraphAlignment.Left : ParagraphAlignment.Right;
            }
        }

        return row;
    }

    /// <summary>
    /// The totals under the item table: net, each VAT rate, gross. Kept on one page, shaded in turn.
    /// </summary>
    public static void AddTotals(Section section, IReadOnlyList<(string Label, string Amount)> lines)
    {
        var table = section.AddTable();
        table.LeftPadding = Unit.FromPoint(2.8);
        table.RightPadding = Unit.FromPoint(2.8);
        table.KeepTogether = true;
        table.Rows.LeftIndent = 0;
        table.AddColumn(Unit.FromPoint(28.4));
        table.AddColumn(Unit.FromPoint(371));
        table.AddColumn(Unit.FromPoint(79.4));

        for (var index = 0; index < lines.Count; index++)
        {
            var fromBottom = lines.Count - 1 - index;
            var row = AddRow(table, [null, lines[index].Label, lines[index].Amount], shaded: fromBottom % 2 == 0, bold: fromBottom == 0);
            if (index == 0)
            {
                row.Borders.Top.Width = 0.75;
                row.Borders.Top.Color = Grey;
            }
        }

        var gap = section.AddParagraph();
        Spacing(gap, 24);
    }

    /// <summary>A paragraph in a cell, without the characters the font cannot draw.</summary>
    public static Paragraph AddLine(Cell cell, string text)
    {
        var paragraph = cell.AddParagraph(Text(text));
        Spacing(paragraph, 12.2);
        return paragraph;
    }

    public static string Date(DateOnly date) => date.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture);

    public static string Text(string text) => EmbeddedFontResolver.Printable(text);

    public static void Spacing(Paragraph paragraph, double points)
    {
        paragraph.Format.LineSpacingRule = LineSpacingRule.Exactly;
        paragraph.Format.LineSpacing = Unit.FromPoint(points);
    }

    /// <summary>One stored field, printed as an address: a new line at each line break and each comma.</summary>
    private static IEnumerable<string> AddressLines(DocumentRecipient recipient) =>
        (recipient.Address ?? string.Empty)
            .Split(['\n', ','], StringSplitOptions.RemoveEmptyEntries)
            .Prepend(recipient.Name)
            .Select(Text)
            .Where(line => line.Length > 0);

    private static void Fact(TextFrame frame, string label, string value, double size, double spacing)
    {
        var paragraph = Line(frame, label, size, spacing);
        paragraph.Format.TabStops.ClearAll();
        paragraph.Format.TabStops.AddTabStop(Unit.FromPoint(FactsWidth), TabAlignment.Right);
        paragraph.AddTab();
        paragraph.AddText(Text(value));
    }

    private static Paragraph Line(TextFrame frame, string text, double size, double spacing)
    {
        var paragraph = frame.AddParagraph(text);
        paragraph.Format.Font.Size = Unit.FromPoint(size);
        Spacing(paragraph, spacing);
        return paragraph;
    }

    private static TextFrame Frame(TextFrame frame, double left, double top, double width, double height)
    {
        frame.RelativeHorizontal = RelativeHorizontal.Page;
        frame.RelativeVertical = RelativeVertical.Page;
        frame.Left = Unit.FromPoint(left);
        frame.Top = Unit.FromPoint(top);
        frame.Width = Unit.FromPoint(width);
        frame.Height = Unit.FromPoint(height);
        frame.WrapFormat.Style = WrapStyle.Through;
        return frame;
    }

    /// <summary>The logo, top right on every page. Skipped, never refused, when no file is there.</summary>
    private void AddLogo(Section section)
    {
        if (string.IsNullOrWhiteSpace(company.LogoPath) || !File.Exists(company.LogoPath))
        {
            return;
        }

        using var codec = SKCodec.Create(company.LogoPath);
        if (codec is null)
        {
            return;
        }

        var scale = Math.Min(LogoWidth / codec.Info.Width, LogoHeight / codec.Info.Height);
        var width = codec.Info.Width * scale;

        var logo = section.Headers.Primary.AddImage(company.LogoPath);
        logo.RelativeHorizontal = RelativeHorizontal.Page;
        logo.RelativeVertical = RelativeVertical.Page;
        logo.Left = Unit.FromPoint(LogoRight - width);
        logo.Top = Unit.FromPoint(LogoTop);
        logo.Width = Unit.FromPoint(width);
        logo.LockAspectRatio = true;
        logo.WrapFormat.Style = WrapStyle.Through;
    }

    /// <summary>The marks for folding the sheet into a window envelope, and the longer one for the hole punch.</summary>
    private static void AddFoldMarks(Section section)
    {
        foreach (var (top, width) in new[] { (302.1, 11.3), (425.4, 19.8), (599.8, 11.3) })
        {
            var mark = Frame(section.Headers.Primary.AddTextFrame(), 0, top, width, 1);
            mark.FillFormat.Color = new Color(64, 64, 64);
        }
    }

    /// <summary>
    /// The page number, then four columns: address, contact, tax and owner, bank. What is not configured
    /// is left out.
    /// </summary>
    private void AddFooter(Section section)
    {
        var footer = section.Footers.Primary;

        var page = Line(Frame(footer.AddTextFrame(), 452.8, 750.5, 100, 11), string.Empty, SmallSize, 10);
        page.Format.Alignment = ParagraphAlignment.Right;
        page.AddPageField();
        page.AddText("/");
        page.AddNumPagesField();

        AddFooterColumn(footer, 56.7, 98, company.LegalName, company.StreetAddress, $"{company.PostalCode} {company.Locality}", "Deutschland");
        AddFooterColumn(footer, 150, 136, Labelled("Tel.", company.Phone), Labelled("E-Mail", company.Email), company.Website);
        AddFooterColumn(footer, 288, 140, Labelled("USt.-ID", company.VatId), Labelled("Steuer-Nr.", company.TaxNumber), Labelled("Inhaber/-in", company.Owner));
        AddFooterColumn(footer, 430, 125, Labelled("Bank", company.BankName), Labelled("IBAN", company.Iban), Labelled("BIC", company.Bic));
    }

    private static void AddFooterColumn(HeaderFooter footer, double left, double width, params string?[] lines)
    {
        var column = Frame(footer.AddTextFrame(), left, 781.6, width, 50);
        foreach (var line in lines.Where(line => !string.IsNullOrWhiteSpace(line)))
        {
            Line(column, line!, SmallSize, 10);
        }
    }

    private static string? Labelled(string label, string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : $"{label} {value}";

    /// <summary>A large, light "ENTWURF" across the middle of every page, behind the text.</summary>
    private static void AddDraftWatermark(Section section)
    {
        var mark = Frame(section.Headers.Primary.AddTextFrame(), 42, 340, 510, 114).AddParagraph("ENTWURF");
        mark.Format.Alignment = ParagraphAlignment.Center;
        mark.Format.Font.Size = Unit.FromPoint(96);
        mark.Format.Font.Bold = true;
        mark.Format.Font.Color = new Color(228, 228, 228);
    }
}
