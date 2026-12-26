using Microsoft.Extensions.Logging;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Common.Photos;

/// <summary>A stored picture, as a stream, with its content type.</summary>
public sealed record PhotoFile(Stream Content, string ContentType);

/// <summary>
/// Reads stored photos and their small previews, for the photos of a visit and of a notebook alike.
/// It checks no access: the caller has already decided that this photo may be seen.
/// </summary>
/// <remarks>
/// <para>
/// <b>A preview is made on first view and kept beside the originals</b> (<b>D144</b>), so a photo uploaded
/// before previews existed gets one too, without a migration or a batch job. It is derived data: it is not
/// recorded in the database, may be deleted at any time, and is simply made again. The original is only
/// ever read here.
/// </para>
/// <para>
/// <b>Without a preview the original is served.</b> A picture that cannot be scaled, or a full disk,
/// must cost speed and not the photo.
/// </para>
/// </remarks>
public sealed class StoredPhotoReader(
    IFileStorage fileStorage,
    IPhotoThumbnailer thumbnailer,
    ILogger<StoredPhotoReader> logger)
{
    /// <summary>Where the preview of the photo at <paramref name="fileUrl"/> is kept.</summary>
    public static string ThumbnailUrlOf(string fileUrl) => $"thumbnails/{Path.ChangeExtension(fileUrl, ".jpg")}";

    /// <exception cref="NotFoundException">The file is gone, although its row survived.</exception>
    public async Task<PhotoFile> OpenAsync(
        string fileUrl, string photoType, int photoId, CancellationToken cancellationToken) =>
        new(await OpenOriginalAsync(fileUrl, photoType, photoId, cancellationToken), ContentTypeOf(fileUrl));

    /// <inheritdoc cref="OpenAsync" />
    public async Task<PhotoFile> OpenThumbnailAsync(
        string fileUrl, string photoType, int photoId, CancellationToken cancellationToken)
    {
        var thumbnailUrl = ThumbnailUrlOf(fileUrl);

        try
        {
            return new PhotoFile(await fileStorage.OpenReadAsync(thumbnailUrl, cancellationToken), "image/jpeg");
        }
        catch (IOException)
        {
            // Not made yet, or being written by another request at this moment.
        }

        byte[]? thumbnail;
        await using (var original = await OpenOriginalAsync(fileUrl, photoType, photoId, cancellationToken))
        {
            thumbnail = await thumbnailer.CreateAsync(original, cancellationToken);
        }

        if (thumbnail is null)
        {
            return await OpenAsync(fileUrl, photoType, photoId, cancellationToken);
        }

        try
        {
            await fileStorage.SaveAsync(new MemoryStream(thumbnail), thumbnailUrl, cancellationToken);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            // Two people opening the same gallery at once both make it, and the second finds it there. A
            // full disk ends here too, and must not hide the photo.
            logger.LogInformation(
                "The thumbnail of {PhotoType} {PhotoId} was not stored ({Reason}).",
                photoType, photoId, exception.GetType().Name);
        }

        return new PhotoFile(new MemoryStream(thumbnail), "image/jpeg");
    }

    private async Task<Stream> OpenOriginalAsync(
        string fileUrl, string photoType, int photoId, CancellationToken cancellationToken)
    {
        try
        {
            return await fileStorage.OpenReadAsync(fileUrl, cancellationToken);
        }
        catch (FileNotFoundException)
        {
            // The row survived but the file did not (e.g. a restored database without its files).
            throw new NotFoundException(photoType, photoId);
        }
    }

    // Uploads are JPEG, PNG or WebP since D126. Photos stored before that kept whatever extension they
    // came with, so the other picture types stay listed; anything unknown is a plain download, never
    // rendered.
    private static string ContentTypeOf(string fileUrl) =>
        Path.GetExtension(fileUrl).ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => "image/jpeg",
            ".png" => "image/png",
            ".webp" => "image/webp",
            ".gif" => "image/gif",
            ".heic" => "image/heic",
            ".avif" => "image/avif",
            _ => "application/octet-stream",
        };
}
