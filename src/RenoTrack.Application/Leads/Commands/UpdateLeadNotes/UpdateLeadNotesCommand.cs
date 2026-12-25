namespace RenoTrack.Application.Leads.Commands.UpdateLeadNotes;

/// <summary>
/// Replaces a Lead's notes (<c>PermissionMatrix.md</c> §1 "Edit Lead notes — Admin F, Inspector —",
/// FR-2.7, <b>D143</b>). <c>null</c> or blank clears them.
/// </summary>
/// <param name="PerformedByUserId">The acting Admin, from the JWT (D61).</param>
public sealed record UpdateLeadNotesCommand(int LeadId, string? Notes, int PerformedByUserId);
