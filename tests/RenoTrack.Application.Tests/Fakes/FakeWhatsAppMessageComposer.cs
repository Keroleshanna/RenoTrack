using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Tests.Fakes;

/// <summary>Names what it was given, so a test can see whose link reached the message.</summary>
public sealed class FakeWhatsAppMessageComposer : IWhatsAppMessageComposer
{
    public Exception? NotConfigured { get; set; }

    public void EnsureConfigured()
    {
        if (NotConfigured is not null)
        {
            throw NotConfigured;
        }
    }

    public string ForAngebot(Angebot angebot, string customerName, string token) =>
        $"{angebot.AngebotNumber}|{customerName}|{token}";

    public string ForInvoice(Invoice invoice, string customerName, string token) =>
        $"{invoice.InvoiceNumber}|{customerName}|{token}";
}
