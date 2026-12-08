namespace RenoTrack.Application.Inspections.Commands.RescheduleInspection;

/// <summary>Moves an open Inspection to another date and time (FR-2.3, D121). Admin <c>F</c>.</summary>
/// <param name="ExpectedScheduledAt">
/// The appointment the Admin was looking at. Without it, an Admin with an outdated screen could
/// silently undo a colleague's move.
/// </param>
/// <param name="RescheduledByAdminId">The acting Admin, from the JWT (D61).</param>
public sealed record RescheduleInspectionCommand(
    int InspectionId,
    DateTime ScheduledAt,
    DateTime ExpectedScheduledAt,
    int RescheduledByAdminId);
