using RenoTrack.Infrastructure.FileStorage;
using SkiaSharp;

namespace RenoTrack.Infrastructure.Tests.FileStorage;

/// <summary>What the gallery's small pictures look like (D144). No database.</summary>
public sealed class SkiaPhotoThumbnailerTests
{
    private readonly SkiaPhotoThumbnailer _thumbnailer = new();

    [Theory]
    [InlineData(4000, 3000, 480, 360)]
    [InlineData(3000, 4000, 360, 480)]
    [InlineData(300, 200, 300, 200)] // never enlarged
    [InlineData(5000, 3, 480, 1)]
    public async Task Fits_the_longest_side_and_keeps_the_shape(int width, int height, int expectedWidth, int expectedHeight)
    {
        using var thumbnail = await CreateAsync(Encode(width, height, SKEncodedImageFormat.Jpeg));

        Assert.Equal((expectedWidth, expectedHeight), (thumbnail.Width, thumbnail.Height));
    }

    [Theory]
    [InlineData(SKEncodedImageFormat.Png)]
    [InlineData(SKEncodedImageFormat.Webp)]
    public async Task Reads_every_accepted_format_and_answers_with_a_jpeg(SKEncodedImageFormat format)
    {
        var bytes = await _thumbnailer.CreateAsync(new MemoryStream(Encode(1000, 500, format)), CancellationToken.None);

        Assert.NotNull(bytes);
        Assert.Equal([0xFF, 0xD8, 0xFF], bytes[..3]);
    }

    /// <summary>
    /// A phone held upright stores the picture lying down and a note saying so. The left half is red, so
    /// after turning it a quarter clockwise the red half is on top.
    /// </summary>
    [Fact]
    public async Task Turns_a_phone_picture_upright()
    {
        using var thumbnail = await CreateAsync(WithOrientation(Encode(800, 400, SKEncodedImageFormat.Jpeg), 6));

        Assert.Equal((240, 480), (thumbnail.Width, thumbnail.Height));
        Assert.True(IsRed(thumbnail.GetPixel(120, 60)));
        Assert.False(IsRed(thumbnail.GetPixel(120, 420)));
    }

    /// <summary>Orientation is applied and then gone, and with it any position a phone recorded.</summary>
    [Fact]
    public async Task Carries_no_metadata()
    {
        var bytes = await _thumbnailer.CreateAsync(
            new MemoryStream(WithOrientation(Encode(800, 400, SKEncodedImageFormat.Jpeg), 6)), CancellationToken.None);

        Assert.True(bytes.AsSpan().IndexOf("Exif"u8) < 0);
    }

    [Fact]
    public async Task Refuses_what_is_no_picture()
    {
        Assert.Null(await _thumbnailer.CreateAsync(new MemoryStream([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]), CancellationToken.None));
        Assert.Null(await _thumbnailer.CreateAsync(new MemoryStream(), CancellationToken.None));
    }

    /// <summary>
    /// A small PNG whose header claims 30,000 x 30,000 pixels: decoding it would take 3.6 GB. The header is
    /// valid, so only the size check can refuse it.
    /// </summary>
    [Fact]
    public async Task Refuses_a_picture_that_claims_to_be_enormous()
    {
        var png = Encode(10, 10, SKEncodedImageFormat.Png);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(png.AsSpan(16), 30_000);
        System.Buffers.Binary.BinaryPrimitives.WriteInt32BigEndian(png.AsSpan(20), 30_000);
        System.Buffers.Binary.BinaryPrimitives.WriteUInt32BigEndian(png.AsSpan(29), Crc32(png.AsSpan(12, 17)));

        using (var codec = SKCodec.Create(new MemoryStream(png)))
        {
            Assert.Equal(30_000, codec.Info.Width);
        }

        Assert.Null(await _thumbnailer.CreateAsync(new MemoryStream(png), CancellationToken.None));
    }

    private async Task<SKBitmap> CreateAsync(byte[] picture)
    {
        var bytes = await _thumbnailer.CreateAsync(new MemoryStream(picture), CancellationToken.None);
        Assert.NotNull(bytes);
        return SKBitmap.Decode(bytes);
    }

    private static bool IsRed(SKColor color) => color.Red > 200 && color.Blue < 80;

    private static byte[] Encode(int width, int height, SKEncodedImageFormat format)
    {
        using var surface = SKSurface.Create(new SKImageInfo(width, height));
        surface.Canvas.Clear(SKColors.Blue);
        using var red = new SKPaint { Color = SKColors.Red };
        surface.Canvas.DrawRect(0, 0, width / 2f, height, red);
        using var image = surface.Snapshot();
        using var data = image.Encode(format, 90);
        return data.ToArray();
    }

    // An EXIF block with nothing but the orientation, placed directly after the JPEG's first marker.
    private static byte[] WithOrientation(byte[] jpeg, byte orientation) =>
    [
        .. jpeg[..2],
        0xFF, 0xE1, 0x00, 0x22, .. "Exif"u8, 0, 0,
        .. "MM"u8, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0,
        .. jpeg[2..],
    ];

    private static uint Crc32(ReadOnlySpan<byte> data)
    {
        var crc = 0xFFFFFFFFu;
        foreach (var value in data)
        {
            crc ^= value;
            for (var bit = 0; bit < 8; bit++)
            {
                crc = (crc & 1) != 0 ? (crc >> 1) ^ 0xEDB88320u : crc >> 1;
            }
        }

        return ~crc;
    }
}
