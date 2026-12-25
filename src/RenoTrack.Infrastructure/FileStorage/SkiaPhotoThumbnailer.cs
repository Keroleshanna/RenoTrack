using RenoTrack.Application.Common.Interfaces;
using SkiaSharp;

namespace RenoTrack.Infrastructure.FileStorage;

/// <summary>Scales a stored photo down with SkiaSharp (<b>D144</b>).</summary>
/// <remarks>
/// <para>
/// <b>The size is read before a pixel is decoded.</b> A few kilobytes can claim to be a picture of a
/// billion pixels, so anything above <see cref="MaxPixels"/> is refused from its header alone. At most
/// two pictures are decoded at once, whatever the number of galleries being opened.
/// </para>
/// <para>
/// The orientation a phone writes into the file is applied, because the new file carries no metadata.
/// That also means a thumbnail never holds the place where the photo was taken.
/// </para>
/// </remarks>
public sealed class SkiaPhotoThumbnailer : IPhotoThumbnailer
{
    /// <summary>A grid tile is at most about 200 px wide, on screens with up to three pixels per px.</summary>
    internal const int LongestSide = 480;

    /// <summary>Above every phone's default picture size.</summary>
    internal const long MaxPixels = 64_000_000;

    private const int JpegQuality = 78;

    private static readonly SemaphoreSlim Decoding = new(2, 2);

    public async Task<byte[]?> CreateAsync(Stream original, CancellationToken cancellationToken)
    {
        await Decoding.WaitAsync(cancellationToken);
        try
        {
            using var buffer = new MemoryStream();
            await original.CopyToAsync(buffer, cancellationToken);
            return await Task.Run(() => Create(buffer.ToArray()), cancellationToken);
        }
        finally
        {
            Decoding.Release();
        }
    }

    private static byte[]? Create(byte[] file)
    {
        using var data = SKData.CreateCopy(file);
        using var codec = SKCodec.Create(data);
        if (codec is null || (long)codec.Info.Width * codec.Info.Height > MaxPixels)
        {
            return null;
        }

        var scale = Math.Min(1f, LongestSide / (float)Math.Max(codec.Info.Width, codec.Info.Height));

        // A JPEG can be decoded at a half, a quarter or an eighth of its size, which saves most of the
        // memory. Other formats answer with their full size.
        var decodeSize = codec.GetScaledDimensions(scale);
        var info = new SKImageInfo(
            decodeSize.Width, decodeSize.Height, SKColorType.Rgba8888, SKAlphaType.Premul, SKColorSpace.CreateSrgb());

        using var decoded = new SKBitmap(info);
        if (codec.GetPixels(info, decoded.GetPixels()) != SKCodecResult.Success)
        {
            return null;
        }

        var width = Math.Max(1, (int)MathF.Round(codec.Info.Width * scale));
        var height = Math.Max(1, (int)MathF.Round(codec.Info.Height * scale));
        var swaps = codec.EncodedOrigin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop
            or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;

        using var upright = new SKBitmap(new SKImageInfo(
            swaps ? height : width, swaps ? width : height, SKColorType.Rgba8888, SKAlphaType.Opaque));
        using (var canvas = new SKCanvas(upright))
        {
            // JPEG has no transparency; a transparent PNG would otherwise turn black.
            canvas.Clear(SKColors.White);
            canvas.SetMatrix(OriginMatrix(codec.EncodedOrigin, width, height));
            using var image = SKImage.FromBitmap(decoded);
            canvas.DrawImage(
                image,
                new SKRect(0, 0, width, height),
                new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        }

        using var pixels = upright.PeekPixels();
        using var jpeg = pixels.Encode(new SKJpegEncoderOptions(
            JpegQuality, SKJpegEncoderDownsample.Downsample420, SKJpegEncoderAlphaOption.Ignore));
        return jpeg?.ToArray();
    }

    // Where each stored pixel belongs in the upright picture, for a stored size of w by h.
    private static SKMatrix OriginMatrix(SKEncodedOrigin origin, int w, int h) => origin switch
    {
        SKEncodedOrigin.TopRight => new SKMatrix(-1, 0, w, 0, 1, 0, 0, 0, 1),
        SKEncodedOrigin.BottomRight => new SKMatrix(-1, 0, w, 0, -1, h, 0, 0, 1),
        SKEncodedOrigin.BottomLeft => new SKMatrix(1, 0, 0, 0, -1, h, 0, 0, 1),
        SKEncodedOrigin.LeftTop => new SKMatrix(0, 1, 0, 1, 0, 0, 0, 0, 1),
        SKEncodedOrigin.RightTop => new SKMatrix(0, -1, h, 1, 0, 0, 0, 0, 1),
        SKEncodedOrigin.RightBottom => new SKMatrix(0, -1, h, -1, 0, w, 0, 0, 1),
        SKEncodedOrigin.LeftBottom => new SKMatrix(0, 1, 0, -1, 0, w, 0, 0, 1),
        _ => SKMatrix.Identity,
    };
}
