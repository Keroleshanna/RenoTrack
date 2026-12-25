using System.Net.Http.Headers;
using SkiaSharp;

namespace RenoTrack.Api.Tests.Inspections;

/// <summary>Files that begin the way real pictures do; the upload reads the content, not the name (D126).</summary>
internal static class TestPhotos
{
    public static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, .. "jpeg-bytes"u8];

    public static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. "png-bytes"u8];

    /// <summary>A picture that decodes, with enough detail to have a realistic size.</summary>
    public static byte[] RealJpeg(int width, int height)
    {
        using var surface = SKSurface.Create(new SKImageInfo(width, height));
        using var paint = new SKPaint();
        for (var x = 0; x < width; x += 20)
        {
            for (var y = 0; y < height; y += 20)
            {
                paint.Color = new SKColor((byte)(x * 7), (byte)(y * 5), (byte)(x + y));
                surface.Canvas.DrawRect(x, y, 20, 20, paint);
            }
        }

        using var image = surface.Snapshot();
        using var data = image.Encode(SKEncodedImageFormat.Jpeg, 90);
        return data.ToArray();
    }

    public static async Task<HttpResponseMessage> UploadAsync(
        HttpClient client,
        int inspectionId,
        byte[] content,
        string fileName = "photo.jpg",
        string? caption = null)
    {
        using var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(content);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        form.Add(file, "file", fileName);
        if (caption is not null)
        {
            form.Add(new StringContent(caption), "caption");
        }

        return await client.PostAsync($"/api/v1/inspections/{inspectionId}/photos", form);
    }
}
