using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common.Interfaces;

/// <summary>
/// Writes the German WhatsApp message that hands a customer their link (<b>D163</b>). Implemented in
/// Infrastructure for the reason the email copy is: the public address is deployment configuration.
/// </summary>
public interface IWhatsAppMessageComposer
{
    /// <summary>
    /// Refuses when this deployment cannot write a customer link at all. Called before a document is sent,
    /// so none is marked as sent that nobody could be given.
    /// </summary>
    void EnsureConfigured();

    string ForAngebot(Angebot angebot, string customerName, string token);

    string ForInvoice(Invoice invoice, string customerName, string token);
}
