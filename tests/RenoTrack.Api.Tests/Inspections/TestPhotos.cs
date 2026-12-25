using System.Net.Http.Headers;

namespace RenoTrack.Api.Tests.Inspections;

/// <summary>Files that begin the way real pictures do; the upload reads the content, not the name (D126).</summary>
internal static class TestPhotos
{
    public static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, .. "jpeg-bytes"u8];

    public static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, .. "png-bytes"u8];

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
