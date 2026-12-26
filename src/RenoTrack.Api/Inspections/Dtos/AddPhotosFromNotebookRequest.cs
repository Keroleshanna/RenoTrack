namespace RenoTrack.Api.Inspections.Dtos;

/// <summary>Which pictures of the Lead's notebook the visit gets a copy of (<b>D157</b>).</summary>
public sealed record AddPhotosFromNotebookRequest(IReadOnlyList<int> PhotoIds);
