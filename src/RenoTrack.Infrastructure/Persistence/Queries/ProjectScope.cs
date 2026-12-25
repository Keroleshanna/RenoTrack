using RenoTrack.Domain.Entities;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>
/// The Projects an Inspector may read: those whose Lead is assigned to them (<b>D150</b>). One predicate,
/// so the list, the search and the Cockpit's figure cannot disagree.
/// </summary>
internal static class ProjectScope
{
    public static IQueryable<Project> AssignedTo(
        this IQueryable<Project> projects,
        int inspectorId,
        RenoTrackDbContext dbContext) =>
        projects.Where(p => dbContext.Angebote.Any(a =>
            a.Id == p.AngebotId
            && dbContext.Leads.Any(l => l.Id == a.LeadId && l.AssignedInspectorId == inspectorId)));
}
