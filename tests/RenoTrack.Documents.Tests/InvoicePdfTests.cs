using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Documents;
using UglyToad.PdfPig;

namespace RenoTrack.Documents.Tests;

/// <summary>
/// The rendered Invoice PDF (Phase 14 Slice 2, <b>D111</b>), asserted on the text a reader actually
/// gets — the same approach, for the same reasons, as <see cref="AngebotPdfTests"/>.
/// </summary>
/// <remarks>
/// <para>
/// <b>What is proved is presence, not legal sufficiency.</b> These tests show that every field
/// BR-5 enumerates reaches the page. Whether the document satisfies §14 UStG is a legal reviewer's
/// judgement (SRS Q20) — in particular, an Invoice carries one description and no quantity, and
/// nothing here claims the description stands in for one.
/// </para>
/// </remarks>
public sealed class InvoicePdfTests
{
    private static CompanyLegalIdentityOptions CompleteIdentity() => new()
    {
        // Fictional, as every fixture in this repository is (D100).
        LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)",
        StreetAddress = "Teststraße 1",
        PostalCode = "00000",
        Locality = "Testort",
        TaxNumber = "00/000/00000",
    };

    private static InvoiceDocument SampleDocument(DateOnly? servicePeriodStart = null, DateOnly? servicePeriodEnd = null) => new(
        InvoiceNumber: "RE-2026-00017",
        IssuedOn: new DateOnly(2026, 10, 1),
        DueOn: new DateOnly(2026, 10, 15),
        ServicePeriodStart: servicePeriodStart,
        ServicePeriodEnd: servicePeriodEnd,
        Customer: new DocumentRecipient("Testkundin Beispiel", "Musterweg 7\n00001 Testort"),
        Description: "Abschlag 1: Malerarbeiten Wände Erdgeschoss",
        VatBreakdown:
        [
            new DocumentVatLine("7%", "1.000,00 EUR", "70,00 EUR"),
            new DocumentVatLine("19%", "5.000,00 EUR", "950,00 EUR"),
        ],
        NetTotal: "6.000,00 EUR",
        VatTotal: "1.020,00 EUR",
        GrossTotal: "7.020,00 EUR");

    private static string TextOf(byte[] pdf)
    {
        using var stream = new MemoryStream(pdf);
        using var document = PdfDocument.Open(stream);

        return string.Join(" ", document.GetPages().SelectMany(page => page.GetWords()).Select(word => word.Text));
    }

    private static string Render(InvoiceDocument? document = null, CompanyLegalIdentityOptions? identity = null) =>
        TextOf(new MigraDocPdfGenerator(identity ?? CompleteIdentity()).RenderInvoice(document ?? SampleDocument()));

    [Fact]
    public void The_rendered_bytes_are_a_pdf_file()
    {
        var pdf = new MigraDocPdfGenerator(CompleteIdentity()).RenderInvoice(SampleDocument());

        Assert.True(pdf.Length > 0);
        Assert.Equal("%PDF-"u8.ToArray(), pdf.Take(5).ToArray());
    }

    /// <summary>BR-5: the issuing company's name, address and tax number.</summary>
    [Fact]
    public void The_invoice_carries_the_companys_own_legal_identity()
    {
        var text = Render();

        Assert.Contains("Musterbetrieb", text, StringComparison.Ordinal);
        Assert.Contains("Teststraße", text, StringComparison.Ordinal);
        Assert.Contains("00000", text, StringComparison.Ordinal);
        Assert.Contains("Testort", text, StringComparison.Ordinal);
        Assert.Contains("00/000/00000", text, StringComparison.Ordinal);
    }

    /// <summary>BR-5: the customer's name and address, the invoice date and the unique number.</summary>
    [Fact]
    public void The_invoice_carries_its_number_date_and_recipient()
    {
        var text = Render();

        Assert.Contains("Rechnung", text, StringComparison.Ordinal);
        Assert.Contains("RE-2026-00017", text, StringComparison.Ordinal);
        Assert.Contains("Rechnungsdatum", text, StringComparison.Ordinal);
        Assert.Contains("01.10.2026", text, StringComparison.Ordinal);
        Assert.Contains("Testkundin", text, StringComparison.Ordinal);
        Assert.Contains("Musterweg", text, StringComparison.Ordinal);
        Assert.Contains("00001", text, StringComparison.Ordinal);
    }

    /// <summary>BR-5: what is billed — the Admin's description, verbatim.</summary>
    [Fact]
    public void The_description_is_printed_verbatim()
    {
        var text = Render();

        Assert.Contains("Abschlag", text, StringComparison.Ordinal);
        Assert.Contains("Malerarbeiten", text, StringComparison.Ordinal);
        Assert.Contains("Erdgeschoss", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// BR-5 and BR-6: each applicable rate with its own net and VAT amount, then the net, VAT and
    /// gross totals — every figure printed as given, the renderer computing nothing.
    /// </summary>
    [Fact]
    public void Every_vat_rate_and_every_total_is_printed_as_given()
    {
        var text = Render();

        Assert.Contains("7", text, StringComparison.Ordinal);
        Assert.Contains("70,00", text, StringComparison.Ordinal);
        Assert.Contains("1.000,00", text, StringComparison.Ordinal);
        Assert.Contains("19", text, StringComparison.Ordinal);
        Assert.Contains("950,00", text, StringComparison.Ordinal);
        Assert.Contains("5.000,00", text, StringComparison.Ordinal);
        Assert.Contains("6.000,00", text, StringComparison.Ordinal);
        Assert.Contains("1.020,00", text, StringComparison.Ordinal);
        Assert.Contains("7.020,00", text, StringComparison.Ordinal);
        Assert.Contains("Gesamtbetrag brutto", text, StringComparison.Ordinal);
    }

    [Fact]
    public void The_due_date_is_printed()
    {
        var text = Render();

        Assert.Contains("fällig", text, StringComparison.Ordinal);
        Assert.Contains("15.10.2026", text, StringComparison.Ordinal);
    }

    /// <summary>A period is printed as a period, when one was given.</summary>
    [Fact]
    public void A_service_period_is_printed_as_a_period()
    {
        var text = Render(SampleDocument(new DateOnly(2026, 9, 1), new DateOnly(2026, 9, 30)));

        Assert.Contains("Leistungszeitraum", text, StringComparison.Ordinal);
        Assert.Contains("01.09.2026", text, StringComparison.Ordinal);
        Assert.Contains("30.09.2026", text, StringComparison.Ordinal);
    }

    /// <summary>A start alone — or a period of one day — is a service date.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_single_day_is_printed_as_a_service_date(bool endEqualsStart)
    {
        var day = new DateOnly(2026, 9, 15);

        var text = Render(SampleDocument(day, endEqualsStart ? day : null));

        Assert.Contains("Leistungsdatum", text, StringComparison.Ordinal);
        Assert.Contains("15.09.2026", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Leistungszeitraum", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// No service date is assumed when none was given. § 14 UStG allows that only for work that is not done
    /// yet, and the invoice must say so (D167).
    /// </summary>
    [Fact]
    public void Without_a_service_date_the_invoice_says_that_it_is_an_advance_payment()
    {
        var text = Render();

        Assert.DoesNotContain("Leistungszeitraum", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Leistungsdatum", text, StringComparison.Ordinal);
        Assert.Contains("Abschlagszahlung", text, StringComparison.Ordinal);
        Assert.Contains("noch nicht vollständig ausgeführten", text, StringComparison.Ordinal);
    }

    [Fact]
    public void With_a_service_date_the_invoice_does_not_call_itself_an_advance_payment() =>
        Assert.DoesNotContain("Abschlagszahlung", Render(SampleDocument(new DateOnly(2026, 9, 15))), StringComparison.Ordinal);

    /// <summary>§ 14 (4) No. 9 UStG (D167). On every invoice, because the system knows no customer type.</summary>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Every_invoice_tells_a_private_customer_to_keep_it_for_two_years(bool withServiceDate)
    {
        var text = Render(SampleDocument(withServiceDate ? new DateOnly(2026, 9, 15) : null));

        Assert.Contains("privater Auftraggeber", text, StringComparison.Ordinal);
        Assert.Contains("zwei Jahre lang aufzubewahren", text, StringComparison.Ordinal);
    }

    /// <summary>
    /// D111: no quantity column (an Invoice has one description) and no bank details (D110) — the
    /// document prints nothing the company did not supply.
    /// </summary>
    [Fact]
    public void Bank_contact_and_phone_are_left_out_when_not_configured()
    {
        var text = Render();

        Assert.DoesNotContain("IBAN", text, StringComparison.Ordinal);
        Assert.DoesNotContain("BIC", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Tel.", text, StringComparison.Ordinal);
        Assert.DoesNotContain("Ansprechpartner", text, StringComparison.Ordinal);
        Assert.DoesNotContain("unten angegebene Konto", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Configured_contact_and_bank_details_are_printed_in_the_letter_and_footer()
    {
        var identity = new CompanyLegalIdentityOptions
        {
            LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)",
            StreetAddress = "Teststraße 1",
            PostalCode = "00000",
            Locality = "Testort",
            TaxNumber = "00/000/00000",
            Phone = "0000 1111111",
            Email = "info@example.test",
            Website = "www.example.test",
            ContactPerson = "Max Beispiel",
            BankName = "Testbank",
            Iban = "DE00 1234 5678 9000 0000 00",
            Bic = "TESTDEXX",
            LogoPath = Path.Combine(Path.GetTempPath(), "does-not-exist-" + Guid.NewGuid() + ".png"),
        };

        var text = Render(SampleDocument() with { CustomerNumber = "42" }, identity);

        Assert.Contains("0000 1111111", text, StringComparison.Ordinal);
        Assert.Contains("info@example.test", text, StringComparison.Ordinal);
        Assert.Contains("www.example.test", text, StringComparison.Ordinal);
        Assert.Contains("Ansprechpartner", text, StringComparison.Ordinal);
        Assert.Contains("Beispiel", text, StringComparison.Ordinal);
        Assert.Contains("Testbank", text, StringComparison.Ordinal);
        Assert.Contains("IBAN", text, StringComparison.Ordinal);
        Assert.Contains("TESTDEXX", text, StringComparison.Ordinal);
        Assert.Contains("unten angegebene Konto", text, StringComparison.Ordinal);
        Assert.Contains("Kundennummer", text, StringComparison.Ordinal);
        Assert.Contains("42", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Startup_warns_about_what_an_invoice_would_be_missing_and_never_names_a_value()
    {
        var bare = new CompanyLegalIdentityOptions { LegalName = "Nur ein Name (Testdaten)", LogoPath = "does-not-exist.png" };
        var warnings = bare.StartupWarnings().ToArray();

        Assert.Equal(3, warnings.Length);
        Assert.Contains("CompanyLegalIdentity:StreetAddress", warnings[0], StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:Iban", warnings[1], StringComparison.Ordinal);
        Assert.Contains("CompanyLegalIdentity:LogoPath", warnings[2], StringComparison.Ordinal);
        Assert.DoesNotContain(warnings, warning => warning.Contains("Nur ein Name", StringComparison.Ordinal));
        Assert.Single(CompleteIdentity().StartupWarnings());
    }

    [Fact]
    public void The_billed_position_is_a_table_row_with_its_net_amount()
    {
        var text = Render();

        Assert.Contains("Pos.", text, StringComparison.Ordinal);
        Assert.Contains("Beschreibung", text, StringComparison.Ordinal);
        Assert.Contains("Gesamtbetrag netto", text, StringComparison.Ordinal);
        Assert.Contains("Umsatzsteuer", text, StringComparison.Ordinal);
    }

    [Fact]
    public void German_characters_survive_into_the_document()
    {
        var text = Render();

        Assert.Contains("Wände", text, StringComparison.Ordinal);
        Assert.Contains("Teststraße", text, StringComparison.Ordinal);
    }

    [Fact]
    public void An_incomplete_company_identity_refuses_to_render_an_invoice()
    {
        var error = Assert.Throws<DocumentConfigurationException>(() =>
            new MigraDocPdfGenerator(new CompanyLegalIdentityOptions { LegalName = "Nur ein Name (Testdaten)" })
                .RenderInvoice(SampleDocument()));

        Assert.Contains("CompanyLegalIdentity:StreetAddress", error.Message, StringComparison.Ordinal);
    }

    // ---- Server faults are typed as server faults (Phase 14 Slice 3a, D113) ----------------

    /// <summary>
    /// The configuration refusal names keys and never a value: the message reaches the error log, and
    /// a value would be the company's own data.
    /// </summary>
    [Fact]
    public void The_configuration_refusal_names_keys_but_never_a_configured_value()
    {
        var error = Assert.Throws<DocumentConfigurationException>(() =>
            new MigraDocPdfGenerator(new CompanyLegalIdentityOptions
            {
                LegalName = "Geheimname Beispiel GmbH (Testdaten)",
                StreetAddress = "Geheimweg 9",
            }).RenderInvoice(SampleDocument()));

        Assert.Contains("CompanyLegalIdentity:PostalCode", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("Geheimname", error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("Geheimweg", error.Message, StringComparison.Ordinal);
    }

    /// <summary>
    /// Anything the library throws while composing or rendering is wrapped, so a BCL
    /// <see cref="InvalidOperationException"/> or <see cref="ArgumentException"/> from deep inside
    /// MigraDoc can never reach the API's 409/400 arms (D59) as if it were a Domain refusal. Provoked
    /// here with a document the assembler would never produce.
    /// </summary>
    [Fact]
    public void A_fault_while_rendering_is_wrapped_as_a_rendering_failure_and_keeps_its_cause()
    {
        var malformed = SampleDocument() with { VatBreakdown = null! };

        var error = Assert.Throws<DocumentRenderingException>(() =>
            new MigraDocPdfGenerator(CompleteIdentity()).RenderInvoice(malformed));

        Assert.NotNull(error.InnerException);
        Assert.Equal("The document could not be rendered.", error.Message);
    }

    /// <summary>
    /// Both server-fault types derive from <see cref="Exception"/> directly. Deriving either from
    /// <see cref="InvalidOperationException"/> or <see cref="ArgumentException"/> would turn an
    /// operator's problem into a 409 or 400 aimed at an Admin who cannot fix it (D113).
    /// </summary>
    [Theory]
    [InlineData(typeof(DocumentConfigurationException))]
    [InlineData(typeof(DocumentRenderingException))]
    public void Server_fault_types_are_never_mapped_exception_types(Type exceptionType)
    {
        Assert.Equal(typeof(Exception), exceptionType.BaseType);
        Assert.False(typeof(InvalidOperationException).IsAssignableFrom(exceptionType));
        Assert.False(typeof(ArgumentException).IsAssignableFrom(exceptionType));
    }

    /// <summary>
    /// End to end through the real pieces: an Invoice the aggregate split across a mixed-rate
    /// Angebot, assembled by <see cref="InvoiceDocumentFactory"/>, rendered and read back — so the
    /// figures on paper are provably the aggregate's own.
    /// </summary>
    [Fact]
    public void An_invoice_assembled_from_the_aggregate_prints_the_aggregates_figures()
    {
        var invoice = Invoice.Create(
            projectId: 7,
            invoiceNumber: "RE-2026-00018",
            issuedAt: new DateTime(2026, 12, 31, 23, 30, 0, DateTimeKind.Utc),
            dueDate: new DateTime(2026, 10, 15, 0, 0, 0, DateTimeKind.Utc),
            grossAmount: Money.FromExact(7_020.00m),
            rateMix:
            [
                new VatBreakdownLine(VatRate.Reduced, Money.FromExact(1_000.00m), Money.FromExact(70.00m)),
                new VatBreakdownLine(VatRate.Standard, Money.FromExact(5_000.00m), Money.FromExact(950.00m)),
            ],
            description: "Schlussrechnung Badsanierung",
            servicePeriodStart: new DateOnly(2026, 9, 1),
            servicePeriodEnd: new DateOnly(2026, 9, 30));
        var customer = Customer.Create(1, "Testkundin Beispiel", "kundin@example.test", "+49 000 1234567", "Musterweg 7");

        var text = Render(InvoiceDocumentFactory.Create(invoice, customer, InvoiceCalendar.ForEuropeBerlin()));

        Assert.Contains("RE-2026-00018", text, StringComparison.Ordinal);
        // Issued 23:30 UTC on New Year's Eve: 1 January in Berlin, where the invoice is dated (D111).
        Assert.Contains("01.01.2027", text, StringComparison.Ordinal);
        Assert.Contains("Badsanierung", text, StringComparison.Ordinal);
        Assert.Contains("1.000,00", text, StringComparison.Ordinal);
        Assert.Contains("950,00", text, StringComparison.Ordinal);
        Assert.Contains("1.020,00", text, StringComparison.Ordinal);
        Assert.Contains("7.020,00", text, StringComparison.Ordinal);
        Assert.Contains("30.09.2026", text, StringComparison.Ordinal);
    }

    [Fact]
    public void A_draft_preview_is_marked_ENTWURF_and_says_it_is_not_an_invoice()
    {
        var text = TextOf(new MigraDocPdfGenerator(CompleteIdentity()).RenderInvoiceDraft(SampleDocument()));

        Assert.Contains("ENTWURF", text, StringComparison.Ordinal);
        Assert.Contains("keine gültige Rechnung", text, StringComparison.Ordinal);
    }

    [Fact]
    public void The_issued_invoice_carries_no_draft_mark()
    {
        var text = Render();

        Assert.DoesNotContain("ENTWURF", text, StringComparison.Ordinal);
    }

    // ---- The payment code (D154) -------------------------------------------------------------------

    private static CompanyLegalIdentityOptions IdentityWithAccount() => new()
    {
        LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)",
        StreetAddress = "Teststraße 1",
        PostalCode = "00000",
        Locality = "Testort",
        TaxNumber = "00/000/00000",
        Iban = "DE00 1234 5678 9000 0000 00",
        Bic = "testdexx",
    };

    [Fact]
    public void An_issued_invoice_with_an_account_carries_a_payment_code()
    {
        var text = Render(SampleDocument() with { PayableAmount = 7_020m }, IdentityWithAccount());

        Assert.Contains("Banking-App", text, StringComparison.Ordinal);
    }

    [Fact]
    public void Without_an_account_and_on_a_draft_there_is_no_payment_code()
    {
        var payable = SampleDocument() with { PayableAmount = 7_020m };

        Assert.DoesNotContain("Banking-App", Render(payable), StringComparison.Ordinal);
        Assert.DoesNotContain(
            "Banking-App",
            TextOf(new MigraDocPdfGenerator(IdentityWithAccount()).RenderInvoiceDraft(payable)),
            StringComparison.Ordinal);
    }

    [Fact]
    public void The_payment_code_names_the_account_the_amount_and_the_invoice()
    {
        var payload = PaymentCode.Payload("Müller Bau", "DE00 1234 5678 9000 0000 00", "testdexx", 7_020.5m, "RE-2026-00017");

        Assert.Equal(
            "BCD\n002\n1\nSCT\nTESTDEXX\nMüller Bau\nDE00123456789000000000\nEUR7020.50\n\n\nRE-2026-00017",
            payload);
    }

    [Theory]
    [InlineData(null, 10)]
    [InlineData("DE00123456789000000000", 0)]
    public void There_is_no_payment_code_without_an_account_or_an_amount(string? iban, int amount)
    {
        Assert.Null(PaymentCode.Payload("Müller Bau", iban, null, amount, "RE-2026-00017"));
    }

    /// <summary>
    /// The payment moves to the next page as a whole; the item and its total stay on the first one (D159).
    /// </summary>
    [Fact]
    public void A_long_description_never_pushes_the_item_off_the_first_page()
    {
        for (var lines = 0; lines <= 25; lines++)
        {
            var description = "Schlussrechnung" + string.Concat(Enumerable.Range(1, lines).Select(line => $"\nZeile{line}."));
            using var document = PdfDocument.Open(new MigraDocPdfGenerator(IdentityWithAccount())
                .RenderInvoice(SampleDocument() with { PayableAmount = 7_020m, Description = description }));
            string Page(int number) => string.Join(" ", document.GetPage(number).GetWords().Select(word => word.Text));

            Assert.Contains("1. Schlussrechnung", Page(1), StringComparison.Ordinal);
            var last = Page(document.NumberOfPages);
            Assert.Contains("fällig", last, StringComparison.Ordinal);
            Assert.Contains("Banking-App", last, StringComparison.Ordinal);
            Assert.Contains("Mit freundlichen Grüßen", last, StringComparison.Ordinal);
        }
    }

    [Fact]
    public void The_payment_names_the_account_holder_in_words_too()
    {
        var identity = IdentityWithAccount();
        var text = Render(SampleDocument() with { PayableAmount = 7_020m }, new CompanyLegalIdentityOptions
        {
            LegalName = identity.LegalName,
            StreetAddress = identity.StreetAddress,
            PostalCode = identity.PostalCode,
            Locality = identity.Locality,
            TaxNumber = identity.TaxNumber,
            Iban = identity.Iban,
            AccountHolder = "Erika Beispiel",
        });

        Assert.Contains("Empfänger Erika Beispiel", text, StringComparison.Ordinal);
        Assert.Contains("Zweck RE-2026-00017", text, StringComparison.Ordinal);
    }
}
