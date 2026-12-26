using System.Globalization;
using System.Text;
using QRCoder;

namespace RenoTrack.Infrastructure.Documents;

/// <summary>
/// The QR code a banking app turns into a filled-in transfer (EPC069-12, in Germany "GiroCode").
/// </summary>
/// <remarks>
/// <b>Why it is on the invoice (D154):</b> a payment can be matched to its invoice only if the customer
/// writes the invoice number, and this writes it for them.
/// </remarks>
internal static class PaymentCode
{
    private const int MaxNameLength = 70;

    /// <summary>The code as a PNG, or null when there is no account or nothing to pay.</summary>
    public static byte[]? Png(string accountHolder, string? iban, string? bic, decimal amount, string invoiceNumber)
    {
        if (Payload(accountHolder, iban, bic, amount, invoiceNumber) is not { } payload)
        {
            return null;
        }

        using var generator = new QRCodeGenerator();
        // The standard fixes error correction level M and UTF-8.
        using var data = generator.CreateQrCode(Encoding.UTF8.GetBytes(payload), QRCodeGenerator.ECCLevel.M);
        using var png = new PngByteQRCode(data);
        // In colour, because PDFsharp reads no one-bit greyscale PNG.
        return png.GetGraphic(8, [0, 0, 0], [255, 255, 255], drawQuietZones: false);
    }

    internal static string? Payload(string accountHolder, string? iban, string? bic, decimal amount, string invoiceNumber)
    {
        if (string.IsNullOrWhiteSpace(iban) || amount < 0.01m)
        {
            return null;
        }

        return string.Join('\n',
            "BCD",
            "002",
            "1",
            "SCT",
            Compact(bic),
            accountHolder.Length > MaxNameLength ? accountHolder[..MaxNameLength] : accountHolder,
            Compact(iban),
            "EUR" + amount.ToString("0.00", CultureInfo.InvariantCulture),
            string.Empty,
            string.Empty,
            invoiceNumber);
    }

    private static string Compact(string? value) =>
        string.Concat((value ?? string.Empty).Where(character => !char.IsWhiteSpace(character))).ToUpperInvariant();
}
