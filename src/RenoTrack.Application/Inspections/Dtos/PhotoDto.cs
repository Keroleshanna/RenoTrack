using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Dtos;

/// <summary>The photo just stored. Its storage key stays on the server, like an invoice's (D113).</summary>
public sealed record PhotoDto(int Id, string? Caption, DateTime UploadedAt);

public static class PhotoMappingExtensions
{
    public static PhotoDto ToDto(this InspectionPhoto photo) => new(photo.Id, photo.Caption, photo.UploadedAt);
}
