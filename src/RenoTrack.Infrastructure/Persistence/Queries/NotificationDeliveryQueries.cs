using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common;
using RenoTrack.Domain.Entities;
using RenoTrack.Infrastructure.Persistence.Entities;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <inheritdoc />
/// <remarks>
/// Deliberately the same shape as <see cref="LeadQueries"/> — project inside <c>Select(...)</c>
/// rather than materializing entities and mapping afterwards, count before paging, and
/// <c>AsNoTracking</c> throughout, since nothing on this path is ever mutated.
/// </remarks>
public sealed class NotificationDeliveryQueries(RenoTrackDbContext dbContext) : INotificationDeliveryQueries
{
    public async Task<PagedResult<NotificationDeliveryDto>> GetPagedAsync(
        NotificationDeliveryStatus? status,
        string? entityType,
        int? entityId,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        var query = dbContext.NotificationDeliveries.AsNoTracking();

        if (status.HasValue)
        {
            // Served by the (Status) index migration #9 already created for exactly this read.
            query = query.Where(delivery => delivery.Status == status.Value);
        }

        if (entityType is not null)
        {
            query = query.Where(delivery => delivery.EntityType == entityType);
        }

        if (entityId is not null)
        {
            query = query.Where(delivery => delivery.EntityId == entityId);
        }

        // Counted before paging, so TotalCount describes the whole filtered set rather than the page.
        var totalCount = await query.CountAsync(cancellationToken);

        // Newest first: this is a triage list, where the most recent failure is the one that still
        // matters. Ordering is not optional — Skip/Take over an unordered query has no defined
        // result, so pages could silently repeat or omit rows. Id is the tiebreaker because
        // CreatedAt is not unique, and here it is genuinely load-bearing rather than defensive: six
        // notifications can be written within one datetime2 tick of each other during a burst.
        var items = await query
            .OrderByDescending(delivery => delivery.CreatedAt)
            .ThenByDescending(delivery => delivery.Id)
            .Skip((page - Pagination.FirstPage) * pageSize)
            .Take(pageSize)
            .Select(delivery => new NotificationDeliveryDto(
                delivery.Id,
                delivery.NotificationType,
                delivery.EntityType,
                delivery.EntityId,
                delivery.Status,
                delivery.Recipient,
                delivery.CreatedAt,
                delivery.LastAttemptAt,
                delivery.AttemptCount,
                delivery.SentAt,
                delivery.FailureType,
                delivery.FailureMessage))
            .ToListAsync(cancellationToken);

        return new PagedResult<NotificationDeliveryDto>(
            await WithReferencesAsync(items, cancellationToken), page, pageSize, totalCount);
    }

    /// <summary>
    /// Names what each delivery on this page was about. One query per kind and never one per row: the
    /// reference is polymorphic, so there is no foreign key to join through.
    /// </summary>
    private async Task<IReadOnlyList<NotificationDeliveryDto>> WithReferencesAsync(
        List<NotificationDeliveryDto> page,
        CancellationToken cancellationToken)
    {
        int[] Ids(string entityType) => [.. page.Where(d => d.EntityType == entityType).Select(d => d.EntityId).Distinct()];

        var leadIds = Ids(nameof(Lead));
        var leads = leadIds.Length == 0
            ? []
            : await dbContext.Leads.AsNoTracking()
                .Where(l => leadIds.Contains(l.Id))
                .ToDictionaryAsync(l => l.Id, l => l.Name, cancellationToken);

        var angebotIds = Ids(nameof(Angebot));
        var angebote = angebotIds.Length == 0
            ? []
            : await dbContext.Angebote.AsNoTracking()
                .Where(a => angebotIds.Contains(a.Id))
                .Join(dbContext.Leads, a => a.LeadId, l => l.Id, (a, l) => new { a.Id, a.AngebotNumber, l.Name })
                .ToDictionaryAsync(a => a.Id, cancellationToken);

        var invoiceIds = Ids(nameof(Invoice));
        var invoices = invoiceIds.Length == 0
            ? []
            : await dbContext.Invoices.AsNoTracking()
                .Where(i => invoiceIds.Contains(i.Id))
                .Join(dbContext.Projects, i => i.ProjectId, p => p.Id, (i, p) => new { i.Id, i.InvoiceNumber, i.ProjectId, p.CustomerId })
                .Join(dbContext.Customers, i => i.CustomerId, c => c.Id, (i, c) => new { i.Id, i.InvoiceNumber, i.ProjectId, c.Name })
                .ToDictionaryAsync(i => i.Id, cancellationToken);

        return
        [
            .. page.Select(delivery => delivery.EntityType switch
            {
                nameof(Lead) when leads.TryGetValue(delivery.EntityId, out var name) =>
                    delivery with { CustomerName = name },
                nameof(Angebot) when angebote.TryGetValue(delivery.EntityId, out var angebot) =>
                    delivery with { Reference = angebot.AngebotNumber, CustomerName = angebot.Name },
                nameof(Invoice) when invoices.TryGetValue(delivery.EntityId, out var invoice) =>
                    delivery with
                    {
                        Reference = invoice.InvoiceNumber,
                        CustomerName = invoice.Name,
                        ProjectId = invoice.ProjectId,
                    },
                _ => delivery,
            }),
        ];
    }
}
