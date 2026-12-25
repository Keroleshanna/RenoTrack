namespace RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;

/// <summary>
/// Which pictures an Inspection accepts, decided from the bytes (<b>D126</b>).
/// </summary>
/// <remarks>
/// <para>
/// <b>The name and the declared type are the caller's claim; the first bytes are the file.</b> The
/// stored extension comes from here, so an HTML page or a program renamed to <c>.jpg</c> is refused and
/// a caller's file name never reaches the storage key at all.
/// </para>
/// <para>
/// Only what every browser displays is accepted. A HEIC picture stored as evidence that nobody in the
/// office can open is worse than a refusal on site, where the Dashboard converts it before uploading.
/// </para>
/// </remarks>
public static class PhotoContent
{
    /// <summary>Generous for a phone picture, which the Dashboard scales down to about 1 MB first.</summary>
    public const long MaxBytes = 15 * 1024 * 1024;

    private const int HeaderLength = 12;

    /// <summary>
    /// The extension to store the picture under, or <see langword="null"/> when it is none of the accepted
    /// formats. Leaves the stream at its beginning.
    /// </summary>
    public static string? ExtensionOf(Stream content)
    {
        Span<byte> header = stackalloc byte[HeaderLength];

        content.Position = 0;
        var read = content.ReadAtLeast(header, HeaderLength, throwOnEndOfStream: false);
        content.Position = 0;
        header = header[..read];

        if (header.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]))
        {
            return ".jpg";
        }

        if (header.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
        {
            return ".png";
        }

        return header.StartsWith("RIFF"u8) && header.Length == HeaderLength && header[8..].SequenceEqual("WEBP"u8)
            ? ".webp"
            : null;
    }
}
