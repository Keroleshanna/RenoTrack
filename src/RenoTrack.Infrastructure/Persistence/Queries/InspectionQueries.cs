using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Inspections;
using RenoTrack.Application.Inspections.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <inheritdoc />
/// <remarks>
/// The Lead's contact details are joined inside the projection — the aggregates still relate by id
/// only, which is exactly the latitude a read-side interface provides (D36). <c>Photos</c> is counted
/// rather than materialised: the count is what a schedule needs, and the storage keys are not
/// servable yet in any case.
/// </remarks>
public sealed class InspectionQueries(RenoTrackDbContext dbContext) : IInspectionQueries
{
    public async Task<InspectionDetailDto?> GetByIdAsync(
        int id,
        int? requestingInspectorId,
        CancellationToken cancellationToken) =>
        await Project(dbContext.Inspections.AsNoTracking().Where(i => i.Id == id), requestingInspectorId)
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<InspectionDetailDto>> GetScheduledAsync(
        DateTime from,
        DateTime to,
        int? requestingInspectorId,
        bool includeCompleted,
        CancellationToken cancellationToken)
    {
        // `to` is exclusive so a caller can ask for exactly one day without straddling midnight.
        var query = dbContext.Inspections
            .AsNoTracking()
            .Where(i => i.ScheduledAt >= from && i.ScheduledAt < to)

            // BR-16: nobody is going to an open visit of a disqualified Lead. A completed one is history.
            .Where(i => i.CompletedAt != null
                || !dbContext.Leads.Any(l => l.Id == i.LeadId && l.Status == LeadStatus.Disqualified));

        if (!includeCompleted)
        {
            query = query.Where(i => i.CompletedAt == null);
        }

        // Ordered on the ENTITY, before the projection — ordering the projected DTO instead puts the
        // sort after a join that already carries a correlated `Photos.Count`, and EF cannot translate
        // that shape. Earliest first, because a schedule is read in the order the day happens; Id
        // breaks ties, since two visits can share an appointment time.
        var ordered = query.OrderBy(i => i.ScheduledAt).ThenBy(i => i.Id);

        return await Project(ordered, requestingInspectorId).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<InspectionDetailDto>> GetOpenBeforeAsync(
        DateTime before,
        int? inspectorId,
        CancellationToken cancellationToken)
    {
        var open = dbContext.Inspections
            .AsNoTracking()
            .Where(i => i.CompletedAt == null && i.ScheduledAt < before)
            .Where(i => !dbContext.Leads.Any(l => l.Id == i.LeadId && l.Status == LeadStatus.Disqualified))
            .OrderBy(i => i.ScheduledAt)
            .ThenBy(i => i.Id);

        return await Project(open, inspectorId).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<InspectionDetailDto>> GetForLeadAsync(
        int leadId,
        int? requestingInspectorId,
        CancellationToken cancellationToken)
    {
        var visits = dbContext.Inspections
            .AsNoTracking()
            .Where(i => i.LeadId == leadId)
            .OrderByDescending(i => i.ScheduledAt)
            .ThenByDescending(i => i.Id);

        return await Project(visits, requestingInspectorId).ToListAsync(cancellationToken);
    }

    /// <summary>
    /// The shared projection, so the single read and the schedule can never disagree about what an
    /// Inspection looks like.
    /// </summary>
    public async Task<IReadOnlyList<InspectionPhotoDto>?> GetPhotosAsync(
        int inspectionId,
        int? requestingInspectorId,
        CancellationToken cancellationToken)
    {
        var inspection = Scoped(inspectionId, requestingInspectorId);

        if (!await inspection.AnyAsync(cancellationToken))
        {
            return null;
        }

        return await inspection
            .SelectMany(i => i.Photos)
            .OrderBy(p => p.UploadedAt)
            .ThenBy(p => p.Id)
            .Select(p => new InspectionPhotoDto(p.Id, p.Caption, p.UploadedAt))
            .ToListAsync(cancellationToken);
    }

    public async Task<string?> GetPhotoFileUrlAsync(
        int inspectionId,
        int photoId,
        int? requestingInspectorId,
        CancellationToken cancellationToken) =>
        await Scoped(inspectionId, requestingInspectorId)
            .SelectMany(i => i.Photos)
            .Where(p => p.Id == photoId)
            .Select(p => p.FileUrl)
            .SingleOrDefaultAsync(cancellationToken);

    // Same rule as Project below: Admin (null) sees every Inspection, an Inspector only their own.
    private IQueryable<Domain.Entities.Inspection> Scoped(int inspectionId, int? requestingInspectorId)
    {
        var source = dbContext.Inspections.AsNoTracking().Where(i => i.Id == inspectionId);
        return requestingInspectorId.HasValue
            ? source.Where(i => i.InspectorId == requestingInspectorId.Value)
            : source;
    }

    private IQueryable<InspectionDetailDto> Project(
        IQueryable<Domain.Entities.Inspection> source,
        int? requestingInspectorId)
    {
        // Null means Admin — "F" in PermissionMatrix.md §2, so no restriction. An Inspector is "S"
        // and sees only their own assignments, enforced in SQL rather than after loading.
        if (requestingInspectorId.HasValue)
        {
            source = source.Where(i => i.InspectorId == requestingInspectorId.Value);
        }

        return source.Join(
            dbContext.Leads.AsNoTracking(),
            inspection => inspection.LeadId,
            lead => lead.Id,
            (inspection, lead) => new InspectionDetailDto(
                inspection.Id,
                inspection.LeadId,
                lead.Name,
                lead.Address,
                lead.Phone,
                inspection.ScheduledAt,
                inspection.InspectorId,
                dbContext.Users.Where(u => u.Id == inspection.InspectorId).Select(u => u.Name).Single(),
                inspection.Notes,
                inspection.CompletedAt,

                // Counted in SQL, never materialised — see the class note.
                inspection.Photos.Count,
                lead.Status));
    }
}
