namespace RenoTrack.Application.Common;

/// <summary>
/// How an Angebot or an Invoice reaches the customer (SRS FR-6.1/FR-8.3, <b>D163</b>).
/// </summary>
public enum DeliveryChannel
{
    /// <summary>RenoTrack emails the link and the PDF itself.</summary>
    Email,

    /// <summary>
    /// The Admin sends the link from the company's own WhatsApp. RenoTrack writes the message and never
    /// learns whether it was sent.
    /// </summary>
    WhatsApp,
}
