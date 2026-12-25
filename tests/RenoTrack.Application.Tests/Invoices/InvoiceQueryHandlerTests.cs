using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Application.Invoices.Queries.GetInvoiceExport;
using RenoTrack.Application.Invoices.Queries.GetInvoices;
using RenoTrack.Application.Invoices.Queries.GetReceivables;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Invoices;

/// <summary>
/// The two Invoice reads Phase 10 introduced.
/// </summary>
/// <remarks>
/// These cover the handler's own responsibilities — shape validation and passing filters through
/// untouched. The receivables arithmetic is SQL and is tested against a real database in
/// <c>RenoTrack.Infrastructure.Tests</c>, because that is where a wrong <c>SUM</c> would actually
/// surface (D40: the InMemory provider would prove nothing about it).
/// </remarks>
public sealed class InvoiceQueryHandlerTests
{
    private readonly FakeInvoiceQueries _queries = new();

    // ---- List ------------------------------------------------------------------------------------

    // 23:30 UTC is already the next day in Germany, which is the case that used to go wrong (C3).
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 8, 14, 23, 30, 0, TimeSpan.Zero));
    private static readonly InvoiceCalendar Calendar = InvoiceCalendar.ForEuropeBerlin();
    private static readonly DateTime TodayInGermany = new(2026, 8, 15);

    private GetInvoicesQueryHandler ListHandler() =>
        new(new GetInvoicesQueryValidator(), _queries, _clock, Calendar);

    [Fact]
    public async Task Passes_every_filter_through_to_the_query()
    {
        var dueBefore = new DateTime(2026, 8, 15);

        await ListHandler().HandleAsync(
            new GetInvoicesQuery(InvoiceStatus.Sent, ProjectId: 7, DueBefore: dueBefore, OverdueOnly: true, SearchTerm: "Klein", Page: 2, PageSize: 50),
            default);

        var call = Assert.Single(_queries.PagedCalls);
        Assert.Equal(InvoiceStatus.Sent, call.Status);
        Assert.Equal(7, call.ProjectId);
        Assert.Equal(dueBefore, call.DueBefore);
        Assert.True(call.OverdueOnly);
        Assert.Equal("Klein", call.SearchTerm);
        Assert.Equal(TodayInGermany, call.Today);
        Assert.Equal(2, call.Page);
        Assert.Equal(50, call.PageSize);
    }

    [Fact]
    public async Task Rejects_a_page_size_above_the_maximum()
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => ListHandler().HandleAsync(
                new GetInvoicesQuery(null, null, null, PageSize: Pagination.MaxPageSize + 1),
                default));
    }

    [Fact]
    public async Task Rejects_a_status_that_is_not_a_real_enum_value()
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => ListHandler().HandleAsync(
                new GetInvoicesQuery((InvoiceStatus)99, null, null),
                default));
    }

    [Fact]
    public async Task Rejects_a_non_positive_project_filter()
    {
        await Assert.ThrowsAsync<ValidationException>(
            () => ListHandler().HandleAsync(new GetInvoicesQuery(null, ProjectId: 0, null), default));
    }

    // ---- Receivables -----------------------------------------------------------------------------

    [Fact]
    public async Task Receivables_use_the_german_calendar_day_and_year()
    {
        _clock.UtcNow = new DateTimeOffset(2026, 12, 31, 23, 30, 0, TimeSpan.Zero);

        await new GetReceivablesQueryHandler(_queries, _clock, Calendar)
            .HandleAsync(new GetReceivablesQuery(), default);

        var period = Assert.Single(_queries.ReceivablesCalls);
        Assert.Equal(new DateTime(2027, 1, 1), period.Today);

        // Midnight in Berlin is 23:00 UTC the day before, in winter.
        Assert.Equal(new DateTime(2026, 12, 31, 23, 0, 0), period.YearStart);
        Assert.Equal(new DateTime(2027, 12, 31, 23, 0, 0), period.NextYearStart);
    }

    // ---- CSV export (D135) -----------------------------------------------------------------------

    private GetInvoiceExportQueryHandler ExportHandler() =>
        new(new GetInvoiceExportQueryValidator(), _queries, _clock, Calendar);

    private static InvoiceListItemDto Row(string customer, InvoiceStatus status = InvoiceStatus.Sent, bool overdue = false) => new(
        1, "RE-2026-00001", 7, 3, customer, status,
        new DateTime(2026, 7, 31, 22, 30, 0, DateTimeKind.Utc), new DateTime(2026, 8, 14),
        10_000.5m, 1_900.1m, 11_900.6m, null, null, overdue);

    private static string[] Lines(byte[] file) =>
        System.Text.Encoding.UTF8.GetString(file).TrimStart('\uFEFF').TrimEnd().Split("\r\n");

    [Fact]
    public async Task Export_asks_for_whole_days_in_germany()
    {
        await ExportHandler().HandleAsync(
            new GetInvoiceExportQuery(new DateOnly(2026, 7, 1), new DateOnly(2026, 7, 31)), default);

        var call = Assert.Single(_queries.IssuedBetweenCalls);
        Assert.Equal(new DateTime(2026, 6, 30, 22, 0, 0), call.From);
        Assert.Equal(new DateTime(2026, 7, 31, 22, 0, 0), call.Before);
    }

    [Fact]
    public async Task Export_writes_german_dates_and_amounts_for_excel()
    {
        _queries.Issued = [Row("Müller; Söhne \"GbR\"", overdue: true), Row("Klein", InvoiceStatus.Void)];

        var file = await ExportHandler().HandleAsync(
            new GetInvoiceExportQuery(new DateOnly(2026, 8, 1), new DateOnly(2026, 8, 31)), default);

        Assert.Equal("Rechnungen_2026-08-01_2026-08-31.csv", file.FileName);
        Assert.Equal([0xEF, 0xBB, 0xBF], file.Content[..3]);
        var lines = Lines(file.Content);
        Assert.StartsWith("Rechnungsnummer;Rechnungsdatum;", lines[0]);

        // 22:30 UTC on 31 July is 1 August in Germany, the date the invoice itself prints.
        Assert.Equal(
            "RE-2026-00001;01.08.2026;14.08.2026;\"Müller; Söhne \"\"GbR\"\"\";Überfällig;10000,50;1900,10;11900,60;;",
            lines[1]);
        Assert.Contains(";Storniert;", lines[2]);
    }

    /// <summary>A customer types this name on the website, and a spreadsheet would run it.</summary>
    [Theory]
    [InlineData("=HYPERLINK(1)")]
    [InlineData("+49 Klein")]
    [InlineData("@SUM(A1)")]
    [InlineData("-1")]
    public async Task Export_never_writes_a_cell_that_starts_a_formula(string name)
    {
        _queries.Issued = [Row(name)];

        var file = await ExportHandler().HandleAsync(
            new GetInvoiceExportQuery(new DateOnly(2026, 8, 1), new DateOnly(2026, 8, 31)), default);

        Assert.Contains($";'{name};", Lines(file.Content)[1]);
    }

    [Theory]
    [InlineData("2026-08-02", "2026-08-01")]
    [InlineData("2020-01-01", "2026-01-01")]
    [InlineData("0001-01-01", "0001-01-02")]
    public async Task Export_rejects_a_period_that_makes_no_sense(string from, string to)
    {
        await Assert.ThrowsAsync<ValidationException>(() => ExportHandler().HandleAsync(
            new GetInvoiceExportQuery(DateOnly.Parse(from), DateOnly.Parse(to)), default));
    }
}
