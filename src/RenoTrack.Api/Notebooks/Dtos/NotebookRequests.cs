namespace RenoTrack.Api.Notebooks.Dtos;

/// <param name="ExpectedVersion">The <c>version</c> of the notebook the text was written on.</param>
public sealed record SaveNotebookTextRequest(string Text, int ExpectedVersion);

/// <summary>Multipart payload of one notebook picture.</summary>
public sealed record AddNotebookPhotoRequest(IFormFile File, string? Caption);
