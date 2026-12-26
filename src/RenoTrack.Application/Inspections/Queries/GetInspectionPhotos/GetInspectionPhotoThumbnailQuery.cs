using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Photos;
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
    StoredPhotoReader photos)
    : IQueryHandler<GetInspectionPhotoThumbnailQuery, PhotoFile>
{
    public async Task<PhotoFile> HandleAsync(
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

        return await photos.OpenThumbnailAsync(fileUrl, nameof(InspectionPhoto), query.PhotoId, cancellationToken);
    }
}
