namespace RenoTrack.Application.Tests.Fakes;

/// <summary>Streams that begin the way real picture files do; the upload reads the content (D126).</summary>
internal static class TestPhotos
{
    public static MemoryStream Jpeg() => new([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4]);

    public static MemoryStream Png() => new([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13]);

    public static MemoryStream WebP() => new([.. "RIFF"u8, 1, 2, 3, 4, .. "WEBP"u8]);
}
