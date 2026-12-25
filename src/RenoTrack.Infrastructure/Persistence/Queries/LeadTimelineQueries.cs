using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common;
using RenoTrack.Application.Leads;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <summary>
/// Reads the audit rows of a Lead and of everything that grew out of it (<b>D133</b>).
/// </summary>
/// <remarks>
/// An audit row carries only its own entity's type and id (ERD.md §3), so the related ids are resolved
/// first and the rows are then found through the <c>(EntityType, EntityId)</c> index. A Lead has a
/// handful of each, so the lists stay short and no paging is needed.
/// </remarks>
public sealed class LeadTimelineQueries(RenoTrackDbContext dbContext) : ILeadTimelineQueries
{
    public async Task<IReadOnlyList<LeadTimelineEntryDto>> GetAsync(
        int leadId,
        int? requestingInspectorId,
        CancellationToken cancellationToken)
    {
        var isAdmin = requestingInspectorId is null;

        var allAngebote = await dbContext.Angebote
            .AsNoTracking()
            .Where(a => a.LeadId == leadId)
            .Select(a => new { a.Id, a.AngebotNumber, a.DecisionReason, a.CreatedByInspectorId })
            .ToListAsync(cancellationToken);
        var angebote = allAngebote
            .Where(a => isAdmin || a.CreatedByInspectorId == requestingInspectorId)
            .ToDictionary(a => a.Id);

        var allAngebotIds = allAngebote.Select(a => a.Id).ToList();
        var projectIds = await dbContext.Projects
            .Where(p => allAngebotIds.Contains(p.AngebotId))
            .Select(p => p.Id)
            .ToListAsync(cancellationToken);

        List<int> customerIds = [];
        Dictionary<int, (string Number, string? VoidReason)> invoices = [];
        if (isAdmin)
        {
            customerIds = await dbContext.Customers
                .Where(c => c.LeadId == leadId)
                .Select(c => c.Id)
                .ToListAsync(cancellationToken);
            invoices = await dbContext.Invoices
                .AsNoTracking()
                .Where(i => projectIds.Contains(i.ProjectId))
                .Select(i => new { i.Id, i.InvoiceNumber, i.VoidReason })
                .ToDictionaryAsync(i => i.Id, i => (i.InvoiceNumber, i.VoidReason), cancellationToken);
        }

        var angebotIds = angebote.Keys.ToList();
        var invoiceIds = invoices.Keys.ToList();

        var rows = await dbContext.AuditLogs
            .AsNoTracking()
            .Where(log =>
                (log.EntityType == nameof(Lead) && log.EntityId == leadId)
                || (log.EntityType == nameof(Angebot) && angebotIds.Contains(log.EntityId))
                || (log.EntityType == nameof(Project) && projectIds.Contains(log.EntityId))
                || (log.EntityType == nameof(Customer) && customerIds.Contains(log.EntityId))
                || (log.EntityType == nameof(Invoice) && invoiceIds.Contains(log.EntityId)))
            .OrderByDescending(log => log.CreatedAt)
            .ThenByDescending(log => log.Id)
            .Select(log => new
            {
                log.Id,
                log.CreatedAt,
                log.Action,
                log.EntityType,
                log.EntityId,
                log.Details,
                ActorName = dbContext.Users
                    .Where(user => user.Id == log.PerformedByUserId)
                    .Select(user => user.Name)
                    .FirstOrDefault(),
            })
            .ToListAsync(cancellationToken);

        return rows
            .Select(row =>
            {
                var moved = row.Action == AuditAction.InspectionRescheduled
                    ? VisitMoveDetails.Parse(row.Details)
                    : null;

                return new LeadTimelineEntryDto(
                    row.Id,
                    row.CreatedAt,
                    row.Action,
                    row.EntityType,
                    row.EntityId,
                    row.EntityType switch
                    {
                        nameof(Angebot) => angebote[row.EntityId].AngebotNumber,
                        nameof(Invoice) => invoices[row.EntityId].Number,
                        _ => null,
                    },
                    row.ActorName,

                    // Reasons a person typed. Everything else in Details is written for the log.
                    row.Action switch
                    {
                        AuditAction.AngebotCustomerRejected => angebote[row.EntityId].DecisionReason,
                        AuditAction.InvoiceVoided => invoices[row.EntityId].VoidReason,
                        AuditAction.ProjectCompleted when isAdmin => row.Details,
                        _ => null,
                    },
                    moved?.From,
                    moved?.To);
            })
            .ToList();
    }
}
