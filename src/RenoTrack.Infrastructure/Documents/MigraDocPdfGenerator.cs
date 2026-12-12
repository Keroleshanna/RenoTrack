using System.Globalization;
using MigraDoc.DocumentObjectModel;
using MigraDoc.DocumentObjectModel.Tables;
using MigraDoc.Rendering;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// Renders the company's documents with MigraDoc/PDFsharp (Phase 14, <b>D110</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>A document model, not HTML.</b> <c>Architecture.md</c> §4 anticipated an HTML→PDF step; the
/// library actually chosen composes the document directly. The reasoning is recorded in D110 — in
/// short, every HTML→PDF route either ships a browser into the deployment or carries a licence with
/// a revenue trigger, and this product is sold to companies.
/// </para>
/// <para>
/// <b>It prints what it is given and computes nothing.</b> Every figure arrives formatted
/// (<see cref="AngebotDocument"/>), because BR-11's rounding is the Domain's and a renderer that
/// re-derives a total is a second opinion about what the company charges.
/// </para>
/// <para>
/// <b>The company's legal identity is read here</b>, from configuration, and an incomplete identity
/// is refused rather than printed around (D110).
/// </para>
/// <para>
/// <b>Every failure here is a server fault, and is typed so the API reports it as one (Phase 14
/// Slice 3a, D113).</b> An incomplete identity throws <see cref="DocumentConfigurationException"/>,
/// and anything thrown while composing or rendering is wrapped in
/// <see cref="DocumentRenderingException"/>. Neither derives from <see cref="InvalidOperationException"/>
/// or <see cref="ArgumentException"/>, so neither can reach the 409/400 arms D59 reserves for Domain
/// guards: both are unmapped 500s with no detail. Missing <em>business</em> data — a customer address,
/// an invoice description — is refused before this class is called, by <c>InvoiceDocumentFactory</c>,
/// as the 409 an Admin can act on.
/// </para>
/// </remarks>
public sealed class MigraDocPdfGenerator(CompanyLegalIdentityOptions companyIdentity) : IPdfGenerator
{
    private const double TitleFontSize = 16;

    public byte[] RenderAngebot(AngebotDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => BuildAngebot(document));
    }

    public byte[] RenderInvoice(InvoiceDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => BuildInvoice(document, isDraft: false));
    }

    public byte[] RenderInvoiceDraft(InvoiceDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);

        EnsureCompanyIdentityIsComplete();
        return RenderWrapped(() => BuildInvoice(document, isDraft: true));
    }

    /// <summary>
    /// Refuses before anything is composed when the issuer's identity is incomplete. Names every
    /// missing key and never a value (D110, D113).
    /// </summary>
    private void EnsureCompanyIdentityIsComplete()
    {
        if (!companyIdentity.IsComplete)
        {
            throw new DocumentConfigurationException(
                "A document cannot be generated without the company's own legal identity. Missing configuration: "
                + string.Join("', '", companyIdentity.MissingKeys().Select(key => $"'{key}'"))
                + ". These are the issuing company's own facts and are never invented; supply them per deployment "
                + "(see DEPLOYMENT_CONFIGURATION.md).");
        }
    }

    /// <summary>
    /// Composes and renders, converting any fault into <see cref="DocumentRenderingException"/> so a
    /// BCL exception type thrown deep inside the library can never be mistaken for a Domain refusal
    /// (D113). Font installation is inside the boundary too: an unresolvable font is a rendering
    /// fault like any other.
    /// </summary>
    private static byte[] RenderWrapped(Func<Document> compose)
    {
        try
        {
            EmbeddedFontResolver.EnsureInstalled();

            return Render(compose());
        }
        catch (Exception exception)
        {
            throw new DocumentRenderingException(exception);
        }
    }

    private Document BuildAngebot(AngebotDocument document)
    {
        var pdf = NewDocument($"Angebot {document.AngebotNumber}");
        var section = pdf.LastSection;

        if (document.IsDraft)
        {
            AddDraftWatermark(section);
        }

        AddCompanyHeader(section);
        AddRecipient(section, document.Customer);

        var title = section.AddParagraph(
            document.IsDraft ? $"Angebot {document.AngebotNumber} – ENTWURF" : $"Angebot {document.AngebotNumber}");
        title.Format.Font.Bold = true;
        title.Format.Font.Size = Unit.FromPoint(TitleFontSize);
        title.Format.SpaceBefore = Unit.FromCentimeter(1);

        var date = section.AddParagraph(
            $"Datum: {document.IssuedOn.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture)}");
        date.Format.SpaceAfter = Unit.FromCentimeter(0.6);

        // A revision says which earlier Angebot it replaces, so the customer knows which one counts.
        if (document.ReplacesAngebotNumber is { } replaced)
        {
            date.Format.SpaceAfter = Unit.FromCentimeter(0);
            var replaces = section.AddParagraph($"Dieses Angebot ersetzt Angebot {replaced}.");
            replaces.Format.SpaceAfter = Unit.FromCentimeter(0.6);
        }

        foreach (var documentSection in document.Sections)
        {
            AddSection(section, documentSection);
        }

        AddTotals(section, document);

        return pdf;
    }

    /// <summary>
    /// The Invoice layout: a classic German business letter (DIN 5008 proportions). The logo top
    /// right; the sender line and the recipient in the address window; the number, dates, customer
    /// number and contact person in a block beside it; a short letter; one table row for what is
    /// billed; the totals with each VAT rate; the payment request with the due date; and a footer on
    /// every page with the company's address, contact, tax and bank details. It prints only what the
    /// company configured and computes nothing (BR-5, D110, D111).
    /// </summary>
    private Document BuildInvoice(InvoiceDocument document, bool isDraft)
    {
        var pdf = NewDocument(isDraft ? $"Rechnung {document.InvoiceNumber} (Entwurf)" : $"Rechnung {document.InvoiceNumber}");
        var section = pdf.LastSection;
        section.PageSetup.TopMargin = Unit.FromCentimeter(1.5);
        section.PageSetup.BottomMargin = Unit.FromCentimeter(3.6);
        section.PageSetup.FooterDistance = Unit.FromCentimeter(1);

        if (isDraft)
        {
            AddDraftWatermark(section);
        }

        AddInvoiceFooter(section);
        AddLogo(section);

        // ---- Address window and the facts block beside it --------------------------------------
        var head = section.AddTable();
        head.AddColumn(Unit.FromCentimeter(8.8));
        head.AddColumn(Unit.FromCentimeter(7.7));
        var row = head.AddRow();

        var left = row.Cells[0];
        var sender = left.AddParagraph(
            $"{companyIdentity.LegalName} · {companyIdentity.StreetAddress} · {companyIdentity.PostalCode} {companyIdentity.Locality}");
        sender.Format.Font.Size = Unit.FromPoint(7);
        sender.Format.SpaceAfter = Unit.FromCentimeter(0.5);

        var recipientLines = new List<string> { document.Customer.Name };
        if (!string.IsNullOrWhiteSpace(document.Customer.Address))
        {
            // The address is one stored field; its own line breaks are the company's.
            recipientLines.AddRange(document.Customer.Address
                .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(line => line.Trim()));
        }

        foreach (var line in recipientLines)
        {
            left.AddParagraph(line).Format.Font.Size = Unit.FromPoint(11);
        }

        var facts = new Table();
        // Each value starts right after its label, so a short value never sits far from it.
        facts.AddColumn(Unit.FromCentimeter(3.4));
        facts.AddColumn(Unit.FromCentimeter(4.3));

        var number = facts.AddRow();
        number.Format.Font.Size = Unit.FromPoint(12);
        number.Cells[0].AddParagraph("Rechnungs-Nr.");
        number.Cells[1].AddParagraph(document.InvoiceNumber).Format.Font.Bold = true;
        number.BottomPadding = Unit.FromCentimeter(0.1);

        AddFact(facts, "Rechnungsdatum", FormatDate(document.IssuedOn));

        // Printed only when the Admin gave one, and never assumed: a single date (or a period that
        // starts and ends on one day) is a service date; two different days are a period.
        if (document.ServicePeriodStart is { } start)
        {
            if (document.ServicePeriodEnd is { } end && end != start)
            {
                AddFact(facts, "Leistungszeitraum", $"{FormatDate(start)} – {FormatDate(end)}");
            }
            else
            {
                AddFact(facts, "Leistungsdatum", FormatDate(start));
            }
        }

        var gap = facts.AddRow();
        gap.Height = Unit.FromCentimeter(0.4);

        if (!string.IsNullOrWhiteSpace(document.CustomerNumber))
        {
            AddFact(facts, "Ihre Kundennummer", document.CustomerNumber);
        }

        if (!string.IsNullOrWhiteSpace(companyIdentity.ContactPerson))
        {
            AddFact(facts, "Ihr Ansprechpartner", companyIdentity.ContactPerson);
        }

        row.Cells[1].Elements.Add(facts);

        // ---- The letter ----------------------------------------------------------------------
        // A draft says so in its title as well as in the watermark: a printout in black and white,
        // or a reader that drops the background, still cannot pass it off as the issued invoice.
        var title = section.AddParagraph(
            isDraft
                ? $"Rechnung Nr. {document.InvoiceNumber} – ENTWURF, keine gültige Rechnung"
                : $"Rechnung Nr. {document.InvoiceNumber}");
        title.Format.Font.Bold = true;
        title.Format.Font.Size = Unit.FromPoint(TitleFontSize - 2);
        title.Format.SpaceBefore = Unit.FromCentimeter(1.6);
        title.Format.SpaceAfter = Unit.FromCentimeter(0.6);

        section.AddParagraph("Sehr geehrte Damen und Herren,").Format.SpaceAfter = Unit.FromCentimeter(0.4);
        section.AddParagraph("vielen Dank für Ihren Auftrag und das damit verbundene Vertrauen!");
        section.AddParagraph("Hiermit stelle ich Ihnen die folgenden Leistungen in Rechnung:")
            .Format.SpaceAfter = Unit.FromCentimeter(0.6);

        // ---- What is billed ------------------------------------------------------------------
        var items = section.AddTable();
        items.AddColumn(Unit.FromCentimeter(1.2));  // Pos.
        items.AddColumn(Unit.FromCentimeter(8.1));  // Beschreibung
        items.AddColumn(Unit.FromCentimeter(2.2));  // Menge
        items.AddColumn(Unit.FromCentimeter(2.5));  // Einzelpreis
        items.AddColumn(Unit.FromCentimeter(2.5));  // Gesamtpreis

        var header = items.AddRow();
        header.Format.Font.Bold = true;
        header.Shading.Color = LightGrey;
        header.TopPadding = Unit.FromCentimeter(0.12);
        header.BottomPadding = Unit.FromCentimeter(0.12);
        header.Cells[0].AddParagraph("Pos.");
        header.Cells[1].AddParagraph("Beschreibung");
        AddRight(header.Cells[2], "Menge");
        AddRight(header.Cells[3], "Einzelpreis");
        AddRight(header.Cells[4], "Gesamtpreis");

        // One position: an invoice bills one described amount (SRS Q20), net of VAT.
        var position = items.AddRow();
        position.TopPadding = Unit.FromCentimeter(0.15);
        position.BottomPadding = Unit.FromCentimeter(0.15);
        position.Cells[0].AddParagraph("1.");

        // The Admin's words, verbatim, with their own line breaks; the first line is the heading.
        var descriptionLines = document.Description.Split('\n').Select(line => line.TrimEnd('\r')).ToList();
        for (var index = 0; index < descriptionLines.Count; index++)
        {
            var paragraph = position.Cells[1].AddParagraph(descriptionLines[index]);
            paragraph.Format.Font.Bold = index == 0;
        }

        AddRight(position.Cells[2], "1,00 psch.");
        AddRight(position.Cells[3], document.NetTotal);
        AddRight(position.Cells[4], document.NetTotal);

        // ---- Totals --------------------------------------------------------------------------
        var totals = section.AddTable();
        totals.AddColumn(Unit.FromCentimeter(1.2));
        totals.AddColumn(Unit.FromCentimeter(12.8));
        totals.AddColumn(Unit.FromCentimeter(2.5));
        totals.Format.SpaceBefore = Unit.FromCentimeter(0.2);

        AddTotal(totals, "Gesamtbetrag netto", document.NetTotal, bold: false);

        // One line per rate billed — BR-6 allows several in one invoice, and BR-5 requires each rate
        // with its own amount. The figures are the Invoice aggregate's stored lines.
        var severalRates = document.VatBreakdown.Count > 1;
        foreach (var vatLine in document.VatBreakdown)
        {
            AddTotal(
                totals,
                severalRates ? $"Umsatzsteuer {vatLine.VatRate} auf {vatLine.NetAmount}" : $"Umsatzsteuer {vatLine.VatRate}",
                vatLine.VatAmount,
                bold: false);
        }

        // With several rates the reader also sees the VAT total, as the stored figure, not a sum.
        if (severalRates)
        {
            AddTotal(totals, "Umsatzsteuer gesamt", document.VatTotal, bold: false);
        }

        AddTotal(totals, "Gesamtbetrag brutto", document.GrossTotal, bold: true);

        // ---- Payment and closing -------------------------------------------------------------
        var payment = section.AddParagraph(
            string.IsNullOrWhiteSpace(companyIdentity.Iban)
                ? "Bitte überweisen Sie den Rechnungsbetrag unter Angabe der Rechnungsnummer."
                : "Bitte überweisen Sie den Rechnungsbetrag unter Angabe der Rechnungsnummer auf das unten angegebene Konto.");
        payment.Format.SpaceBefore = Unit.FromCentimeter(1);
        section.AddParagraph($"Der Rechnungsbetrag ist bis zum {FormatDate(document.DueOn)} fällig.");

        var regards = section.AddParagraph("Mit freundlichen Grüßen");
        regards.Format.SpaceBefore = Unit.FromCentimeter(0.8);

        if (!string.IsNullOrWhiteSpace(companyIdentity.ContactPerson))
        {
            section.AddParagraph(companyIdentity.ContactPerson);
        }

        return pdf;
    }

    private static readonly Color LightGrey = new(240, 240, 240);

    private static void AddRight(Cell cell, string text) =>
        cell.AddParagraph(text).Format.Alignment = ParagraphAlignment.Right;

    private static void AddFact(Table facts, string label, string value)
    {
        var row = facts.AddRow();
        row.Format.Font.Size = Unit.FromPoint(9);
        row.Cells[0].AddParagraph(label);
        row.Cells[1].AddParagraph(value);
    }

    private static void AddTotal(Table totals, string label, string amount, bool bold)
    {
        var row = totals.AddRow();
        row.Format.Font.Bold = bold;
        row.TopPadding = Unit.FromCentimeter(0.08);
        row.BottomPadding = Unit.FromCentimeter(0.08);
        row.Cells[1].AddParagraph(label);
        AddRight(row.Cells[2], amount);

        if (bold)
        {
            row.Cells[1].Shading.Color = LightGrey;
            row.Cells[2].Shading.Color = LightGrey;
        }
    }

    /// <summary>The configured logo, top right. Skipped, never refused, when no file is there.</summary>
    private void AddLogo(Section section)
    {
        var path = companyIdentity.LogoPath;
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path))
        {
            return;
        }

        var holder = section.AddParagraph();
        holder.Format.Alignment = ParagraphAlignment.Right;
        holder.Format.SpaceAfter = Unit.FromCentimeter(0.6);
        var logo = holder.AddImage(path);
        logo.Width = Unit.FromCentimeter(6);
        logo.LockAspectRatio = true;
    }

    /// <summary>
    /// The footer on every page: page number, then four columns — address, contact, tax, bank.
    /// A column whose details are not configured simply has fewer lines.
    /// </summary>
    private void AddInvoiceFooter(Section section)
    {
        var footer = section.Footers.Primary;

        var page = footer.AddParagraph();
        page.Format.Alignment = ParagraphAlignment.Right;
        page.Format.Font.Size = Unit.FromPoint(7);
        page.Format.SpaceAfter = Unit.FromCentimeter(0.2);
        page.AddPageField();
        page.AddText("/");
        page.AddNumPagesField();

        var table = footer.AddTable();
        table.Format.Font.Size = Unit.FromPoint(6.5);
        table.Format.Font.Color = new Color(90, 90, 90);
        table.Borders.Top.Width = 0.5;
        table.Borders.Top.Color = new Color(200, 200, 200);
        table.TopPadding = Unit.FromCentimeter(0.15);
        foreach (var width in new[] { 3.9, 4.7, 3.2, 4.7 })
        {
            table.AddColumn(Unit.FromCentimeter(width));
        }

        var row = table.AddRow();
        row.Borders.Top.Width = 0.5;
        row.Borders.Top.Color = new Color(200, 200, 200);

        AddLines(row.Cells[0], companyIdentity.LegalName, companyIdentity.StreetAddress,
            $"{companyIdentity.PostalCode} {companyIdentity.Locality}", "Deutschland");
        AddLines(row.Cells[1],
            Labelled("Tel.", companyIdentity.Phone),
            Labelled("E-Mail", companyIdentity.Email),
            companyIdentity.Website);
        AddLines(row.Cells[2],
            Labelled("Steuer-Nr.", companyIdentity.TaxNumber),
            Labelled("USt-IdNr.", companyIdentity.VatId));
        AddLines(row.Cells[3],
            Labelled("Bank", companyIdentity.BankName),
            Labelled("IBAN", companyIdentity.Iban),
            Labelled("BIC", companyIdentity.Bic));
    }

    private static string? Labelled(string label, string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : $"{label} {value}";

    private static void AddLines(Cell cell, params string?[] lines)
    {
        foreach (var line in lines.Where(line => !string.IsNullOrWhiteSpace(line)))
        {
            cell.AddParagraph(line!);
        }
    }

    /// <summary>
    /// A large, light "ENTWURF" across the middle of every page. Placed in the primary header, which
    /// MigraDoc repeats on each page, as a frame positioned against the page rather than the text,
    /// so it sits behind the content wherever the content flows.
    /// </summary>
    private static void AddDraftWatermark(Section section)
    {
        var frame = section.Headers.Primary.AddTextFrame();
        frame.RelativeHorizontal = MigraDoc.DocumentObjectModel.Shapes.RelativeHorizontal.Page;
        frame.RelativeVertical = MigraDoc.DocumentObjectModel.Shapes.RelativeVertical.Page;
        frame.Left = MigraDoc.DocumentObjectModel.Shapes.ShapePosition.Center;
        frame.Top = Unit.FromCentimeter(12);
        frame.Width = Unit.FromCentimeter(18);
        frame.Height = Unit.FromCentimeter(4);
        frame.WrapFormat.Style = MigraDoc.DocumentObjectModel.Shapes.WrapStyle.Through;

        var mark = frame.AddParagraph("ENTWURF");
        mark.Format.Alignment = ParagraphAlignment.Center;
        mark.Format.Font.Size = Unit.FromPoint(96);
        mark.Format.Font.Bold = true;
        // Light grey, solid: headers are drawn before the body, so the text prints over it and stays legible.
        mark.Format.Font.Color = new Color(228, 228, 228);
    }

    private static string FormatDate(DateOnly date) => date.ToString("dd.MM.yyyy", CultureInfo.InvariantCulture);

    /// <summary>
    /// The company block every document carries. Only reached once
    /// <see cref="EnsureCompanyIdentityIsComplete"/> has passed, so every required value is present.
    /// </summary>
    private void AddCompanyHeader(Section section)
    {
        var name = section.AddParagraph(companyIdentity.LegalName!);
        name.Format.Font.Bold = true;

        section.AddParagraph(companyIdentity.StreetAddress!);
        section.AddParagraph($"{companyIdentity.PostalCode} {companyIdentity.Locality}");

        if (!string.IsNullOrWhiteSpace(companyIdentity.TaxNumber))
        {
            section.AddParagraph($"Steuernummer: {companyIdentity.TaxNumber}");
        }

        if (!string.IsNullOrWhiteSpace(companyIdentity.VatId))
        {
            section.AddParagraph($"USt-IdNr.: {companyIdentity.VatId}");
        }
    }

    private static void AddRecipient(Section section, DocumentRecipient recipient)
    {
        var block = section.AddParagraph(recipient.Name);
        block.Format.SpaceBefore = Unit.FromCentimeter(1);
        block.Format.Font.Bold = true;

        if (!string.IsNullOrWhiteSpace(recipient.Address))
        {
            // The address is one stored field; its own line breaks are the company's.
            foreach (var line in recipient.Address.Split('\n', StringSplitOptions.RemoveEmptyEntries))
            {
                section.AddParagraph(line.Trim());
            }
        }
    }

    private static void AddSection(Section section, DocumentSection documentSection)
    {
        var heading = section.AddParagraph(documentSection.Title);
        heading.Format.Font.Bold = true;
        heading.Format.SpaceBefore = Unit.FromCentimeter(0.5);
        heading.Format.SpaceAfter = Unit.FromCentimeter(0.2);

        var table = NewTable(section);

        var header = table.AddRow();
        header.Format.Font.Bold = true;
        Fill(header, "Pos.", "Leistung", "Menge", "Einzelpreis", "MwSt.", "Gesamt");

        foreach (var line in documentSection.Lines)
        {
            var row = table.AddRow();
            Fill(row, line.Position, line.Description, line.Quantity, line.UnitPrice, line.VatRate, line.LineTotal);

            if (!string.IsNullOrWhiteSpace(line.Specification))
            {
                // A second row under the description, so a long specification never squeezes the
                // figures' columns.
                var detail = table.AddRow();
                detail.Cells[1].AddParagraph(line.Specification).Format.Font.Size = Unit.FromPoint(8);
                detail.Cells[1].MergeRight = 4;
            }
        }

        var subtotal = table.AddRow();
        subtotal.Format.Font.Bold = true;
        subtotal.Cells[0].AddParagraph("Zwischensumme");
        subtotal.Cells[0].MergeRight = 4;
        subtotal.Cells[5].AddParagraph(documentSection.Subtotal);
        subtotal.Cells[5].Format.Alignment = ParagraphAlignment.Right;
    }

    private static void AddTotals(Section section, AngebotDocument document)
    {
        var net = section.AddParagraph($"Nettosumme: {document.NetTotal}");
        net.Format.SpaceBefore = Unit.FromCentimeter(0.6);

        // One line per rate present — BR-6 allows several rates in one document, and §14 UStG wants
        // each of them shown with its own amount.
        foreach (var vatLine in document.VatBreakdown)
        {
            section.AddParagraph($"MwSt. {vatLine.VatRate} auf {vatLine.NetAmount}: {vatLine.VatAmount}");
        }

        var gross = section.AddParagraph($"Gesamtsumme: {document.GrossTotal}");
        gross.Format.Font.Bold = true;
    }

    private static Document NewDocument(string title)
    {
        var pdf = new Document { Info = { Title = title } };
        pdf.Styles["Normal"]!.Font.Name = EmbeddedFontResolver.FontFamily;
        pdf.Styles["Normal"]!.Font.Size = Unit.FromPoint(10);

        var section = pdf.AddSection();
        section.PageSetup.PageFormat = PageFormat.A4;
        section.PageSetup.TopMargin = Unit.FromCentimeter(2);
        section.PageSetup.BottomMargin = Unit.FromCentimeter(2);
        section.PageSetup.LeftMargin = Unit.FromCentimeter(2.5);
        section.PageSetup.RightMargin = Unit.FromCentimeter(2);

        return pdf;
    }

    private static Table NewTable(Section section)
    {
        var table = section.AddTable();
        table.Borders.Width = 0.25;

        table.AddColumn(Unit.FromCentimeter(1.2));  // Pos.
        table.AddColumn(Unit.FromCentimeter(6.5));  // Leistung
        table.AddColumn(Unit.FromCentimeter(2.2));  // Menge
        table.AddColumn(Unit.FromCentimeter(2.4));  // Einzelpreis
        table.AddColumn(Unit.FromCentimeter(1.6));  // MwSt.
        table.AddColumn(Unit.FromCentimeter(2.6));  // Gesamt

        return table;
    }

    private static void Fill(Row row, params string[] values)
    {
        for (var index = 0; index < values.Length; index++)
        {
            var paragraph = row.Cells[index].AddParagraph(values[index]);

            // Figures right-aligned, text left: a column of prices is read by its last digit.
            if (index >= 2)
            {
                paragraph.Format.Alignment = ParagraphAlignment.Right;
            }
        }
    }

    private static byte[] Render(Document document)
    {
        var renderer = new PdfDocumentRenderer { Document = document };
        renderer.RenderDocument();

        using var stream = new MemoryStream();
        renderer.PdfDocument.Save(stream, false);
        return stream.ToArray();
    }
}
