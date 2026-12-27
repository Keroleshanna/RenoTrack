using System.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Persistence;
using RenoTrack.Infrastructure.Persistence.Entities;

namespace RenoTrack.Infrastructure.Retention;

/// <summary>
/// Erases every enquiry whose time is up, with everything that hangs on it (BR-17, <b>D165</b>):
/// visits, notebook, photos and their previews, Angebote with their review comments and customer links, the
/// record of emails sent, and the activity trail. One anonymous audit entry stays.
/// </summary>
/// <remarks>
/// <para>
/// <b>The Lead decides whether it is due</b> (<see cref="Lead.ErasureDueAt"/>); this class only carries it
/// out. Every foreign key to a Lead or an Angebot is <c>Restrict</c>, so if a Customer or a Project did
/// exist, the database would refuse and nothing would be lost.
/// </para>
/// <para>
/// <b>Rows first, files second, commit last.</b> Once the rows are deleted inside the open transaction,
/// nobody can revive the enquiry any more, so no photo is removed from one that lives on. A file that
/// cannot be deleted rolls the rows back, and the next run repeats both. The other order, files after the
/// commit, would leave photos nobody can find again if the process died in between.
/// </para>
/// <para>
/// <b>Serializable,</b> so a photo uploaded at this very moment waits, and is then refused, instead of
/// being removed by the cascade while its file stays behind.
/// </para>
/// </remarks>
public sealed class LeadErasureService(
    IServiceScopeFactory scopeFactory,
    TimeProvider timeProvider,
    ILogger<LeadErasureService> logger)
{
    /// <returns>How many enquiries were erased.</returns>
    public async Task<int> EraseDueAsync(CancellationToken cancellationToken)
    {
        var now = timeProvider.GetUtcNow().UtcDateTime;
        List<int> closed;

        await using (var scope = scopeFactory.CreateAsyncScope())
        {
            closed = await scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>().Leads
                .Where(lead => lead.Status == LeadStatus.Lost || lead.Status == LeadStatus.Disqualified)
                .OrderBy(lead => lead.Id)
                .Select(lead => lead.Id)
                .ToListAsync(cancellationToken);
        }

        var erased = 0;

        foreach (var leadId in closed)
        {
            try
            {
                // A scope each: what a failed attempt leaves tracked must not reach the next one (D55).
                await using var scope = scopeFactory.CreateAsyncScope();
                if (await EraseIfDueAsync(scope.ServiceProvider, leadId, now, cancellationToken))
                {
                    erased++;
                    logger.LogInformation("Lead {LeadId} was erased after its retention period.", leadId);
                }
            }
            catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
            {
                // One enquiry that cannot be erased must not keep the others.
                logger.LogError(exception, "Lead {LeadId} could not be erased.", leadId);
            }
        }

        return erased;
    }

    private static async Task<bool> EraseIfDueAsync(
        IServiceProvider services, int leadId, DateTime now, CancellationToken cancellationToken)
    {
        var db = services.GetRequiredService<RenoTrackDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);

        var lead = await db.Leads.SingleOrDefaultAsync(l => l.Id == leadId, cancellationToken);
        if (lead is null)
        {
            return false;
        }

        var rejectedAt = await db.Angebote
            .Where(a => a.LeadId == leadId && a.Status == AngebotStatus.CustomerRejected)
            .MaxAsync(a => a.DecisionAt, cancellationToken);
        if (lead.ErasureDueAt(rejectedAt) is not { } dueAt || dueAt > now)
        {
            return false;
        }

        var angebote = await db.Angebote
            .Include(a => a.Sections).ThenInclude(s => s.Items)
            .Where(a => a.LeadId == leadId)
            .ToListAsync(cancellationToken);
        var inspections = await db.Inspections.Include(i => i.Photos)
            .Where(i => i.LeadId == leadId)
            .ToListAsync(cancellationToken);
        var notebooks = await db.LeadNotebooks.Include(n => n.Photos)
            .Where(n => n.LeadId == leadId)
            .ToListAsync(cancellationToken);

        // Read before the rows go: EF empties the collections of a removed aggregate.
        List<string> files =
        [
            .. inspections.SelectMany(i => i.Photos).Select(p => p.FileUrl),
            .. notebooks.SelectMany(n => n.Photos).Select(p => p.FileUrl),
        ];

        // These name the enquiry by id alone, or are aggregates of their own, so no cascade reaches them.
        var angebotIds = angebote.Select(a => a.Id).ToList();
        await db.AngebotReviewComments
            .Where(c => angebotIds.Contains(c.AngebotId))
            .ExecuteDeleteAsync(cancellationToken);
        await db.TokenLinks
            .Where(t => t.EntityType == TokenLinkEntityType.Angebot && angebotIds.Contains(t.EntityId))
            .ExecuteDeleteAsync(cancellationToken);
        await db.NotificationDeliveries
            .Where(d => (d.EntityType == nameof(Lead) && d.EntityId == leadId)
                || (d.EntityType == nameof(Angebot) && angebotIds.Contains(d.EntityId)))
            .ExecuteDeleteAsync(cancellationToken);
        await db.AuditLogs
            .Where(log => (log.EntityType == nameof(Lead) && log.EntityId == leadId)
                || (log.EntityType == nameof(Angebot) && angebotIds.Contains(log.EntityId)))
            .ExecuteDeleteAsync(cancellationToken);

        db.RemoveRange(angebote);
        db.RemoveRange(inspections);
        db.RemoveRange(notebooks);
        db.Remove(lead);
        // In the same transaction, not through the best-effort IAuditService (D50): it is the only proof left.
        db.AuditLogs.Add(new AuditLog(nameof(Lead), leadId, AuditAction.LeadErased, performedByUserId: null, details: null));
        await db.SaveChangesAsync(cancellationToken);

        var storage = services.GetRequiredService<IFileStorage>();
        foreach (var file in files)
        {
            await storage.DeleteAsync(StoredPhotoReader.ThumbnailUrlOf(file), cancellationToken);
            await storage.DeleteAsync(file, cancellationToken);
        }

        // Not cancellable: the files are gone.
        await transaction.CommitAsync(CancellationToken.None);
        return true;
    }
}
