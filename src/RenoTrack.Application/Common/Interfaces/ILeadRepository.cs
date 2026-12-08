using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Common.Interfaces;

/// <summary>
/// Write-side repository for the Lead aggregate (Architecture.md §5.1's read/write split).
/// </summary>
public interface ILeadRepository
{
    Task AddAsync(Lead lead, CancellationToken cancellationToken);

    /// <summary>Added for ScheduleInspectionCommand — the first use case that needs to load an existing Lead.</summary>
    Task<Lead?> GetByIdAsync(int id, CancellationToken cancellationToken);

    /// <summary>
    /// Makes the next commit fail as a lost race if the Lead's status has changed since it was read.
    /// For a use case that decides something from the Lead's status but writes only another
    /// aggregate: without this, the Lead's concurrency token is never compared (BR-16, D120).
    /// </summary>
    void RefuseCommitIfStatusChanged(Lead lead);
}
