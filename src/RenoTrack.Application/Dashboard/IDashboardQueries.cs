using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Dashboard;

/// <summary>Counts and sums over whole tables, computed in SQL and never by loading rows (D36, D129).</summary>
public interface IDashboardQueries
{
    /// <param name="inspectorId">
    /// <c>null</c> for an Admin. Otherwise Leads, Angebote and visits are the Inspector's own; Projects are
    /// not scoped, because PermissionMatrix.md §5 lets an Inspector read them all.
    /// </param>
    /// <param name="today">The calendar date in Germany (D124).</param>
    /// <param name="unansweredSince">An Angebot sent before this instant is due for a follow-up (D130).</param>
    Task<DashboardWorkload> GetWorkloadAsync(
        int? inspectorId,
        DateTime today,
        DateTime unansweredSince,
        CancellationToken cancellationToken);

    /// <summary>Accepted Angebote that no Project was created from yet.</summary>
    Task<AngebotTotalDto> GetAwaitingProjectAsync(CancellationToken cancellationToken);
}
