using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Dashboard;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>A fixed number of aggregate statements, whatever the size of the tables. See <see cref="IDashboardQueries"/>.</summary>
public sealed class DashboardQueries(RenoTrackDbContext dbContext) : IDashboardQueries
{
    public async Task<DashboardWorkload> GetWorkloadAsync(
        int? inspectorId,
        DateTime today,
        DateTime unansweredSince,
        CancellationToken cancellationToken)
    {
        var leads = dbContext.Leads.AsNoTracking();
        var angebote = dbContext.Angebote.AsNoTracking();
        var visits = dbContext.Inspections.AsNoTracking();
        var projects = dbContext.Projects.AsNoTracking();

        if (inspectorId.HasValue)
        {
            leads = leads.Where(l => l.AssignedInspectorId == inspectorId.Value);
            angebote = angebote.Where(a => a.CreatedByInspectorId == inspectorId.Value);
            visits = visits.Where(i => i.InspectorId == inspectorId.Value);
            projects = projects.AssignedTo(inspectorId.Value, dbContext);
        }

        var leadCounts = await leads
            .GroupBy(l => l.Status)
            .Select(group => new { group.Key, Count = group.Count() })
            .ToDictionaryAsync(row => row.Key, row => row.Count, cancellationToken);

        var angebotCounts = await angebote
            .GroupBy(a => a.Status)
            .Select(group => new { group.Key, Count = group.Count() })
            .ToDictionaryAsync(row => row.Key, row => row.Count, cancellationToken);

        var inReview = await TotalAsync(
            angebote.Where(a => a.Status == AngebotStatus.InReview), cancellationToken);
        var awaitingDecision = await TotalAsync(
            angebote.Where(a => a.Status == AngebotStatus.Sent), cancellationToken);
        var followUpDue = await TotalAsync(
            angebote.Where(a => a.Status == AngebotStatus.Sent && a.SentAt < unansweredSince),
            cancellationToken);

        // The same rule as InspectionQueries.GetOpenBeforeAsync, which is the list this figure opens.
        var overdueVisits = await visits
            .Where(i => i.CompletedAt == null && i.ScheduledAt < today)
            .CountAsync(
                i => !dbContext.Leads.Any(l => l.Id == i.LeadId && l.Status == LeadStatus.Disqualified),
                cancellationToken);

        var activeProjects = await projects
            .CountAsync(p => p.Status == ProjectStatus.Active, cancellationToken);

        return new DashboardWorkload(
            leadCounts,
            inReview,
            awaitingDecision,
            followUpDue,
            angebotCounts.GetValueOrDefault(AngebotStatus.Draft),
            angebotCounts.GetValueOrDefault(AngebotStatus.ChangesRequested),
            overdueVisits,
            activeProjects);
    }

    public Task<AngebotTotalDto> GetAwaitingProjectAsync(CancellationToken cancellationToken) =>
        TotalAsync(
            dbContext.Angebote
                .AsNoTracking()
                .Where(a => a.Status == AngebotStatus.CustomerApproved
                    && !dbContext.Projects.Any(project => project.AngebotId == a.Id)),
            cancellationToken);

    // EF.Property for the reason InvoiceQueries.TotalAsync records.
    private static async Task<AngebotTotalDto> TotalAsync(
        IQueryable<Angebot> source,
        CancellationToken cancellationToken) => new(
            await source.CountAsync(cancellationToken),
            await source.SumAsync(
                a => (decimal?)EF.Property<decimal>(a, nameof(Angebot.GrossTotal)),
                cancellationToken) ?? 0m);
}
