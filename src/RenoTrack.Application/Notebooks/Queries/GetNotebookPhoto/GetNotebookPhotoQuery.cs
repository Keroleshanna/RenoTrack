using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Queries.GetNotebookPhoto;

/// <summary>One picture of a notebook, in full or as the small preview for the grid.</summary>
public sealed record GetNotebookPhotoQuery(int LeadId, int PhotoId, bool Thumbnail, int? RequestingInspectorId);

public sealed class GetNotebookPhotoQueryHandler(
    NotebookAccess access,
    ILeadNotebookRepository notebookRepository,
    StoredPhotoReader photos) : IQueryHandler<GetNotebookPhotoQuery, PhotoFile>
{
    public async Task<PhotoFile> HandleAsync(GetNotebookPhotoQuery query, CancellationToken cancellationToken)
    {
        await access.EnsureAsync(query.LeadId, query.RequestingInspectorId, cancellationToken);

        var notebook = await notebookRepository.GetByLeadIdAsync(query.LeadId, cancellationToken);
        var fileUrl = notebook?.Photos.SingleOrDefault(p => p.Id == query.PhotoId)?.FileUrl
            ?? throw new NotFoundException(nameof(NotebookPhoto), query.PhotoId);

        return query.Thumbnail
            ? await photos.OpenThumbnailAsync(fileUrl, nameof(NotebookPhoto), query.PhotoId, cancellationToken)
            : await photos.OpenAsync(fileUrl, nameof(NotebookPhoto), query.PhotoId, cancellationToken);
    }
}
