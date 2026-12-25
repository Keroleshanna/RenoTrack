using FluentValidation;
using Microsoft.Extensions.Logging;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Queries.GetInspectionPhotos;

/// <summary>The small picture of one photo, for the gallery's grid (<b>D144</b>). Same scope as the photo itself.</summary>
public sealed record GetInspectionPhotoThumbnailQuery(int InspectionId, int PhotoId, int? RequestingInspectorId);

public sealed class GetInspectionPhotoThumbnailQueryValidator : AbstractValidator<GetInspectionPhotoThumbnailQuery>
{
    public GetInspectionPhotoThumbnailQueryValidator()
    {
        RuleFor(q => q.InspectionId).GreaterThan(0);
        RuleFor(q => q.PhotoId).GreaterThan(0);
    }
}

/// <remarks>
/// <para>
/// <b>Made on first view and kept beside the originals</b>, so photos uploaded before this existed get one
/// too, without a migration or a batch job. A thumbnail is derived data: it is not recorded in the
/// database, may be deleted at any time, and is simply made again. The original is evidence (BR-10) and
/// is only ever read here.
/// </para>
/// <para>
/// <b>Without a thumbnail the original is served.</b> A picture that cannot be scaled, or a full disk,
/// must cost speed and not the photo.
/// </para>
/// </remarks>
public sealed class GetInspectionPhotoThumbnailQueryHandler(
    IValidator<GetInspectionPhotoThumbnailQuery> validator,
    IInspectionQueries inspectionQueries,
    IFileStorage fileStorage,
    IPhotoThumbnailer thumbnailer,
    ILogger<GetInspectionPhotoThumbnailQueryHandler> logger)
    : IQueryHandler<GetInspectionPhotoThumbnailQuery, InspectionPhotoFile>
{
    public async Task<InspectionPhotoFile> HandleAsync(
        GetInspectionPhotoThumbnailQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var fileUrl = await inspectionQueries.GetPhotoFileUrlAsync(
                query.InspectionId,
                query.PhotoId,
                query.RequestingInspectorId,
                cancellationToken)
            ?? throw new NotFoundException(nameof(InspectionPhoto), query.PhotoId);

        var thumbnailUrl = $"thumbnails/{Path.ChangeExtension(fileUrl, ".jpg")}";

        try
        {
            return new InspectionPhotoFile(
                await fileStorage.OpenReadAsync(thumbnailUrl, cancellationToken), "image/jpeg");
        }
        catch (IOException)
        {
            // Not made yet, or being written by another request at this moment.
        }

        byte[]? thumbnail;
        await using (var original = await OpenOriginalAsync(fileUrl, query.PhotoId, cancellationToken))
        {
            thumbnail = await thumbnailer.CreateAsync(original, cancellationToken);
        }

        if (thumbnail is null)
        {
            return new InspectionPhotoFile(
                await OpenOriginalAsync(fileUrl, query.PhotoId, cancellationToken),
                PhotoContentType.Of(fileUrl));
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
                "The thumbnail of photo {PhotoId} was not stored ({Reason}).", query.PhotoId, exception.GetType().Name);
        }

        return new InspectionPhotoFile(new MemoryStream(thumbnail), "image/jpeg");
    }

    private async Task<Stream> OpenOriginalAsync(string fileUrl, int photoId, CancellationToken cancellationToken)
    {
        try
        {
            return await fileStorage.OpenReadAsync(fileUrl, cancellationToken);
        }
        catch (FileNotFoundException)
        {
            throw new NotFoundException(nameof(InspectionPhoto), photoId);
        }
    }
}
