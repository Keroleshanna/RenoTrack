namespace RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;

/// <summary>Adds one picture to a Lead's notebook. The content decides what it is (D126).</summary>
/// <param name="RequestingInspectorId">Null only for an Admin (D88).</param>
public sealed record AddNotebookPhotoCommand(
    int LeadId,
    Stream FileContent,
    string? Caption,
    int? RequestingInspectorId);
