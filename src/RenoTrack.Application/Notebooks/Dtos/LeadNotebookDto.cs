using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Dtos;

/// <param name="Version">Sent back with the next save. 0 while nothing has been written.</param>
public sealed record LeadNotebookDto(
    string Text,
    int Version,
    DateTime? UpdatedAt,
    IReadOnlyList<NotebookPhotoDto> Photos);

public sealed record NotebookPhotoDto(int Id, string? Caption, DateTime UploadedAt);

public static class LeadNotebookMappingExtensions
{
    public static LeadNotebookDto ToDto(this LeadNotebook notebook) => new(
        notebook.Text,
        notebook.Version,
        notebook.UpdatedAt,
        [.. notebook.Photos.OrderBy(p => p.UploadedAt).ThenBy(p => p.Id).Select(ToDto)]);

    public static NotebookPhotoDto ToDto(this NotebookPhoto photo) => new(photo.Id, photo.Caption, photo.UploadedAt);
}
