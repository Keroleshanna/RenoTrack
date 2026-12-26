using RenoTrack.Domain.Entities;
using RenoTrack.Domain.ValueObjects;
using RenoTrack.Infrastructure.Documents;
using RenoTrack.Infrastructure.TokenLinks;
using RenoTrack.Infrastructure.Tests.Persistence;

namespace RenoTrack.Infrastructure.Tests.TokenLinks;

/// <summary>The WhatsApp texts (<b>D163</b>). No database involved.</summary>
public sealed class WhatsAppMessageComposerTests
{
    private const string Token = "a-token";

    private static WhatsAppMessageComposer Composer(string? baseUrl = "https://kunden.example.test/") => new(
        new TokenLinkOptions { LifetimeDays = 30, PublicBaseUrl = baseUrl },
        new CompanyLegalIdentityOptions { LegalName = "Musterbetrieb Beispiel GmbH (Testdaten)" });

    private static Angebot Quote() => Angebot.Create(1, null, "ANG-2026-00042", 5);

    [Fact]
    public void A_quote_comes_with_its_number_its_link_and_the_companys_name()
    {
        var text = Composer().ForAngebot(Quote(), "Erika Musterfrau", Token);

        Assert.StartsWith("Guten Tag Erika Musterfrau,\n\n", text, StringComparison.Ordinal);
        Assert.Contains("ANG-2026-00042", text);
        Assert.Contains("\nhttps://kunden.example.test/angebot/a-token\n", text);
        Assert.EndsWith("Musterbetrieb Beispiel GmbH (Testdaten)", text, StringComparison.Ordinal);
        Assert.DoesNotContain('\r', text);
    }

    [Fact]
    public void An_invoice_names_its_amount_and_its_due_date_the_german_way()
    {
        var invoice = TestInvoices.AtStandardRate(1, "RE-2026-00007", new DateTime(2099, 1, 14, 0, 0, 0, DateTimeKind.Utc), 1_190m);

        var text = Composer().ForInvoice(invoice, "Erika Musterfrau", Token);

        Assert.Contains("RE-2026-00007", text);
        Assert.Matches(@"1\.190,00\s€", text);
        Assert.Contains("14.01.2099", text);
        Assert.Contains("https://kunden.example.test/invoice/a-token", text);
    }

    /// <summary>A WhatsApp link cannot carry a file, so the text must not promise one.</summary>
    [Fact]
    public void No_text_speaks_of_an_attachment() =>
        Assert.DoesNotContain("Anhang", Composer().ForAngebot(Quote(), "Erika Musterfrau", Token));

    /// <summary>A setting only the operator can add is a 500, never a 409 the Admin is asked to resolve (D113).</summary>
    [Theory]
    [InlineData(null)]
    [InlineData("http://kunden.example.test")]
    public void Without_a_usable_public_address_it_refuses_as_a_deployment_defect(string? baseUrl)
    {
        Assert.Throws<CustomerLinkConfigurationException>(Composer(baseUrl).EnsureConfigured);
        Assert.Throws<CustomerLinkConfigurationException>(() => Composer(baseUrl).ForAngebot(Quote(), "x", Token));
        Assert.Equal(typeof(Exception), typeof(CustomerLinkConfigurationException).BaseType);
    }
}
