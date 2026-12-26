using RenoTrack.Application.Common.Documents;
using RenoTrack.Infrastructure.Documents;
using UglyToad.PdfPig;

namespace RenoTrack.Documents.Tests;

/// <summary>
/// The rendered Angebot PDF (Phase 14, <b>D110</b>), asserted on the text a reader actually gets.
/// </summary>
/// <remarks>
/// <para>
/// <b>Why the text and not the bytes:</b> a PDF embeds its creation time, so two renders of the same
/// document differ byte for byte — measured, not assumed. Comparing bytes would pin the clock
/// instead of the content. The document is therefore opened and read back with PdfPig, the same way
/// a customer's reader would, which is also what proves the embedded font resolved: unresolved text
/// does not come back as text at all.
/// </para>
/// <para>
/// <b>Why this project exists at all:</b> <c>RenoTrack.Infrastructure.Tests</c> needs SQL Server
/// LocalDB and therefore runs only in CI's Windows job (D40, D56). PDF rendering has no database and
/// its whole risk is cross-platform — PDFsharp resolves no font on its own, on any OS — so these
/// tests belong where Linux runs them. Same reasoning as <c>RenoTrack.MediaPrep.Tests</c> (D106).
/// </para>
/// </remarks>
public sealed class AngebotPdfTests
{
    private static CompanyLegalIdentityOptions CompleteIdentity() => new()
    {
        // Fictional, as every fixture in this repository is: a real tax number is company data and
        // is never committed (D100).
        LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)",
        StreetAddress = "Teststraße 1",
        PostalCode = "00000",
        Locality = "Testort",
        TaxNumber = "00/000/00000",
    };

    private static AngebotDocument SampleDocument() => new(
        AngebotNumber: "ANG-2026-00042",
        IssuedOn: new DateOnly(2026, 10, 1),
        Customer: new DocumentRecipient("Testkundin Beispiel", "Musterweg 7\n00001 Testort"),
        Sections:
        [
            new DocumentSection(
                "Badezimmer",
                [
                    new DocumentLine("1.1", "Fliesenarbeiten Wände", "Feinsteinzeug, 30x60", "10,50 m²", "45,00 EUR", "19%", "472,50 EUR"),
                    new DocumentLine("1.2", "Bodenaufbau", null, "10,50 m²", "20,00 EUR", "19%", "210,00 EUR"),
                ],
                "682,50 EUR"),
        ],
        VatBreakdown: [new DocumentVatLine("19%", "682,50 EUR", "129,68 EUR")],
        NetTotal: "682,50 EUR",
        GrossTotal: "812,18 EUR");

    private static string TextOf(byte[] pdf)
    {
        using var stream = new MemoryStream(pdf);
        using var document = PdfDocument.Open(stream);

        // Word by word: a page's raw text concatenates without spaces, which would make every
        // assertion below depend on glyph positioning rather than on content.
        return string.Join(" ", document.GetPages().SelectMany(page => page.GetWords()).Select(word => word.Text));
    }

    private static byte[] Render(CompanyLegalIdentityOptions? identity = null) =>
        new MigraDocPdfGenerator(identity ?? CompleteIdentity()).RenderAngebot(SampleDocument());

    [Fact]
    public void The_rendered_bytes_are_a_pdf_file()
    {
        var pdf = Render();

        Assert.True(pdf.Length > 0);
        Assert.Equal("%PDF-"u8.ToArray(), pdf.Take(5).ToArray());
    }

    [Fact]
    public void The_document_carries_the_companys_own_legal_identity()
    {
        var text = TextOf(Render());

        Assert.Contains("Musterbetrieb", text, StringComparison.Ordinal);
        Assert.Contains("Teststraße", text, StringComparison.Ordinal);
        Assert.Contains("00000", text, StringComparison.Ordinal);
        Assert.Contains("Testort", text, StringComparison.Ordinal);
        Assert.Contains("00/000/00000", text, StringComparison.Ordinal);
    }

    [Fact]
    public void The_document_carries_its_number_date_and_recipient()
    {
        var text = TextOf(Render());

        Assert.Contains("ANG-2026-00042", text, StringComparison.Ordinal);
        Assert.Contains("01.10.2026", text, StringComparison.Ordinal);
        Assert.Contains("Testkundin", text, StringComparison.Ordinal);
        Assert.Contains("Musterweg", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Every_line_of_every_section_is_printed_with_its_figures()
    {
        var text = TextOf(Render());

        Assert.Contains("Badezimmer", text, StringComparison.Ordinal);
        Assert.Contains("Fliesenarbeiten", text, StringComparison.Ordinal);
        Assert.Contains("Feinsteinzeug,", text, StringComparison.Ordinal);
        Assert.Contains("10,50", text, StringComparison.Ordinal);
        Assert.Contains("472,50", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// BR-6: rates are per line and summarised per rate, and §14 UStG wants each rate's own amount
    /// shown. The figures are the Domain's, printed verbatim — the renderer computes nothing.
    /// </summary>
    [Fact]
    public void The_vat_breakdown_and_totals_are_printed_as_given()
    {
        var text = TextOf(Render());

        Assert.Contains("19", text, StringComparison.Ordinal);
        Assert.Contains("129,68", text, StringComparison.Ordinal);
        Assert.Contains("682,50", text, StringComparison.Ordinal);
        Assert.Contains("812,18", text, StringComparison.Ordinal);
        Assert.Contains("Gesamtbetrag brutto", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// German text is the whole point of embedding a font: umlauts and ß must survive into the
    /// file rather than being dropped or replaced by a fallback glyph.
    /// </summary>
    [Fact]
    public void German_characters_survive_into_the_document()
    {
        var text = TextOf(Render());

        Assert.Contains("Wände", text, StringComparison.Ordinal);
        Assert.Contains("Teststraße", text, StringComparison.Ordinal);
        Assert.Contains("m²", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// A document missing what identifies its issuer is refused, naming every missing key. Printing
    /// around the gap would publish a legally deficient invoice; inventing a value would fabricate a
    /// tax identity (D100, D110).
    /// </summary>
    [Fact]
    public void An_incomplete_company_identity_refuses_to_render_and_names_every_missing_key()
    {
        // A configuration defect, typed so the API reports it as a 500, never a 409 (D113).
        var error = Assert.Throws<DocumentConfigurationException>(() =>
            Render(new CompanyLegalIdentityOptions { LegalName = "Nur ein Name (Testdaten)" }));

        Assert.Contains("CompanyLegalIdentity:StreetAddress", error.Message, StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:PostalCode", error.Message, StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:Locality", error.Message, StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:TaxNumber", error.Message, StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:VatId", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("LegalName", error.Message, StringComparison.Ordinal);
    }

    /// <summary>§14 UStG accepts a tax number or a VAT identification number; either alone suffices.</summary>
    [Fact]
    public void A_vat_identification_number_alone_satisfies_the_identity()
    {
        var identity = new CompanyLegalIdentityOptions
        {
            LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)",
            StreetAddress = "Teststraße 1",
            PostalCode = "00000",
            Locality = "Testort",
            VatId = "DE000000000",
        };

        var text = TextOf(new MigraDocPdfGenerator(identity).RenderAngebot(SampleDocument()));

        Assert.Contains("DE000000000", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Steuernummer", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// An optional detail line is printed when present and leaves no empty row when absent — the
    /// second line of the sample has none.
    /// </summary>
    [Fact]
    public void A_line_without_a_specification_prints_no_empty_detail_row()
    {
        var text = TextOf(Render());

        Assert.Contains("Bodenaufbau", text, StringComparison.Ordinal);
        Assert.Single(text.Split("Feinsteinzeug", StringSplitOptions.None).Skip(1));
    }

    [Fact]
    public void A_draft_angebot_is_marked_ENTWURF()
    {
        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity())
            .RenderAngebot(SampleDocument() with { IsDraft = true }));

        Assert.Contains("ENTWURF", text, StringComparison.Ordinal);
        Assert.Contains("ANG-2026-00042", text, StringComparison.Ordinal);
    }

    [Fact]
    public void A_revision_names_the_angebot_it_replaces()
    {
        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity())
            .RenderAngebot(SampleDocument() with { ReplacesAngebotNumber = "ANG-2026-00001" }));

        Assert.Contains("Dieses Angebot ersetzt Angebot ANG-2026-00001.", text, StringComparison.Ordinal);
    }

    [Fact]
    public void An_ordinary_angebot_replaces_nothing()
    {
        Assert.DoesNotContain("ersetzt", TextOf(Render()), StringComparison.Ordinal);
    }

    [Fact]
    public void An_approved_angebot_carries_no_draft_mark()
    {
        var text = TextOf(Render());

        Assert.DoesNotContain("ENTWURF", text, StringComparison.Ordinal);
    }

    [Fact]
    public void The_draft_mark_is_on_every_page()
    {
        var many = Enumerable.Range(1, 80)
            .Select(index => new DocumentLine($"1.{index}", $"Leistung {index}", null, "1 Stk", "10,00 EUR", "19%", "10,00 EUR"))
            .ToList();
        var pdf = new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(
            SampleDocument() with { IsDraft = true, Sections = [new DocumentSection("Viele Positionen", many, "800,00 EUR")] });

        using var stream = new MemoryStream(pdf);
        using var document = PdfDocument.Open(stream);

        Assert.True(document.NumberOfPages > 1);
        Assert.All(document.GetPages(), page =>
            Assert.Contains("ENTWURF", string.Join(" ", page.GetWords().Select(word => word.Text)), StringComparison.Ordinal));
    }

    // ---- The layout of the model trade quote (D154) ------------------------------------------------

    [Fact]
    public void One_section_is_a_heading_above_the_table_and_its_lines_count_from_one()
    {
        var text = TextOf(Render());

        Assert.Contains("Angebots-Nr.", text, StringComparison.Ordinal);
        Assert.Contains("Sehr geehrte Damen und Herren,", text, StringComparison.Ordinal);
        Assert.Contains("Badezimmer Pos. Beschreibung Menge Einzelpreis Gesamtpreis", text, StringComparison.Ordinal);
        Assert.Contains("1. Fliesenarbeiten Wände", text, StringComparison.Ordinal);
        Assert.Contains("2. Bodenaufbau", text, StringComparison.Ordinal);
        Assert.Contains("Umsatzsteuer 19%", text, StringComparison.Ordinal);
        Assert.Contains("Mit freundlichen Grüßen", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Zwischensumme", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Several_sections_each_carry_their_title_and_their_subtotal()
    {
        var kitchen = new DocumentSection(
            "Küche", [new DocumentLine("2.1", "Fliesenspiegel", null, "3,00 m²", "10,00 EUR", "19%", "30,00 EUR")], "30,00 EUR");
        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity())
            .RenderAngebot(SampleDocument() with { Sections = [.. SampleDocument().Sections, kitchen] }));

        Assert.Contains("1. Badezimmer", text, StringComparison.Ordinal);
        Assert.Contains("1.2 Bodenaufbau", text, StringComparison.Ordinal);
        Assert.Contains("Zwischensumme 682,50 EUR", text, StringComparison.Ordinal);
        Assert.Contains("2. Küche", text, StringComparison.Ordinal);
        Assert.Contains("Zwischensumme 30,00 EUR", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// The sizes the Product Owner asked for are the model's: 9 pt text, a 12 pt title, 11 pt for the
    /// number and 7 pt for the facts and the footer.
    /// </summary>
    [Theory]
    [InlineData("Fliesenarbeiten", 9)]
    [InlineData("geehrte", 9)]
    [InlineData("Angebot", 12)]
    [InlineData("Angebots-Nr.", 11)]
    [InlineData("Datum", 7)]
    [InlineData("Steuer-Nr.", 7)]
    public void The_text_has_the_sizes_of_the_model(string word, double size)
    {
        using var document = PdfDocument.Open(Render());

        var found = document.GetPage(1).GetWords().First(candidate => candidate.Text == word);

        Assert.Equal(size, found.Letters[0].PointSize, precision: 1);
    }

    /// <summary>An address copied from a map application begins with a pin the font cannot draw.</summary>
    [Fact]
    public void A_character_without_a_glyph_is_left_out_instead_of_printed_as_a_box()
    {
        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(
            SampleDocument() with { Customer = new DocumentRecipient("Testkundin", "\U0001F4CD\u200EMusterweg 7, 00001 Testort") }));

        Assert.Contains("Testkundin", text, StringComparison.Ordinal);
        Assert.Contains(" Musterweg 7 ", text, StringComparison.Ordinal);
        Assert.Contains(" 00001 Testort", text, StringComparison.Ordinal);
    }

    [Fact]
    public void A_vat_column_appears_only_when_the_lines_carry_different_rates()
    {
        Assert.DoesNotContain("Menge MwSt.", TextOf(Render()), StringComparison.Ordinal);

        var mixed = SampleDocument() with
        {
            Sections =
            [
                new DocumentSection(
                    "Badezimmer",
                    [
                        new DocumentLine("1.1", "Fliesenarbeiten Wände", null, "10,50 m²", "45,00 EUR", "19%", "472,50 EUR"),
                        new DocumentLine("1.2", "Fliesenlieferung", null, "10,50 m²", "20,00 EUR", "7%", "210,00 EUR"),
                    ],
                    "682,50 EUR"),
            ],
            VatBreakdown = [new DocumentVatLine("7%", "210,00 EUR", "14,70 EUR"), new DocumentVatLine("19%", "472,50 EUR", "89,78 EUR")],
        };

        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(mixed));

        Assert.Contains("Menge MwSt.", text, StringComparison.Ordinal);
        Assert.Contains("Umsatzsteuer 7% auf 210,00 EUR", text, StringComparison.Ordinal);
        Assert.Contains("Umsatzsteuer 19% auf 472,50 EUR", text, StringComparison.Ordinal);
    }

    [Fact]
    public void The_configured_contact_person_signs_the_angebot()
    {
        var identity = CompleteIdentity();
        var text = TextOf(new MigraDocPdfGenerator(new CompanyLegalIdentityOptions
        {
            LegalName = identity.LegalName,
            StreetAddress = identity.StreetAddress,
            PostalCode = identity.PostalCode,
            Locality = identity.Locality,
            TaxNumber = identity.TaxNumber,
            ContactPerson = "Max Beispiel",
        }).RenderAngebot(SampleDocument()));

        Assert.Contains("Ihr Ansprechpartner", text, StringComparison.Ordinal);
        Assert.Contains("Max Beispiel", text, StringComparison.Ordinal);
    }

    // ---- Page breaks (D159) ------------------------------------------------------------------------

    private static string[] PagesOf(byte[] pdf)
    {
        using var document = PdfDocument.Open(pdf);
        return [.. document.GetPages().Select(page => string.Join(" ", page.GetWords().Select(word => word.Text)))];
    }

    private static DocumentLine Line(int number, int detailLines) => new(
        $"1.{number}",
        $"Leistung{number}",
        detailLines == 0 ? null : string.Join("\n", Enumerable.Range(1, detailLines).Select(line => $"Zeile{number}.{line}.")),
        "1,00 Stk",
        "10,00 EUR",
        "19%",
        "10,00 EUR");

    /// <summary>
    /// The Product Owner's own Angebot had its totals alone on a second sheet. Whatever the number and the
    /// length of the items, the first page carries one, and the totals and the greeting stand below one.
    /// </summary>
    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    [InlineData(20)]
    public void Neither_the_letter_head_nor_the_totals_ever_stand_alone_on_a_page(int detailLines)
    {
        for (var count = 1; count <= 24; count++)
        {
            var lines = Enumerable.Range(1, count).Select(number => Line(number, detailLines)).ToList();
            var pages = PagesOf(new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(
                SampleDocument() with { Sections = [new DocumentSection("Badezimmer", lines, "10,00 EUR")] }));

            Assert.Contains("Leistung1 ", pages[0], StringComparison.Ordinal);
            Assert.Contains("Gesamtbetrag brutto", pages[^1], StringComparison.Ordinal);
            Assert.Contains("Mit freundlichen Grüßen", pages[^1], StringComparison.Ordinal);
            Assert.Contains(detailLines == 0 ? $"Leistung{count} " : $"Zeile{count}.{detailLines}.", pages[^1], StringComparison.Ordinal);
        }
    }

    [Fact]
    public void An_item_longer_than_a_page_goes_on_overleaf_and_loses_no_line()
    {
        var pages = PagesOf(new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(
            SampleDocument() with { Sections = [new DocumentSection("Badezimmer", [Line(1, 150)], "10,00 EUR")] }));

        Assert.True(pages.Length > 2);
        Assert.Contains("Zeile1.1.", pages[0], StringComparison.Ordinal);
        Assert.All(pages.Skip(1), page => Assert.Contains("Pos. Beschreibung", page, StringComparison.Ordinal));
        var text = string.Join(" ", pages);
        Assert.All(Enumerable.Range(1, 150), line => Assert.Contains($"Zeile1.{line}.", text, StringComparison.Ordinal));
    }

    /// <summary>Nothing may be printed into the column beside it, or over the page's edge.</summary>
    [Fact]
    public void A_word_wider_than_its_column_is_broken()
    {
        var word = new string('W', 120);
        using var document = PdfDocument.Open(new MigraDocPdfGenerator(CompleteIdentity()).RenderAngebot(
            SampleDocument() with
            {
                Sections = [new DocumentSection("Badezimmer", [Line(1, 0) with { Description = word, Specification = word }], "10,00 EUR")],
            }));

        var quantity = document.GetPage(1).GetWords().First(found => found.Text == "1,00").BoundingBox.Left;
        Assert.All(
            document.GetPage(1).Letters.Where(letter => letter.Value == "W"),
            letter => Assert.True(letter.EndBaseLine.X < quantity));
    }

    /// <summary>
    /// The server renders for several people at once, and PDFsharp is not safe for that: unguarded, one
    /// document in four came out with words in the wrong size, without an exception.
    /// </summary>
    [Fact]
    public void Documents_rendered_at_the_same_time_look_like_one_rendered_alone()
    {
        static string Signature(byte[] pdf)
        {
            using var document = PdfDocument.Open(pdf);
            return string.Join("|", document.GetPages().SelectMany(page => page.Letters)
                .Select(letter => $"{letter.Value} {letter.PointSize:0.0} {letter.StartBaseLine.X:0.0} {letter.StartBaseLine.Y:0.0}"));
        }

        var alone = Signature(Render());
        var together = new string[80];
        Parallel.For(0, together.Length, new ParallelOptions { MaxDegreeOfParallelism = 8 }, index => together[index] = Signature(Render()));

        Assert.All(together, signature => Assert.Equal(alone, signature));
    }
}
