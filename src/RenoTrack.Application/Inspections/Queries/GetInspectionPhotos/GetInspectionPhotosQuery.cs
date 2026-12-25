using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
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

/// <summary>The stored picture of one photo, as a stream, with its content type.</summary>
public sealed record InspectionPhotoFile(Stream Content, string ContentType);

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
    IFileStorage fileStorage) : IQueryHandler<GetInspectionPhotoFileQuery, InspectionPhotoFile>
{
    public async Task<InspectionPhotoFile> HandleAsync(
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

        try
        {
            var content = await fileStorage.OpenReadAsync(fileUrl, cancellationToken);
            return new InspectionPhotoFile(content, PhotoContentType.Of(fileUrl));
        }
        catch (FileNotFoundException)
        {
            // The row survived but the file did not (e.g. a restored database without its files).
            throw new NotFoundException(nameof(InspectionPhoto), query.PhotoId);
        }
    }
}

internal static class PhotoContentType
{
    // Uploads are JPEG, PNG or WebP since D126. Photos stored before that kept whatever extension they
    // came with, so the other picture types stay listed; anything unknown is a plain download, never
    // rendered.
    public static string Of(string fileUrl) =>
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
