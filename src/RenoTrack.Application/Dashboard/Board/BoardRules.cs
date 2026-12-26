using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Dashboard.Board;

/// <param name="Today">The calendar date in Germany (D124).</param>
/// <param name="UnansweredSince">An Angebot sent before this instant is due for a follow-up (D130).</param>
/// <param name="ForOffice">Admin. An Inspector sees the same work from the other side.</param>
public sealed record BoardViewer(DateTime Today, DateTime UnansweredSince, bool ForOffice);

/// <summary>Where one item is drawn and what is to be done about it.</summary>
public sealed record BoardPlacement(BoardStation Station, BoardTurn Turn, BoardStep? Step = null);

/// <summary>
/// The only place that says which station an item stands at and whose move it is (<b>D162</b>).
/// <c>null</c> means it is not on the board.
/// </summary>
/// <remarks>
/// A reading aid, like <c>AngebotFollowUp</c>: nothing here permits or refuses anything. Whether a step
/// may be taken is still the Domain's and the endpoint's answer when it is taken.
/// </remarks>
public static class BoardRules
{
    public const int QueueLength = 20;
    public const int StationLength = 12;

    private static readonly BoardStation[] InspectorStations =
        [BoardStation.Visit, BoardStation.Quote, BoardStation.Deciding, BoardStation.Site];

    /// <summary>Money first, then people who are waiting, then what keeps the work moving.</summary>
    private static readonly BoardStep[] QueueOrder =
    [
        BoardStep.RecordPayment,
        BoardStep.MissedVisit,
        BoardStep.CompleteVisit,
        BoardStep.CreateProject,
        BoardStep.ReviewQuote,
        BoardStep.SendQuote,
        BoardStep.SendInvoice,
        BoardStep.FollowUp,
        BoardStep.ScheduleVisit,
        BoardStep.CompleteProject,
        BoardStep.ReworkQuote,
        BoardStep.WriteQuote,
        BoardStep.FinishDraft,
    ];

    public static IReadOnlyList<BoardStation> StationsFor(bool forOffice) =>
        forOffice ? Enum.GetValues<BoardStation>() : InspectorStations;

    /// <summary>Lower comes first in "Als Nächstes".</summary>
    public static int QueueRank(BoardStep step) => Array.IndexOf(QueueOrder, step);

    /// <summary>An open visit. Late from the day after it, like the list of missed visits (D127).</summary>
    public static BoardPlacement PlaceVisit(DateTime scheduledAt, BoardViewer viewer)
    {
        if (scheduledAt < viewer.Today)
        {
            return new(
                BoardStation.Visit,
                BoardTurn.Overdue,
                viewer.ForOffice ? BoardStep.MissedVisit : BoardStep.CompleteVisit);
        }

        return !viewer.ForOffice && IsToday(scheduledAt, viewer)
            ? new(BoardStation.Visit, BoardTurn.Yours, BoardStep.CompleteVisit)
            : new(BoardStation.Visit, BoardTurn.Team);
    }

    /// <summary>
    /// Whether an open visit takes place today (<b>D163</b>). The board sets such a customer apart from
    /// everybody who is visited later, for both roles. It changes neither the turn nor the step.
    /// </summary>
    public static bool IsToday(DateTime scheduledAt, BoardViewer viewer) => scheduledAt.Date == viewer.Today;

    /// <summary>A Lead that has neither an open visit nor an Angebot.</summary>
    public static BoardPlacement? PlaceLead(LeadStatus status, BoardViewer viewer) => (status, viewer.ForOffice) switch
    {
        (LeadStatus.New, true) => new(BoardStation.New, BoardTurn.Yours, BoardStep.ScheduleVisit),

        // Assigned by hand before a visit was booked. Booking one is the office's move.
        (LeadStatus.New, false) => new(BoardStation.Visit, BoardTurn.Others),
        (LeadStatus.InspectionDone, true) => new(BoardStation.Quote, BoardTurn.Team),
        (LeadStatus.InspectionDone, false) => new(BoardStation.Quote, BoardTurn.Yours, BoardStep.WriteQuote),
        _ => null,
    };

    public static BoardPlacement? PlaceAngebot(
        AngebotStatus status,
        DateTime? sentAt,
        BoardViewer viewer) => viewer.ForOffice
        ? status switch
        {
            AngebotStatus.Draft or AngebotStatus.ChangesRequested => new(BoardStation.Quote, BoardTurn.Team),
            AngebotStatus.InReview => new(BoardStation.Quote, BoardTurn.Yours, BoardStep.ReviewQuote),
            AngebotStatus.ApprovedInternally => new(BoardStation.Quote, BoardTurn.Yours, BoardStep.SendQuote),
            AngebotStatus.Sent when sentAt < viewer.UnansweredSince =>
                new(BoardStation.Deciding, BoardTurn.Yours, BoardStep.FollowUp),
            AngebotStatus.Sent => new(BoardStation.Deciding, BoardTurn.Others),
            AngebotStatus.CustomerApproved => new(BoardStation.Site, BoardTurn.Yours, BoardStep.CreateProject),
            _ => null,
        }
        : status switch
        {
            AngebotStatus.ChangesRequested => new(BoardStation.Quote, BoardTurn.Yours, BoardStep.ReworkQuote),
            AngebotStatus.Draft => new(BoardStation.Quote, BoardTurn.Yours, BoardStep.FinishDraft),
            AngebotStatus.InReview or AngebotStatus.ApprovedInternally => new(BoardStation.Quote, BoardTurn.Others),

            // Only the office records the customer's answer, so a follow-up is not the Inspector's move.
            AngebotStatus.Sent => new(BoardStation.Deciding, BoardTurn.Others),
            AngebotStatus.CustomerApproved => new(BoardStation.Site, BoardTurn.Others),
            _ => null,
        };

    public static BoardPlacement? PlaceProject(
        ProjectStatus status,
        decimal agreedTotal,
        decimal invoiced,
        bool hasUnpaidInvoice,
        BoardViewer viewer) => status switch
        {
            ProjectStatus.Completed => null,
            ProjectStatus.Active when viewer.ForOffice && invoiced >= agreedTotal && !hasUnpaidInvoice =>
                new(BoardStation.Site, BoardTurn.Yours, BoardStep.CompleteProject),
            _ => new(BoardStation.Site, BoardTurn.Team),
        };

    /// <summary>Overdue is the same question <c>InvoiceQueries.Overdue</c> asks (D124).</summary>
    public static BoardPlacement? PlaceInvoice(InvoiceStatus status, DateTime dueDate, BoardViewer viewer) =>
        (viewer.ForOffice, status) switch
        {
            // PermissionMatrix.md §5: an Inspector has no invoices of their own to look after.
            (false, _) => null,
            (_, InvoiceStatus.Draft) => new(BoardStation.Invoice, BoardTurn.Yours, BoardStep.SendInvoice),
            (_, InvoiceStatus.Sent or InvoiceStatus.Overdue) => dueDate < viewer.Today
                ? new(BoardStation.Invoice, BoardTurn.Overdue, BoardStep.RecordPayment)
                : new(BoardStation.Invoice, BoardTurn.Others),
            _ => null,
        };
}
