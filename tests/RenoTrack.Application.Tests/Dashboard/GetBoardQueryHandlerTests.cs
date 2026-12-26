using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Dashboard.Queries.GetBoard;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Dashboard;

public sealed class GetBoardQueryHandlerTests
{
    // 22:30 UTC on 31 July is 1 August in Germany.
    private static readonly DateTime GermanToday = new(2026, 8, 1);

    private readonly FakeBoardQueries _queries = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 7, 31, 22, 30, 0, TimeSpan.Zero));

    private BoardReader Reader() => new(_queries, _clock, InvoiceCalendar.ForEuropeBerlin());

    private Task<BoardDto> BoardAsync(int? inspectorId = null) =>
        new GetBoardQueryHandler(Reader()).HandleAsync(new GetBoardQuery(inspectorId), default);

    private Task<PagedResult<BoardItemDto>> StationAsync(BoardStation station, int page = 1, int pageSize = 25) =>
        new GetBoardStationQueryHandler(new GetBoardStationQueryValidator(), Reader())
            .HandleAsync(new GetBoardStationQuery(station, null, page, pageSize), default);

    private static BoardCustomer Customer(int id) => new(id, $"Kunde {id}", true, false);

    private static LeadFact NewLead(int id, DateTime createdAt) =>
        new(Customer(id), LeadStatus.New, createdAt, null, null);

    private static InvoiceFact Sent(int id, DateTime dueDate) =>
        new(id, 50 + id, Customer(id), InvoiceStatus.Sent, GermanToday.AddDays(-30), dueDate, 1190m);

    [Fact]
    public async Task The_day_is_the_one_in_germany()
    {
        _queries.Facts = _queries.Facts with { Invoices = [Sent(1, new DateTime(2026, 7, 31)), Sent(2, GermanToday)] };

        var invoices = (await BoardAsync()).Stations.Single(station => station.Station == BoardStation.Invoice);

        Assert.Equal([BoardTurn.Overdue, BoardTurn.Others], invoices.Items.Select(item => item.Turn));
    }

    [Fact]
    public async Task The_counts_cover_what_is_not_returned()
    {
        _queries.Facts = _queries.Facts with
        {
            Leads = [.. Enumerable.Range(1, 30).Select(id => NewLead(id, GermanToday.AddDays(-id)))],
        };

        var board = await BoardAsync();
        var station = board.Stations.First();

        Assert.Equal(30, station.Total);
        Assert.Equal(30, station.ActionTotal);
        Assert.Equal(BoardRules.StationLength, station.Items.Count);
        Assert.Equal(BoardRules.QueueLength, board.Queue.Count);
        Assert.Equal(30, board.Counts[BoardTurn.Yours]);
        Assert.Equal(0, board.Counts[BoardTurn.Overdue]);

        // The oldest first: number 30 has waited the longest.
        Assert.Equal(30, station.Items[0].Id);
        Assert.Equal(30, board.Queue[0].Id);
    }

    [Fact]
    public async Task The_queue_puts_late_money_before_everything_else()
    {
        _queries.Facts = new BoardFacts(
            [new VisitFact(7, Customer(2), GermanToday.AddDays(-1), "Bauleiter")],
            [NewLead(1, GermanToday.AddYears(-1))],
            [new AngebotFact(3, Customer(3), AngebotStatus.InReview, GermanToday, null, null, 100m)],
            [],
            [Sent(4, GermanToday.AddDays(-1))]);

        var board = await BoardAsync();

        Assert.Equal(
            [BoardStep.RecordPayment, BoardStep.MissedVisit, BoardStep.ReviewQuote, BoardStep.ScheduleVisit],
            board.Queue.Select(item => item.Step!.Value));
    }

    /// <summary>D163: the board says which open visit is today's, so that a later one is not taken for it.</summary>
    [Fact]
    public async Task Only_todays_visit_is_marked_and_it_stands_before_the_later_ones()
    {
        _queries.Facts = new BoardFacts(
            [
                new VisitFact(1, Customer(1), GermanToday.AddDays(3).AddHours(8), "Bauleiter"),
                new VisitFact(2, Customer(2), GermanToday.AddHours(17), "Bauleiter"),
            ],
            [NewLead(3, GermanToday)],
            [],
            [],
            []);

        var visits = (await BoardAsync()).Stations.Single(station => station.Station == BoardStation.Visit).Items;

        Assert.Equal([2, 1], visits.Select(item => item.InspectionId!.Value));
        Assert.Equal([true, false], visits.Select(item => item.IsVisitToday));
    }

    [Fact]
    public async Task An_inspector_gets_their_four_stations_and_their_own_scope()
    {
        var board = await BoardAsync(inspectorId: 5);

        Assert.Equal(5, Assert.Single(_queries.Calls));
        Assert.Equal(
            [BoardStation.Visit, BoardStation.Quote, BoardStation.Deciding, BoardStation.Site],
            board.Stations.Select(station => station.Station));
    }

    [Fact]
    public async Task A_station_is_paged_in_the_order_of_the_board()
    {
        _queries.Facts = _queries.Facts with
        {
            Leads = [.. Enumerable.Range(1, 5).Select(id => NewLead(id, GermanToday.AddDays(id)))],
        };

        var page = await StationAsync(BoardStation.New, page: 2, pageSize: 2);

        Assert.Equal(5, page.TotalCount);
        Assert.Equal([3, 4], page.Items.Select(item => item.Id));
        Assert.Equal(0, (await StationAsync(BoardStation.Site)).TotalCount);
    }

    [Theory]
    [InlineData(0, 25)]
    [InlineData(1, 0)]
    [InlineData(1, Pagination.MaxPageSize + 1)]
    public async Task A_page_outside_the_limits_is_refused(int page, int pageSize) =>
        await Assert.ThrowsAsync<ValidationException>(() => StationAsync(BoardStation.New, page, pageSize));
}
