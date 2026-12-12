namespace RenoTrack.Application.Inspections.Dtos;

/// <summary>
/// One photo in an Inspection's gallery. No <c>FileUrl</c>: where a file is stored is the server's
/// business; the client asks for the picture by its id.
/// </summary>
public sealed record InspectionPhotoDto(int Id, string? Caption, DateTime UploadedAt);
