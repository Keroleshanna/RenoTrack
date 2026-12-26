namespace RenoTrack.Application.Inspections.Commands.AddPhotosFromNotebook;

/// <summary>
/// Takes chosen pictures of the Lead's notebook over into the visit (<b>D157</b>).
/// </summary>
/// <remarks>
/// <b>Copied, not moved or shared.</b> A visit's photos are evidence and stay as they are once it is
/// complete (BR-10); the notebook's may be removed at any time. Each needs a file of its own.
/// </remarks>
public sealed record AddPhotosFromNotebookCommand(
    int InspectionId,
    IReadOnlyList<int> NotebookPhotoIds,
    int AddedByInspectorId);
