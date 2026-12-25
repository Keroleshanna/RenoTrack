using System.Globalization;
using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Documents;

namespace RenoTrack.Application.Invoices.Queries.GetInvoiceExport;

/// <summary>The issued invoices of a period as a CSV file, for the tax adviser (<b>D135</b>).</summary>
/// <param name="From">First invoice date, in the calendar the invoices are dated in (D111 Part 6).</param>
/// <param name="To">Last invoice date, inclusive.</param>
public sealed record GetInvoiceExportQuery(DateOnly From, DateOnly To);

public sealed class GetInvoiceExportQueryValidator : AbstractValidator<GetInvoiceExportQuery>
{
    /// <summary>Bounds an unpaged read (Architecture.md §5.1). Two years cover any filing.</summary>
    public const int MaxDays = 731;

    public GetInvoiceExportQueryValidator()
    {
        RuleFor(q => q.From).NotEqual(default(DateOnly));
        RuleFor(q => q.To).GreaterThanOrEqualTo(q => q.From);
        RuleFor(q => q)
            .Must(q => q.To.DayNumber - q.From.DayNumber < MaxDays)
            .WithName(nameof(GetInvoiceExportQuery.To))
            .WithMessage($"The period must not exceed {MaxDays} days.");
    }
}

public sealed class GetInvoiceExportQueryHandler(
    IValidator<GetInvoiceExportQuery> validator,
    IInvoiceQueries invoiceQueries,
    TimeProvider timeProvider,
    InvoiceCalendar calendar) : IQueryHandler<GetInvoiceExportQuery, RenderedDocumentFile>
{
    public async Task<RenderedDocumentFile> HandleAsync(
        GetInvoiceExportQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var invoices = await invoiceQueries.GetIssuedBetweenAsync(
            calendar.StartOf(query.From),
            calendar.StartOf(query.To.AddDays(1)),
            calendar.TodayAt(timeProvider),
            cancellationToken);

        return new RenderedDocumentFile(
            string.Create(
                CultureInfo.InvariantCulture,
                $"Rechnungen_{query.From:yyyy-MM-dd}_{query.To:yyyy-MM-dd}.csv"),
            InvoiceCsv.Write(invoices, calendar));
    }
}
