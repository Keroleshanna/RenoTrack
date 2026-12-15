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

    /// <summary>
    /// The Angebot layout, after a classic German trade quote: the same letterhead and footer as the
    /// invoice; a short letter; then each section as a grey "Pos. n Title" band, its lines as
    /// Pos. | Menge | Bezeichnung | Einheitspreis | Gesamt with the item's title bold and its
    /// specification beneath, and a grey "Zwischensumme" band; finally a "Zusammenfassung" listing
    /// every section's subtotal, the net total, each VAT rate and the Gesamtsumme. It prints the
    /// figures it is given and computes nothing (BR-11).
    /// </summary>
    private Document BuildAngebot(AngebotDocument document)
    {
        var pdf = NewDocument(document.IsDraft ? $"Angebot {document.AngebotNumber} (Entwurf)" : $"Angebot {document.AngebotNumber}");
        var section = pdf.LastSection;
        PrepareLetterPage(section);

        if (document.IsDraft)
        {
            AddDraftWatermark(section);
        }

        AddCompanyFooter(section);
        AddLogo(section);
        AddLetterHead(
            section,
            document.Customer,
            "Angebots-Nr.",
            document.AngebotNumber,
            [("Angebotsdatum", FormatDate(document.IssuedOn))],
            customerNumber: null);

        var title = section.AddParagraph(
            document.IsDraft ? $"Angebot Nr. {document.AngebotNumber} – ENTWURF" : $"Angebot Nr. {document.AngebotNumber}");
        title.Format.Font.Bold = true;
        title.Format.Font.Size = Unit.FromPoint(TitleFontSize - 2);
        title.Format.SpaceBefore = Unit.FromCentimeter(1.6);
        title.Format.SpaceAfter = Unit.FromCentimeter(0.6);

        // A revision says which earlier Angebot it replaces, so the customer knows which one counts.
        if (document.ReplacesAngebotNumber is { } replaced)
        {
            title.Format.SpaceAfter = Unit.FromCentimeter(0.2);
            section.AddParagraph($"Dieses Angebot ersetzt Angebot {replaced}.").Format.SpaceAfter = Unit.FromCentimeter(0.6);
        }

        section.AddParagraph("Sehr geehrte Damen und Herren,").Format.SpaceAfter = Unit.FromCentimeter(0.4);
        section.AddParagraph("vielen Dank für Ihre Anfrage und das damit verbundene Vertrauen!");
        section.AddParagraph("Gerne unterbreiten wir Ihnen folgendes Angebot:").Format.SpaceAfter = Unit.FromCentimeter(0.6);

        // A VAT column only when the rates differ: with one rate the summary already says it.
        var showVat = document.Sections.SelectMany(s => s.Lines).Select(l => l.VatRate).Distinct().Count() > 1;

        var table = section.AddTable();
        table.AddColumn(Unit.FromCentimeter(1.3));                       // Pos.
        table.AddColumn(Unit.FromCentimeter(2.2));                       // Menge
        table.AddColumn(Unit.FromCentimeter(showVat ? 6.5 : 8.0));       // Bezeichnung
        table.AddColumn(Unit.FromCentimeter(2.4));                       // Einheitspreis
        if (showVat)
        {
            table.AddColumn(Unit.FromCentimeter(1.5));                   // MwSt.
        }
        table.AddColumn(Unit.FromCentimeter(2.6));                       // Gesamt
        var last = showVat ? 5 : 4;

        var header = table.AddRow();
        header.HeadingFormat = true;   // repeated at the top of every page the table runs onto
        header.Format.Font.Bold = true;
        header.Shading.Color = MidGrey;
        RuleRow(header, above: true, below: true);
        PadRow(header, 0.12);
        header.Cells[0].AddParagraph("Pos.");
        header.Cells[1].AddParagraph("Menge");
        header.Cells[2].AddParagraph("Bezeichnung");
        AddRight(header.Cells[3], "Einheitspreis");
        if (showVat)
        {
            AddRight(header.Cells[4], "MwSt.");
        }
        AddRight(header.Cells[last], "Gesamt");

        for (var index = 0; index < document.Sections.Count; index++)
        {
            var documentSection = document.Sections[index];

            var band = table.AddRow();
            band.Shading.Color = LightGrey;
            band.Format.Font.Bold = true;
            band.KeepWith = 1;
            PadRow(band, 0.15);
            band.TopPadding = Unit.FromCentimeter(0.3);
            band.Cells[0].MergeRight = last;
            band.Cells[0].AddParagraph($"Pos. {index + 1}  {documentSection.Title}");

            foreach (var line in documentSection.Lines)
            {
                var row = table.AddRow();
                PadRow(row, 0.15);
                row.Cells[0].AddParagraph(line.Position);
                row.Cells[1].AddParagraph(line.Quantity);
                var description = row.Cells[2].AddParagraph(line.Description);
                description.Format.Font.Bold = true;

                if (!string.IsNullOrWhiteSpace(line.Specification))
                {
                    // The Admin's words, with their own line breaks, under the bold title.
                    foreach (var specLine in line.Specification.Split('\n'))
                    {
                        row.Cells[2].AddParagraph(specLine.TrimEnd('\r')).Format.Font.Size = Unit.FromPoint(9);
                    }
                }

                AddRight(row.Cells[3], line.UnitPrice);
                if (showVat)
                {
                    AddRight(row.Cells[4], line.VatRate);
                }
                AddRight(row.Cells[last], line.LineTotal);
            }

            var subtotal = table.AddRow();
            subtotal.Shading.Color = LightGrey;
            PadRow(subtotal, 0.12);
            subtotal.Cells[0].MergeRight = last - 1;
            AddRight(subtotal.Cells[0], "Zwischensumme");
            var amount = subtotal.Cells[last].AddParagraph(documentSection.Subtotal);
            amount.Format.Alignment = ParagraphAlignment.Right;
            amount.Format.Font.Bold = true;
        }

        AddAngebotSummary(section, document);

        var closing = section.AddParagraph(
            "Wir würden uns freuen, den Auftrag für Sie ausführen zu dürfen. Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.");
        closing.Format.SpaceBefore = Unit.FromCentimeter(1);

        var regards = section.AddParagraph("Mit freundlichen Grüßen");
        regards.Format.SpaceBefore = Unit.FromCentimeter(0.8);
        regards.Format.KeepWithNext = true;

        if (!string.IsNullOrWhiteSpace(companyIdentity.ContactPerson))
        {
            section.AddParagraph(companyIdentity.ContactPerson);
        }

        return pdf;
    }

    /// <summary>
    /// "Zusammenfassung": one row per section with its subtotal, then the net total, one line per VAT
    /// rate present (BR-6, §14 UStG) and the Gesamtsumme — all as given, nothing re-added.
    /// </summary>
    private static void AddAngebotSummary(Section section, AngebotDocument document)
    {
        var heading = section.AddParagraph("Zusammenfassung");
        heading.Format.Font.Bold = true;
        heading.Format.Font.Size = Unit.FromPoint(11);
        heading.Format.SpaceBefore = Unit.FromCentimeter(0.8);
        heading.Format.SpaceAfter = Unit.FromCentimeter(0.2);
        heading.Format.KeepWithNext = true;

        var summary = section.AddTable();
        summary.AddColumn(Unit.FromCentimeter(2.2));
        summary.AddColumn(Unit.FromCentimeter(11.7));
        summary.AddColumn(Unit.FromCentimeter(2.6));
        summary.KeepTogether = true;

        for (var index = 0; index < document.Sections.Count; index++)
        {
            var row = summary.AddRow();
            PadRow(row, 0.1);
            if (index % 2 == 0)
            {
                row.Shading.Color = LightGrey;
            }

            row.Cells[0].AddParagraph($"Pos. {index + 1}").Format.Font.Bold = true;
            row.Cells[1].AddParagraph(document.Sections[index].Title);
            AddRight(row.Cells[2], document.Sections[index].Subtotal);
        }

        var net = summary.AddRow();
        net.Shading.Color = MidGrey;
        RuleRow(net, above: true, below: false);
        net.Format.Font.Bold = true;
        PadRow(net, 0.12);
        net.Cells[0].MergeRight = 1;
        net.Cells[0].AddParagraph("Nettobetrag");
        AddRight(net.Cells[2], document.NetTotal);

        foreach (var vatLine in document.VatBreakdown)
        {
            var vat = summary.AddRow();
            PadRow(vat, 0.1);
            vat.Cells[0].MergeRight = 1;
            vat.Cells[0].AddParagraph(
                document.VatBreakdown.Count > 1
                    ? $"zzgl. {vatLine.VatRate} MwSt. auf {vatLine.NetAmount}"
                    : $"zzgl. {vatLine.VatRate} MwSt.");
            AddRight(vat.Cells[2], vatLine.VatAmount);
        }

        var gross = summary.AddRow();
        gross.Shading.Color = MidGrey;
        RuleRow(gross, above: true, below: true);
        gross.Format.Font.Bold = true;
        gross.Format.Font.Size = Unit.FromPoint(11);
        PadRow(gross, 0.15);
        gross.Cells[0].MergeRight = 1;
        gross.Cells[0].AddParagraph("Gesamtsumme");
        AddRight(gross.Cells[2], document.GrossTotal);
    }

    private static readonly Color MidGrey = new(204, 204, 204);

    private static void PadRow(Row row, double centimeters)
    {
        row.TopPadding = Unit.FromCentimeter(centimeters);
        row.BottomPadding = Unit.FromCentimeter(centimeters);
    }

    /// <summary>Margins that leave room for the logo at the top and the company footer at the bottom.</summary>
    private static void PrepareLetterPage(Section section)
    {
        section.PageSetup.TopMargin = Unit.FromCentimeter(1.5);
        // The footer sits 2.4 cm above the A4 edge: US Letter is 1.76 cm shorter, so printing an A4
        // PDF on Letter paper still keeps the whole footer on the sheet, inside the printer's margin.
        section.PageSetup.BottomMargin = Unit.FromCentimeter(5);
        section.PageSetup.FooterDistance = Unit.FromCentimeter(2.4);
    }

    /// <summary>
    /// The address window and the facts block beside it, shared by the invoice and the Angebot: the
    /// sender line and the recipient on the left; the document number, its dates, the customer number
    /// (when there is one) and the contact person (when configured) on the right.
    /// </summary>
    private void AddLetterHead(
        Section section,
        DocumentRecipient recipient,
        string numberLabel,
        string number,
        IReadOnlyList<(string Label, string Value)> dates,
        string? customerNumber)
    {
        var head = section.AddTable();
        head.AddColumn(Unit.FromCentimeter(8.8));
        head.AddColumn(Unit.FromCentimeter(7.7));
        var row = head.AddRow();

        var left = row.Cells[0];
        // The sender: the company's name, its address on the line beneath.
        left.AddParagraph(companyIdentity.LegalName!).Format.Font.Size = Unit.FromPoint(7);
        var sender = left.AddParagraph($"{companyIdentity.StreetAddress} · {companyIdentity.PostalCode} {companyIdentity.Locality}");
        sender.Format.Font.Size = Unit.FromPoint(7);
        sender.Format.SpaceAfter = Unit.FromCentimeter(0.5);

        // The name, then the whole address on one line beneath it, two sizes smaller.
        left.AddParagraph(recipient.Name).Format.Font.Size = Unit.FromPoint(11);
        if (!string.IsNullOrWhiteSpace(recipient.Address))
        {
            // The address is one stored field; its own line breaks become commas.
            var address = string.Join(", ", recipient.Address
                .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                .Select(line => line.Trim())
                .Where(line => line.Length > 0));
            left.AddParagraph(address).Format.Font.Size = Unit.FromPoint(9);
        }

        var facts = new Table();
        // Each value starts right after its label, so a short value never sits far from it.
        facts.AddColumn(Unit.FromCentimeter(3.4));
        facts.AddColumn(Unit.FromCentimeter(4.3));

        var numberRow = facts.AddRow();
        numberRow.Format.Font.Size = Unit.FromPoint(12);
        numberRow.Cells[0].AddParagraph(numberLabel);
        numberRow.Cells[1].AddParagraph(number).Format.Font.Bold = true;
        numberRow.BottomPadding = Unit.FromCentimeter(0.1);

        foreach (var (label, value) in dates)
        {
            AddFact(facts, label, value);
        }

        var gap = facts.AddRow();
        gap.Height = Unit.FromCentimeter(0.4);

        if (!string.IsNullOrWhiteSpace(customerNumber))
        {
            AddFact(facts, "Ihre Kundennummer", customerNumber);
        }

        if (!string.IsNullOrWhiteSpace(companyIdentity.ContactPerson))
        {
            AddFact(facts, "Ihr Ansprechpartner", companyIdentity.ContactPerson);
        }

        row.Cells[1].Elements.Add(facts);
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
        PrepareLetterPage(section);

        if (isDraft)
        {
            AddDraftWatermark(section);
        }

        AddCompanyFooter(section);
        AddLogo(section);

        // ---- Address window and the facts block beside it --------------------------------------
        // Printed only when the Admin gave one, and never assumed: a single date (or a period that
        // starts and ends on one day) is a service date; two different days are a period.
        var dates = new List<(string Label, string Value)> { ("Rechnungsdatum", FormatDate(document.IssuedOn)) };
        if (document.ServicePeriodStart is { } start)
        {
            dates.Add(document.ServicePeriodEnd is { } end && end != start
                ? ("Leistungszeitraum", $"{FormatDate(start)} – {FormatDate(end)}")
                : ("Leistungsdatum", FormatDate(start)));
        }

        AddLetterHead(section, document.Customer, "Rechnungs-Nr.", document.InvoiceNumber, dates, document.CustomerNumber);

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
        header.Shading.Color = MidGrey;
        RuleRow(header, above: true, below: true);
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

    // Light greys vanish on many office printers; these stay visible on paper.
    private static readonly Color LightGrey = new(226, 226, 226);
    private static readonly Color RuleColor = new(110, 110, 110);

    /// <summary>A printed line above and/or below a row, for when a printer drops the grey.</summary>
    private static void RuleRow(Row row, bool above, bool below)
    {
        if (above)
        {
            row.Borders.Top.Width = 0.75;
            row.Borders.Top.Color = RuleColor;
        }

        if (below)
        {
            row.Borders.Bottom.Width = 0.75;
            row.Borders.Bottom.Color = RuleColor;
        }
    }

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
            row.Cells[1].Shading.Color = MidGrey;
            row.Cells[2].Shading.Color = MidGrey;
            foreach (var cell in new[] { row.Cells[1], row.Cells[2] })
            {
                cell.Borders.Top.Width = 0.75;
                cell.Borders.Top.Color = RuleColor;
                cell.Borders.Bottom.Width = 0.75;
                cell.Borders.Bottom.Color = RuleColor;
            }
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
        // A full-width rule under the logo separates the letterhead from the letter.
        holder.Format.Borders.Bottom.Width = 0.75;
        holder.Format.Borders.Bottom.Color = RuleColor;
        holder.Format.Borders.DistanceFromBottom = Unit.FromCentimeter(0.25);
        var logo = holder.AddImage(path);
        logo.Width = Unit.FromCentimeter(6);
        logo.LockAspectRatio = true;
    }

    /// <summary>
    /// The footer on every page: page number, then four columns — address, contact, tax, bank.
    /// A column whose details are not configured simply has fewer lines.
    /// </summary>
    private void AddCompanyFooter(Section section)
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

    private static byte[] Render(Document document)
    {
        var renderer = new PdfDocumentRenderer { Document = document };
        renderer.RenderDocument();

        using var stream = new MemoryStream();
        renderer.PdfDocument.Save(stream, false);
        return stream.ToArray();
    }
}
