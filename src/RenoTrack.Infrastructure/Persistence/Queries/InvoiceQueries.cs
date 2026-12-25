using Microsoft.EntityFrameworkCore;
using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Infrastructure.Persistence.Queries;

/// <inheritdoc />
/// <remarks>
/// <para>
/// The customer's name is reached by joining <c>Invoices → Projects → Customers</c> inside the
/// projection. The aggregates still relate by id only — nothing here adds a navigation property —
/// which is exactly the latitude a read-side interface exists to provide (D36).
/// </para>
/// <para>
/// <c>AsNoTracking</c> throughout: nothing on this side is ever mutated.
/// </para>
/// </remarks>
public sealed class InvoiceQueries(RenoTrackDbContext dbContext) : IInvoiceQueries
{
    public async Task<PagedResult<InvoiceListItemDto>> GetPagedAsync(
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
        var query = dbContext.Invoices.AsNoTracking();

        if (status.HasValue)
        {
            query = query.Where(i => i.Status == status.Value);
        }

        if (projectId.HasValue)
        {
            query = query.Where(i => i.ProjectId == projectId.Value);
        }

        if (dueBefore.HasValue)
        {
            query = query.Where(i => i.DueDate < dueBefore.Value);
        }

        if (overdueOnly)
        {
            query = Overdue(query, today);
        }

        if (SearchPattern.Contains(searchTerm) is { } pattern)
        {
            query = query.Where(i =>
                EF.Functions.Like(i.InvoiceNumber, pattern, SearchPattern.Escape)
                || dbContext.Projects.Any(p => p.Id == i.ProjectId
                    && dbContext.Customers.Any(c =>
                        c.Id == p.CustomerId && EF.Functions.Like(c.Name, pattern, SearchPattern.Escape))));
        }

        var totalCount = await query.CountAsync(cancellationToken);

        // Oldest due date first: an invoice list is a chase list, and the most overdue money is the
        // most urgent. Id breaks ties, since DueDate is emphatically not unique.
        var items = await ToListItems(
                query
                    .OrderBy(i => i.DueDate)
                    .ThenBy(i => i.Id)
                    .Skip((page - Pagination.FirstPage) * pageSize)
                    .Take(pageSize),
                today)
            .ToListAsync(cancellationToken);

        return new PagedResult<InvoiceListItemDto>(items, page, pageSize, totalCount);
    }

    public async Task<IReadOnlyList<InvoiceListItemDto>> GetIssuedBetweenAsync(
        DateTime fromInstant,
        DateTime beforeInstant,
        DateTime today,
        CancellationToken cancellationToken) =>
        await ToListItems(
                dbContext.Invoices
                    .AsNoTracking()
                    .Where(i => i.Status != InvoiceStatus.Draft)
                    .Where(i => i.IssueDate >= fromInstant && i.IssueDate < beforeInstant)
                    .OrderBy(i => i.IssueDate)
                    .ThenBy(i => i.Id),
                today)
            .ToListAsync(cancellationToken);

    /// <inheritdoc />
    /// <remarks>
    /// <para>
    /// Aggregated in SQL via <c>EF.Property</c>, which is what lets a <c>SUM</c> see through the
    /// <c>Money</c> value converter. The implementation note records why <c>.Amount</c> cannot.
    /// </para>
    /// <para>
    /// <b><c>Void</c> is excluded from every figure except its own.</b> BR-9 retains a voided invoice
    /// for its number, not as money owed.
    /// </para>
    /// </remarks>
    public async Task<ReceivablesSummaryDto> GetReceivablesAsync(
        ReceivablesPeriod period,
        CancellationToken cancellationToken)
    {
        var invoices = dbContext.Invoices.AsNoTracking();
        var ofTheYear = invoices.Where(i => i.IssueDate >= period.YearStart && i.IssueDate < period.NextYearStart);

        var drafts = await TotalAsync(invoices.Where(i => i.Status == InvoiceStatus.Draft), cancellationToken);
        var open = await TotalAsync(Unpaid(invoices), cancellationToken);
        var overdue = await TotalAsync(Overdue(invoices, period.Today), cancellationToken);
        var issued = await TotalAsync(
            ofTheYear.Where(i => i.Status != InvoiceStatus.Draft && i.Status != InvoiceStatus.Void),
            cancellationToken);
        var voided = await TotalAsync(ofTheYear.Where(i => i.Status == InvoiceStatus.Void), cancellationToken);

        // By the day the money arrived, not by the invoice's date: a December invoice paid in January
        // is this year's income.
        var firstDay = new DateTime(period.Today.Year, 1, 1);
        var paid = await TotalAsync(
            invoices.Where(i => i.Status == InvoiceStatus.Paid
                && i.Payments.Any(p => p.PaidAt >= firstDay && p.PaidAt < firstDay.AddYears(1))),
            cancellationToken);

        return new ReceivablesSummaryDto(
            period.Today.Year,
            drafts.Gross,
            drafts.Count,
            open.Gross,
            open.Count,
            overdue.Gross,
            overdue.Count,
            issued.Gross,
            issued.Count,
            paid.Gross,
            voided.Gross);
    }

    /// <summary>Sent and not paid: what customers owe.</summary>
    private static IQueryable<Invoice> Unpaid(IQueryable<Invoice> source) =>
        source.Where(i => i.Status == InvoiceStatus.Sent || i.Status == InvoiceStatus.Overdue);

    /// <summary>
    /// The one definition of "overdue" (StateMachine.md §3.3: "DueDate &lt; today and not yet Paid"), used
    /// by the filter and the total. <see cref="ToListItems"/> repeats it as a projected expression.
    /// </summary>
    private static IQueryable<Invoice> Overdue(IQueryable<Invoice> source, DateTime today) =>
        Unpaid(source).Where(i => i.DueDate < today);

    /// <remarks>
    /// <b>EF.Property, not .Amount.</b> EF Core cannot aggregate over a value-converted property: reading
    /// <c>.Amount</c> translates in a plain projection but not inside SUM, where EF throws. Three
    /// SQL-side formulations were tried and all three threw against real SQL Server.
    /// <c>EF.Property&lt;decimal&gt;</c> names the provider-side column directly — the convention
    /// <c>ProjectQueries.GetInvoiceBalanceAsync</c> uses too.
    /// </remarks>
    /// <remarks>
    /// EF Core cannot aggregate over a value-converted property: <c>SUM</c> over <c>GrossAmount.Amount</c>
    /// throws at run time, and so does a <c>Sum</c> inside a <c>GroupBy</c>. <c>EF.Property</c> names the
    /// column itself. SQL's <c>SUM</c> over no rows is <c>NULL</c>, so it is coalesced.
    /// </remarks>
    private static async Task<(decimal Gross, int Count)> TotalAsync(
        IQueryable<Invoice> source,
        CancellationToken cancellationToken) => (
            await source.SumAsync(
                i => (decimal?)EF.Property<decimal>(i, nameof(Invoice.GrossAmount)),
                cancellationToken) ?? 0m,
            await source.CountAsync(cancellationToken));

    private IQueryable<InvoiceListItemDto> ToListItems(IQueryable<Invoice> source, DateTime today) =>
        source
            .Join(
                dbContext.Projects.AsNoTracking(),
                invoice => invoice.ProjectId,
                project => project.Id,
                (invoice, project) => new { invoice, project })
            .Join(
                dbContext.Customers.AsNoTracking(),
                pair => pair.project.CustomerId,
                customer => customer.Id,
                (pair, customer) => new InvoiceListItemDto(
                    pair.invoice.Id,
                    pair.invoice.InvoiceNumber,
                    pair.invoice.ProjectId,
                    customer.Id,
                    customer.Name,
                    pair.invoice.Status,
                    pair.invoice.IssueDate,
                    pair.invoice.DueDate,
                    pair.invoice.NetAmount.Amount,
                    pair.invoice.VatAmount.Amount,
                    pair.invoice.GrossAmount.Amount,

                    // Derived from the Payment child rather than a column — see InvoiceListItemDto.
                    // Max over a collection that MarkPaid guarantees holds at most one row.
                    pair.invoice.Payments
                        .Select(p => (DateTime?)p.PaidAt)
                        .Max(),
                    pair.invoice.VoidReason,
                    (pair.invoice.Status == InvoiceStatus.Sent || pair.invoice.Status == InvoiceStatus.Overdue)
                        && pair.invoice.DueDate < today));
}
