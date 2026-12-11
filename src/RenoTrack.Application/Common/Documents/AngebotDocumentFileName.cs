namespace RenoTrack.Application.Common.Documents;

/// <summary>
/// The file name an Angebot PDF is delivered under: <c>Angebot-ANG-2026-00042.pdf</c>. Built only
/// from the company's own number, reduced to letters, digits and hyphens, so nothing a caller typed
/// can reach a <c>Content-Disposition</c> header — the same rule as <see cref="InvoiceDocumentFileName"/>.
/// </summary>
public static class AngebotDocumentFileName
{
    public static string For(string angebotNumber, bool isDraft)
    {
        ArgumentNullException.ThrowIfNull(angebotNumber);

        var safe = new string(angebotNumber
            .Trim()
            .Select(character => char.IsAsciiLetterOrDigit(character) || character == '-' ? character : '-')
            .ToArray());

        var name = safe.Length == 0 ? "Angebot" : $"Angebot-{safe}";
        return isDraft ? $"{name}-Entwurf.pdf" : $"{name}.pdf";
    }
}
