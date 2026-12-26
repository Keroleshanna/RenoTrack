namespace RenoTrack.Application.Dashboard.Dtos;

/// <summary>Where a customer stands on the way from enquiry to invoice.</summary>
public enum BoardStation
{
    New,
    Visit,
    Quote,
    Deciding,
    Site,
    Invoice,
}

/// <summary>Whose move it is, seen from the caller. In the order the marks are drawn.</summary>
public enum BoardTurn
{
    /// <summary>The caller's move, and its day has passed.</summary>
    Overdue,

    /// <summary>The caller's move.</summary>
    Yours,

    /// <summary>A colleague's move, or work that simply goes on.</summary>
    Team,

    /// <summary>Somebody else's: the customer's for the office, the office's or the customer's for an Inspector.</summary>
    Others,
}

/// <summary>The one thing to do next. The client words it and performs it with the existing commands.</summary>
public enum BoardStep
{
    ScheduleVisit,
    MissedVisit,
    CompleteVisit,
    WriteQuote,
    ReworkQuote,
    FinishDraft,
    ReviewQuote,
    SendQuote,
    FollowUp,
    CreateProject,
    CompleteProject,
    SendInvoice,
    RecordPayment,
}

public enum BoardItemKind
{
    Lead,
    Angebot,
    Project,
    Invoice,
}

/// <summary>The Cockpit's station board (<b>D162</b>).</summary>
/// <param name="Stations">Only the caller's stations: an Inspector has no <c>New</c> and no <c>Invoice</c>.</param>
/// <param name="Queue">What to do next, most urgent first, at most <c>BoardRules.QueueLength</c>.</param>
/// <param name="Counts">Every open item by turn, not only the returned ones.</param>
public sealed record BoardDto(
    IReadOnlyList<BoardStationDto> Stations,
    IReadOnlyList<BoardItemDto> Queue,
    IReadOnlyDictionary<BoardTurn, int> Counts);

/// <param name="Items">The first ones in display order, at most <c>BoardRules.StationLength</c>.</param>
public sealed record BoardStationDto(
    BoardStation Station,
    int Total,
    int ActionTotal,
    IReadOnlyList<BoardItemDto> Items);

/// <param name="Id">The id of the <paramref name="Kind"/>'s own record.</param>
/// <param name="Step"><c>null</c> when the caller has nothing to do.</param>
/// <param name="Since">The instant this has been waiting from, where one is recorded.</param>
/// <param name="ScheduledAt">Local time without a zone, sent back exactly as read when a visit is moved (D121).</param>
/// <param name="DueDate">An invoice's calendar date.</param>
/// <param name="InvoicedAmount">A Project's invoices without the voided ones, as in its own balance (BR-3).</param>
public sealed record BoardItemDto(
    BoardItemKind Kind,
    int Id,
    int LeadId,
    int? InspectionId,
    int? AngebotId,
    int? ProjectId,
    string CustomerName,
    BoardStation Station,
    BoardTurn Turn,
    BoardStep? Step,
    DateTime? Since,
    DateTime? ScheduledAt,
    DateTime? DueDate,
    string? InspectorName,
    decimal? Amount,
    decimal? InvoicedAmount,
    bool HasPhone,
    bool HasEmail,
    bool IsOnHold,
    bool IsVisitToday);
