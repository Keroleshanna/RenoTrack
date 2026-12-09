namespace RenoTrack.Api.Inspections.Dtos;

/// <summary>The Admin's request to move an appointment (FR-2.3, <b>D121</b>).</summary>
/// <param name="ScheduledAt">The new local wall-clock time, without a zone, as in scheduling.</param>
/// <param name="ExpectedScheduledAt">The appointment the Admin was looking at, exactly as it was read.</param>
public sealed record RescheduleInspectionRequest(DateTime ScheduledAt, DateTime ExpectedScheduledAt);
