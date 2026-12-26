using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Queries.GetInspectionPhotos;

// -------------------------------------------------------------------------------------------------
// The gallery: which photos an Inspection has
// -------------------------------------------------------------------------------------------------

/// <summary>
/// The photos of one Inspection, for the gallery on its page. Admin sees every Inspection's photos;
/// an Inspector only those of their own visits — the same scope as the Inspection itself.
/// </summary>
public sealed record GetInspectionPhotosQuery(int InspectionId, int? RequestingInspectorId);

public sealed class GetInspectionPhotosQueryValidator : AbstractValidator<GetInspectionPhotosQuery>
{
    public GetInspectionPhotosQueryValidator()
    {
        RuleFor(q => q.InspectionId).GreaterThan(0);
    }
}

public sealed class GetInspectionPhotosQueryHandler(
    IValidator<GetInspectionPhotosQuery> validator,
    IInspectionQueries inspectionQueries)
    : IQueryHandler<GetInspectionPhotosQuery, IReadOnlyList<InspectionPhotoDto>>
{
    public async Task<IReadOnlyList<InspectionPhotoDto>> HandleAsync(
        GetInspectionPhotosQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        // Out of scope reads as missing (404), exactly like the Inspection itself: an Inspector
        // learns nothing about visits that are not theirs.
        return await inspectionQueries.GetPhotosAsync(query.InspectionId, query.RequestingInspectorId, cancellationToken)
            ?? throw new NotFoundException(nameof(Inspection), query.InspectionId);
    }
}

// -------------------------------------------------------------------------------------------------
// One photo's picture
// -------------------------------------------------------------------------------------------------

public sealed record GetInspectionPhotoFileQuery(int InspectionId, int PhotoId, int? RequestingInspectorId);

public sealed class GetInspectionPhotoFileQueryValidator : AbstractValidator<GetInspectionPhotoFileQuery>
{
    public GetInspectionPhotoFileQueryValidator()
    {
        RuleFor(q => q.InspectionId).GreaterThan(0);
        RuleFor(q => q.PhotoId).GreaterThan(0);
    }
}

public sealed class GetInspectionPhotoFileQueryHandler(
    IValidator<GetInspectionPhotoFileQuery> validator,
    IInspectionQueries inspectionQueries,
    StoredPhotoReader photos) : IQueryHandler<GetInspectionPhotoFileQuery, PhotoFile>
{
    public async Task<PhotoFile> HandleAsync(
        GetInspectionPhotoFileQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var fileUrl = await inspectionQueries.GetPhotoFileUrlAsync(
                query.InspectionId,
                query.PhotoId,
                query.RequestingInspectorId,
                cancellationToken)
            ?? throw new NotFoundException(nameof(InspectionPhoto), query.PhotoId);

        return await photos.OpenAsync(fileUrl, nameof(InspectionPhoto), query.PhotoId, cancellationToken);
    }
}
