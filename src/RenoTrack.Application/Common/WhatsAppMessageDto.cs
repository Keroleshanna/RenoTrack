namespace RenoTrack.Application.Common;

/// <summary>
/// A finished message for the Admin to send. <b><c>Text</c> contains the customer's link, which is a
/// credential</b> (D163): only the Admin-only endpoint that exists for it returns one.
/// </summary>
/// <param name="Phone">As stored, or null. Without a usable number WhatsApp asks for the contact.</param>
public sealed record WhatsAppMessageDto(string? Phone, string Text);
