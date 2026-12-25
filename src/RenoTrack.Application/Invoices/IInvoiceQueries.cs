using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Invoices;

/// <summary>
/// Read-side access to Invoices, bypassing aggregate hydration (D36).
/// </summary>
/// <remarks>
/// <para>
/// New in Phase 10. Before it, the only Invoice read in the system was
/// <c>GET /api/v1/public/invoices/{token}</c> — anonymous, single-invoice and token-gated — so the
/// company had no way to see its own receivables at all.
/// </para>
/// <para>
/// Lives in the <c>Invoices</c> feature folder rather than <c>Common.Interfaces</c>, because its
/// return types are feature DTOs and <c>Common</c> must never depend on a feature folder (D23) —
/// the same placement as <c>ILeadQueries</c> and <c>IAngebotQueries</c>.
/// </para>
/// <para>
/// <b>No scope parameter anywhere.</b> <c>PermissionMatrix.md</c> §5 makes every Invoice action
/// Admin-"F", so there is no owning Inspector to scope to. The API layer enforces the role; adding
/// a scope argument here would imply a rule the matrix does not have (CLAUDE.md §16).
/// </para>
/// </remarks>
public interface IInvoiceQueries
{
    /// <summary>
    /// Invoices by due date, optionally filtered.
    /// </summary>
    /// <param name="dueBefore">Exclusive upper bound on <c>DueDate</c>.</param>
    /// <param name="overdueOnly">Only unpaid invoices whose due date is before <paramref name="today"/>.</param>
    /// <param name="searchTerm">Part of the invoice number or the customer's name.</param>
    /// <param name="today">The date "overdue" is judged against (D124).</param>
    Task<PagedResult<InvoiceListItemDto>> GetPagedAsync(
        InvoiceStatus? status,
        int? projectId,
        DateTime? dueBefore,
        bool overdueOnly,
        string? searchTerm,
        DateTime today,
        int page,
        int pageSize,
        CancellationToken cancellationToken);

    /// <summary>Every invoice dated within a period, oldest first, for the accounting export.</summary>
    Task<IReadOnlyList<InvoiceListItemDto>> GetIssuedBetweenAsync(
        DateTime fromInstant,
        DateTime beforeInstant,
        DateTime today,
        CancellationToken cancellationToken);

    /// <summary>The receivables position, aggregated in SQL.</summary>
    Task<ReceivablesSummaryDto> GetReceivablesAsync(ReceivablesPeriod period, CancellationToken cancellationToken);
}

/// <summary>
/// What "today" and "this year" mean for one receivables read, resolved once by the handler.
/// </summary>
/// <param name="Today">The calendar date that decides what is overdue; its year is the reported one.</param>
/// <param name="YearStart">The UTC instant the year began in Germany: <c>IssueDate</c> is an instant.</param>
/// <param name="NextYearStart">The UTC instant the following year begins.</param>
public sealed record ReceivablesPeriod(DateTime Today, DateTime YearStart, DateTime NextYearStart)
{
    public static ReceivablesPeriod For(DateOnly today, InvoiceCalendar calendar) => new(
        today.ToDateTime(TimeOnly.MinValue),
        calendar.StartOf(new DateOnly(today.Year, 1, 1)),
        calendar.StartOf(new DateOnly(today.Year + 1, 1, 1)));
}
