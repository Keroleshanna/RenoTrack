namespace RenoTrack.Domain.Entities;

/// <summary>A picture in a <see cref="LeadNotebook"/>. Only reachable through it.</summary>
/// <remarks>
/// <b>Not evidence.</b> The photos BR-10 protects are the visit's (<see cref="InspectionPhoto"/>). This one
/// is working material and may be removed again; a visit that uses it gets a copy of its own.
/// </remarks>
public sealed class NotebookPhoto
{
    public const int MaxCaptionLength = InspectionPhoto.MaxCaptionLength;

    public int Id { get; private set; }
    public string FileUrl { get; private set; }
    public string? Caption { get; private set; }
    public DateTime UploadedAt { get; private set; }

    internal NotebookPhoto(string fileUrl, string? caption, DateTime uploadedAt)
    {
        FileUrl = fileUrl;
        Caption = caption;
        UploadedAt = uploadedAt;
    }
}
