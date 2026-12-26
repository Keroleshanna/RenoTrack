namespace RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;

/// <summary>
/// Removes a picture from the notebook, file and all. A visit it was taken over into keeps its own copy.
/// </summary>
/// <param name="RequestingInspectorId">Null only for an Admin (D88).</param>
public sealed record RemoveNotebookPhotoCommand(int LeadId, int PhotoId, int? RequestingInspectorId);
