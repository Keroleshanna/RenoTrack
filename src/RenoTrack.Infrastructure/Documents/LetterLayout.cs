using System.Globalization;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Shapes;
using RenoTrack.Application.Common.Documents;
using SkiaSharp;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The company's letter paper, shared by the Angebot and the invoice (<b>D154</b>): logo, address window,
/// facts block, fold marks and footer. What stands in between is <see cref="LetterTable"/>.
/// </summary>
/// <remarks>
/// <b>Every measure here is one of the trade quote's the Product Owner chose as the model</b>, in points
/// from the page's top left corner: 9 pt text, a 12 pt title, 11 pt for the document number and 7 pt for
/// the facts and the footer. Change one only together with the model.
/// <para>
/// <b>A page after the first is not a letter head again (D159):</b> it names the document and carries the
/// logo small, so that the space belongs to the items.
/// </para>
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

    /// <summary>Where the text begins on every page. The first one starts lower, below the address window.</summary>
    private const double PageTop = 104;
    private const double ContinuationLogoHeight = 40;

    private static readonly Color Hairline = new(214, 219, 226);

    public string? ContactPerson => company.ContactPerson;

    public string? Iban => company.Iban;

    public string? Bic => company.Bic;

    public string AccountHolder => string.IsNullOrWhiteSpace(company.AccountHolder) ? company.LegalName! : company.AccountHolder;

    /// <summary>A page with everything that repeats on each sheet already on it.</summary>
    /// <param name="title">The title in the file's own properties.</param>
    /// <param name="reference">What the second and every further page is headed with.</param>
    /// <param name="isDraft">Whether "ENTWURF" stands across every page.</param>
    public Document NewDocument(string title, string reference, bool isDraft)
    {
        var pdf = new Document { Info = { Title = title } };
        var normal = pdf.Styles["Normal"]!;
        normal.Font.Name = EmbeddedFontResolver.FontFamily;
        normal.Font.Size = Unit.FromPoint(TextSize);

        var section = pdf.AddSection();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.LeftMargin = Unit.FromPoint(Left);
        section.PageSetup.RightMargin = Unit.FromPoint(595.3 - Left - TableWidth);
        section.PageSetup.TopMargin = Unit.FromPoint(PageTop);
        section.PageSetup.BottomMargin = Unit.FromPoint(100);
        section.PageSetup.DifferentFirstPageHeaderFooter = true;

        foreach (var header in new[] { section.Headers.FirstPage, section.Headers.Primary })
        {
            // First, so that everything else is printed over it.
            if (isDraft)
            {
                AddDraftWatermark(header);
            }

            AddFoldMarks(header);
        }

        AddLogo(section.Headers.FirstPage, LogoHeight);
        AddLogo(section.Headers.Primary, ContinuationLogoHeight);
        Line(Frame(section.Headers.Primary.AddTextFrame(), Left, 62, 300, 14), reference, TextSize, 12).Format.Font.Bold = true;

        AddFooter(section.Footers.FirstPage);
        AddFooter(section.Footers.Primary);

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
        var from = $"{company.LegalName}  -  {company.StreetAddress}  -  {company.PostalCode} {company.Locality}";
        Line(sender, from, TextFitting.SizeFor(from, 288, 6, 5), 9);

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
        gap.Format.LineSpacing = Unit.FromPoint(141.7 + 121.3 - PageTop);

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

    /// <summary>The greeting and who sends it: the contact person, or else the company.</summary>
    public void AddRegards(LetterTable table)
    {
        table.AddText("Mit freundlichen Grüßen", before: 9, after: 6);

        if (string.IsNullOrWhiteSpace(ContactPerson))
        {
            table.AddText(company.LegalName!, bold: true);
            return;
        }

        table.AddText(ContactPerson, bold: true);
        table.AddText(company.LegalName!);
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
    private void AddLogo(HeaderFooter header, double height)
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

        var scale = Math.Min(LogoWidth / codec.Info.Width, height / codec.Info.Height);
        var width = codec.Info.Width * scale;

        var logo = header.AddImage(company.LogoPath);
        logo.RelativeHorizontal = RelativeHorizontal.Page;
        logo.RelativeVertical = RelativeVertical.Page;
        logo.Left = Unit.FromPoint(LogoRight - width);
        logo.Top = Unit.FromPoint(LogoTop);
        logo.Width = Unit.FromPoint(width);
        logo.LockAspectRatio = true;
        logo.WrapFormat.Style = WrapStyle.Through;
    }

    /// <summary>The marks for folding the sheet into a window envelope, and the longer one for the hole punch.</summary>
    private static void AddFoldMarks(HeaderFooter header)
    {
        foreach (var (top, width) in new[] { (302.1, 11.3), (425.4, 19.8), (599.8, 11.3) })
        {
            var mark = Frame(header.AddTextFrame(), 0, top, width, 1);
            mark.FillFormat.Color = new Color(64, 64, 64);
        }
    }

    /// <summary>
    /// The page number, a line, then four columns: company, contact, tax, bank. What is not configured is
    /// left out, and a line longer than its column is set smaller, because the next column begins there.
    /// </summary>
    private void AddFooter(HeaderFooter footer)
    {
        var page = Line(Frame(footer.AddTextFrame(), Left + TableWidth - 100, 751, 100, 11), "Seite ", SmallSize, 10);
        page.Format.Alignment = ParagraphAlignment.Right;
        page.AddPageField();
        page.AddText(" von ");
        page.AddNumPagesField();

        Frame(footer.AddTextFrame(), Left, 768, TableWidth, 0.5).FillFormat.Color = Hairline;

        // The owner of a sole trader is often part of the legal name already.
        var owner = company.Owner is { } name && company.LegalName!.Contains(name, StringComparison.OrdinalIgnoreCase)
            ? null
            : company.Owner;
        AddFooterColumn(footer, 0, 126, company.LegalName, Labelled("Inh.", owner), company.StreetAddress, $"{company.PostalCode} {company.Locality}");
        AddFooterColumn(footer, 132, 118, Labelled("Tel.", company.Phone), company.Email, company.Website);
        AddFooterColumn(footer, 256, 92, Labelled("USt.-ID", company.VatId), Labelled("Steuer-Nr.", company.TaxNumber));
        AddFooterColumn(footer, 354, TableWidth - 354, company.BankName, Labelled("IBAN", company.Iban), Labelled("BIC", company.Bic));
    }

    private static void AddFooterColumn(HeaderFooter footer, double offset, double width, params string?[] lines)
    {
        var column = Frame(footer.AddTextFrame(), Left + offset, 775, width, 52);
        foreach (var line in lines.Where(line => !string.IsNullOrWhiteSpace(line)))
        {
            Line(column, line!, TextFitting.SizeFor(line!, width - 2, SmallSize, 6), 10);
        }
    }

    private static string? Labelled(string label, string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : $"{label} {value}";

    /// <summary>A large, light "ENTWURF" across the middle of every page, behind the text.</summary>
    private static void AddDraftWatermark(HeaderFooter header)
    {
        var mark = Frame(header.AddTextFrame(), 42, 340, 510, 114).AddParagraph("ENTWURF");
        mark.Format.Alignment = ParagraphAlignment.Center;
        mark.Format.Font.Size = Unit.FromPoint(96);
        mark.Format.Font.Bold = true;
        mark.Format.Font.Color = new Color(228, 228, 228);
    }
}
