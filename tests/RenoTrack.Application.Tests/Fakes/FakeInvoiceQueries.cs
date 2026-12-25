using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Fakes;

/// <summary>
/// Records the arguments it was called with. What matters for the Invoice reads is that the filters and
/// the company's own date reach the query unchanged — the arithmetic itself is SQL and is covered against
/// a real database in <c>RenoTrack.Infrastructure.Tests</c>, never here.
/// </summary>
public sealed class FakeInvoiceQueries : IInvoiceQueries
{
    public sealed record PagedCall(
        InvoiceStatus? Status,
        int? ProjectId,
        DateTime? DueBefore,
        bool OverdueOnly,
        string? SearchTerm,
        DateTime Today,
        int Page,
        int PageSize);

    public List<PagedCall> PagedCalls { get; } = [];

    public PagedResult<InvoiceListItemDto> PagedResult { get; set; } = new([], 1, 25, 0);

    public Task<PagedResult<InvoiceListItemDto>> GetPagedAsync(
        InvoiceStatus? status,
        int? projectId,
        DateTime? dueBefore,
        bool overdueOnly,
        string? searchTerm,
        DateTime today,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        PagedCalls.Add(new PagedCall(status, projectId, dueBefore, overdueOnly, searchTerm, today, page, pageSize));
        return Task.FromResult(PagedResult);
    }

    public List<(DateTime From, DateTime Before, DateTime Today)> IssuedBetweenCalls { get; } = [];

    public IReadOnlyList<InvoiceListItemDto> Issued { get; set; } = [];

    public Task<IReadOnlyList<InvoiceListItemDto>> GetIssuedBetweenAsync(
        DateTime fromInstant,
        DateTime beforeInstant,
        DateTime today,
        CancellationToken cancellationToken)
    {
        IssuedBetweenCalls.Add((fromInstant, beforeInstant, today));
        return Task.FromResult(Issued);
    }

    public List<ReceivablesPeriod> ReceivablesCalls { get; } = [];

    public ReceivablesSummaryDto Receivables { get; set; } = new(2026, 0m, 0, 0m, 0, 0m, 0, 0m, 0, 0m, 0m);

    public Task<ReceivablesSummaryDto> GetReceivablesAsync(
        ReceivablesPeriod period,
        CancellationToken cancellationToken)
    {
        ReceivablesCalls.Add(period);
        return Task.FromResult(Receivables);
    }
}
