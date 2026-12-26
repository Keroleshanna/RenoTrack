namespace RenoTrack.Application.Notebooks.Commands.SaveNotebookText;

/// <summary>
/// Stores the notebook's text as it stands. Sent by the page itself while someone is writing.
/// </summary>
/// <param name="ExpectedVersion">
/// The <c>Version</c> the caller last read (the D115 contract). Without it, a phone that comes back online
/// with an old text would silently replace what was written on another device since.
/// </param>
/// <param name="RequestingInspectorId">Null only for an Admin (D88).</param>
/// <remarks>Not audited: working notes, like the visit's own (CLAUDE.md §10).</remarks>
public sealed record SaveNotebookTextCommand(
    int LeadId,
    string Text,
    int ExpectedVersion,
    int? RequestingInspectorId);
