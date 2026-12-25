using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices.Dtos;

namespace RenoTrack.Application.Invoices.Queries.GetReceivables;

/// <summary>
/// The company's receivables position: open, overdue, drafts, and what this year brought. Admin only
/// (PermissionMatrix.md §5).
/// </summary>
/// <remarks>
/// It takes no date. The caller used to supply "as of" from its own clock, so two people in the same
/// office could be told different overdue sums; the server's calendar decides now (D124).
/// </remarks>
public sealed record GetReceivablesQuery;

/// <remarks>
/// Aggregated in SQL by the query implementation, never by summing a page in memory — a total that
/// silently described one page while being labelled as the company's outstanding money is exactly
/// the wrong number a cockpit exists to prevent.
/// </remarks>
public sealed class GetReceivablesQueryHandler(
    IInvoiceQueries invoiceQueries,
    TimeProvider timeProvider,
    InvoiceCalendar calendar) : IQueryHandler<GetReceivablesQuery, ReceivablesSummaryDto>
{
    public Task<ReceivablesSummaryDto> HandleAsync(
        GetReceivablesQuery query,
        CancellationToken cancellationToken) =>
        invoiceQueries.GetReceivablesAsync(
            ReceivablesPeriod.For(calendar.DateOf(timeProvider.GetUtcNow().UtcDateTime), calendar),
            cancellationToken);
}
