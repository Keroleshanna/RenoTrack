using RenoTrack.Application.Leads.Dtos;

namespace RenoTrack.Application.Leads;

public interface ILeadTimelineQueries
{
    /// <summary>The Lead's history, newest first.</summary>
    /// <param name="requestingInspectorId">
    /// <c>null</c> for an Admin. An Inspector gets the Lead's own events, their own Angebote and the
    /// Project, and no Customer or Invoice events: PermissionMatrix.md §5 gives that role neither.
    /// </param>
    Task<IReadOnlyList<LeadTimelineEntryDto>> GetAsync(
        int leadId,
        int? requestingInspectorId,
        CancellationToken cancellationToken);
}
