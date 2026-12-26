using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Dashboard;

/// <summary>
/// Every status for both roles. A status added to the Domain without a decision here fails
/// <see cref="Every_status_is_decided_for_both_roles"/> and not silently on the board.
/// </summary>
public sealed class BoardRulesTests
{
    private static readonly DateTime Today = new(2026, 12, 28);
    private static readonly DateTime UnansweredSince = new(2026, 12, 21, 9, 0, 0, DateTimeKind.Utc);
    private static readonly BoardViewer Office = new(Today, UnansweredSince, ForOffice: true);
    private static readonly BoardViewer Inspector = Office with { ForOffice = false };

    private static BoardPlacement At(BoardStation station, BoardTurn turn, BoardStep? step = null) => new(station, turn, step);

    [Fact]
    public void Visits()
    {
        var yesterday = Today.AddMinutes(-1);
        var thisEvening = Today.AddHours(20);
        var tomorrow = Today.AddDays(1);

        Assert.Equal(At(BoardStation.Visit, BoardTurn.Overdue, BoardStep.MissedVisit), BoardRules.PlaceVisit(yesterday, Office));
        Assert.Equal(At(BoardStation.Visit, BoardTurn.Team), BoardRules.PlaceVisit(thisEvening, Office));
        Assert.Equal(At(BoardStation.Visit, BoardTurn.Team), BoardRules.PlaceVisit(tomorrow, Office));

        Assert.Equal(At(BoardStation.Visit, BoardTurn.Overdue, BoardStep.CompleteVisit), BoardRules.PlaceVisit(yesterday, Inspector));
        Assert.Equal(At(BoardStation.Visit, BoardTurn.Yours, BoardStep.CompleteVisit), BoardRules.PlaceVisit(Today, Inspector));
        Assert.Equal(At(BoardStation.Visit, BoardTurn.Yours, BoardStep.CompleteVisit), BoardRules.PlaceVisit(thisEvening, Inspector));
        Assert.Equal(At(BoardStation.Visit, BoardTurn.Team), BoardRules.PlaceVisit(tomorrow, Inspector));
    }

    /// <summary>D163: today and no other day, whatever the hour, for both roles.</summary>
    [Fact]
    public void Only_a_visit_of_today_is_todays()
    {
        foreach (var viewer in new[] { Office, Inspector })
        {
            Assert.True(BoardRules.IsToday(Today, viewer));
            Assert.True(BoardRules.IsToday(Today.AddHours(23).AddMinutes(59), viewer));
            Assert.False(BoardRules.IsToday(Today.AddMinutes(-1), viewer));
            Assert.False(BoardRules.IsToday(Today.AddDays(1), viewer));
        }
    }

    public static TheoryData<LeadStatus, BoardPlacement?, BoardPlacement?> LeadCases => new()
    {
        { LeadStatus.New, At(BoardStation.New, BoardTurn.Yours, BoardStep.ScheduleVisit), At(BoardStation.Visit, BoardTurn.Others) },
        { LeadStatus.InspectionScheduled, null, null },
        { LeadStatus.InspectionDone, At(BoardStation.Quote, BoardTurn.Team), At(BoardStation.Quote, BoardTurn.Yours, BoardStep.WriteQuote) },
        { LeadStatus.AngebotInProgress, null, null },
        { LeadStatus.AngebotSent, null, null },
        { LeadStatus.Won, null, null },
        { LeadStatus.Lost, null, null },
        { LeadStatus.Disqualified, null, null },
    };

    [Theory]
    [MemberData(nameof(LeadCases))]
    public void Leads(LeadStatus status, BoardPlacement? office, BoardPlacement? inspector)
    {
        Assert.Equal(office, BoardRules.PlaceLead(status, Office));
        Assert.Equal(inspector, BoardRules.PlaceLead(status, Inspector));
    }

    public static TheoryData<AngebotStatus, BoardPlacement?, BoardPlacement?> AngebotCases => new()
    {
        { AngebotStatus.Draft, At(BoardStation.Quote, BoardTurn.Team), At(BoardStation.Quote, BoardTurn.Yours, BoardStep.FinishDraft) },
        { AngebotStatus.ChangesRequested, At(BoardStation.Quote, BoardTurn.Team), At(BoardStation.Quote, BoardTurn.Yours, BoardStep.ReworkQuote) },
        { AngebotStatus.InReview, At(BoardStation.Quote, BoardTurn.Yours, BoardStep.ReviewQuote), At(BoardStation.Quote, BoardTurn.Others) },
        { AngebotStatus.ApprovedInternally, At(BoardStation.Quote, BoardTurn.Yours, BoardStep.SendQuote), At(BoardStation.Quote, BoardTurn.Others) },
        { AngebotStatus.Sent, At(BoardStation.Deciding, BoardTurn.Others), At(BoardStation.Deciding, BoardTurn.Others) },
        { AngebotStatus.CustomerApproved, At(BoardStation.Site, BoardTurn.Yours, BoardStep.CreateProject), At(BoardStation.Site, BoardTurn.Others) },
        { AngebotStatus.CustomerRejected, null, null },
        { AngebotStatus.Superseded, null, null },
    };

    [Theory]
    [MemberData(nameof(AngebotCases))]
    public void Angebote(AngebotStatus status, BoardPlacement? office, BoardPlacement? inspector)
    {
        Assert.Equal(office, BoardRules.PlaceAngebot(status, UnansweredSince, Office));
        Assert.Equal(inspector, BoardRules.PlaceAngebot(status, UnansweredSince, Inspector));
    }

    [Fact]
    public void A_quote_unanswered_for_too_long_is_the_offices_move_and_never_the_inspectors()
    {
        var longAgo = UnansweredSince.AddSeconds(-1);

        Assert.Equal(
            At(BoardStation.Deciding, BoardTurn.Yours, BoardStep.FollowUp),
            BoardRules.PlaceAngebot(AngebotStatus.Sent, longAgo, Office));
        Assert.Equal(
            At(BoardStation.Deciding, BoardTurn.Others),
            BoardRules.PlaceAngebot(AngebotStatus.Sent, longAgo, Inspector));
    }

    [Theory]
    [InlineData(ProjectStatus.Active, 0, false, BoardTurn.Team, null)]
    [InlineData(ProjectStatus.Active, 999.99, false, BoardTurn.Team, null)]
    [InlineData(ProjectStatus.Active, 1000, true, BoardTurn.Team, null)]
    [InlineData(ProjectStatus.Active, 1000, false, BoardTurn.Yours, BoardStep.CompleteProject)]
    [InlineData(ProjectStatus.Active, 1200, false, BoardTurn.Yours, BoardStep.CompleteProject)]
    [InlineData(ProjectStatus.OnHold, 1000, false, BoardTurn.Team, null)]
    public void Projects(ProjectStatus status, double invoiced, bool unpaid, BoardTurn turn, BoardStep? step)
    {
        Assert.Equal(
            At(BoardStation.Site, turn, step),
            BoardRules.PlaceProject(status, 1000m, (decimal)invoiced, unpaid, Office));
        Assert.Equal(
            At(BoardStation.Site, BoardTurn.Team),
            BoardRules.PlaceProject(status, 1000m, (decimal)invoiced, unpaid, Inspector));
    }

    [Fact]
    public void A_completed_project_is_not_on_the_board()
    {
        Assert.Null(BoardRules.PlaceProject(ProjectStatus.Completed, 1000m, 1000m, false, Office));
        Assert.Null(BoardRules.PlaceProject(ProjectStatus.Completed, 1000m, 1000m, false, Inspector));
    }

    [Fact]
    public void An_invoice_is_late_from_the_day_after_its_due_date()
    {
        foreach (var status in new[] { InvoiceStatus.Sent, InvoiceStatus.Overdue })
        {
            Assert.Equal(
                At(BoardStation.Invoice, BoardTurn.Overdue, BoardStep.RecordPayment),
                BoardRules.PlaceInvoice(status, Today.AddDays(-1), Office));
            Assert.Equal(
                At(BoardStation.Invoice, BoardTurn.Others),
                BoardRules.PlaceInvoice(status, Today, Office));
        }

        Assert.Equal(
            At(BoardStation.Invoice, BoardTurn.Yours, BoardStep.SendInvoice),
            BoardRules.PlaceInvoice(InvoiceStatus.Draft, Today.AddDays(-1), Office));
        Assert.Null(BoardRules.PlaceInvoice(InvoiceStatus.Paid, Today, Office));
        Assert.Null(BoardRules.PlaceInvoice(InvoiceStatus.Void, Today, Office));
    }

    /// <summary>PermissionMatrix.md §5.</summary>
    [Fact]
    public void An_inspector_never_sees_an_invoice() =>
        Assert.All(
            Enum.GetValues<InvoiceStatus>(),
            status => Assert.Null(BoardRules.PlaceInvoice(status, Today.AddDays(-1), Inspector)));

    [Fact]
    public void Every_status_is_decided_for_both_roles()
    {
        Assert.Equal(Enum.GetValues<LeadStatus>().Order(), LeadCases.Select(row => (LeadStatus)row[0]).Order());
        Assert.Equal(Enum.GetValues<AngebotStatus>().Order(), AngebotCases.Select(row => (AngebotStatus)row[0]).Order());
    }

    /// <summary>An unranked step would sort before everything else.</summary>
    [Fact]
    public void Every_step_has_a_place_in_the_queue()
    {
        var ranks = Enum.GetValues<BoardStep>().Select(BoardRules.QueueRank).ToList();

        Assert.DoesNotContain(-1, ranks);
        Assert.Equal(ranks.Count, ranks.Distinct().Count());
    }

    /// <summary>An item placed at a station the caller has no column for would be counted and never drawn.</summary>
    [Fact]
    public void Everything_an_inspector_gets_stands_at_one_of_their_stations()
    {
        var placements = LeadCases.Select(row => row[2])
            .Concat(AngebotCases.Select(row => row[2]))
            .OfType<BoardPlacement>();

        Assert.All(placements, placement => Assert.Contains(placement.Station, BoardRules.StationsFor(forOffice: false)));
        Assert.DoesNotContain(BoardStation.Invoice, BoardRules.StationsFor(forOffice: false));
    }
}
