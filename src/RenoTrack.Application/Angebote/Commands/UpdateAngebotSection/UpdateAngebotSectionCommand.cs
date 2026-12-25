namespace RenoTrack.Application.Angebote.Commands.UpdateAngebotSection;

/// <summary>
/// Renames a section of an editable Angebot and puts it at a position (PermissionMatrix.md §3,
/// "Rename and reorder Sections — Admin F, Inspector S", <b>D131</b>).
/// </summary>
/// <param name="Position">Where the section stands in the document; the first is 1.</param>
/// <remarks>
/// <c>RequestingInspectorId</c> is the scope (<c>null</c> for an Admin) and <c>PerformedByUserId</c> the
/// actor (D88).
/// </remarks>
public sealed record UpdateAngebotSectionCommand(
    int AngebotId,
    int SectionId,
    string Title,
    int Position,
    int ExpectedVersion,
    int? RequestingInspectorId,
    int PerformedByUserId);
