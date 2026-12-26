using System.Globalization;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;
using RenoTrack.Infrastructure.Documents;

namespace RenoTrack.Infrastructure.TokenLinks;

/// <summary>
/// The WhatsApp counterpart of <c>EmailMessageFactory</c>'s two customer emails (<b>D163</b>).
/// </summary>
/// <remarks>
/// It never says that a PDF is attached: a WhatsApp link can carry text only, and whether the person
/// sends the file along (D164) is not known here. The page behind the link offers the PDF.
/// </remarks>
public sealed class WhatsAppMessageComposer(TokenLinkOptions tokenLinks, CompanyLegalIdentityOptions company)
    : IWhatsAppMessageComposer
{
    private static readonly CultureInfo German = CultureInfo.GetCultureInfo("de-DE");

    public void EnsureConfigured()
    {
        try
        {
            tokenLinks.ValidatePublicBaseUrl();
        }
        catch (InvalidOperationException missing)
        {
            throw new CustomerLinkConfigurationException(missing);
        }
    }

    public string ForAngebot(Angebot angebot, string customerName, string token) => Compose(
        customerName,
        $"""
        hier ist Ihr Angebot {angebot.AngebotNumber}. Sie können es ansehen, als PDF herunterladen und direkt zu- oder absagen:
        {tokenLinks.AngebotUrl(token)}
        """);

    public string ForInvoice(Invoice invoice, string customerName, string token) => Compose(
        customerName,
        $"""
        hier ist Ihre Rechnung {invoice.InvoiceNumber} über {invoice.GrossAmount.Amount.ToString("C", German)}, fällig am {invoice.DueDate.ToString("d", German)}. Sie können sie ansehen und als PDF herunterladen:
        {tokenLinks.InvoiceUrl(token)}
        """);

    private string Compose(string customerName, string body)
    {
        EnsureConfigured();

        return $"""
            Guten Tag {customerName},

            {body}

            Der Link ist persönlich für Sie bestimmt – bitte geben Sie ihn nicht weiter. Bei Fragen rufen Sie uns einfach an.

            Mit freundlichen Grüßen
            {company.LegalName}
            """.ReplaceLineEndings("\n").TrimEnd();
    }
}
