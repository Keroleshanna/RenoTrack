using RenoTrack.Application.Angebote;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Dashboard.Queries.GetBoard;

/// <summary>What the board and the list behind one station share, so the two can never disagree.</summary>
public sealed class BoardReader(IBoardQueries boardQueries, TimeProvider timeProvider, InvoiceCalendar calendar)
{
    /// <param name="inspectorId"><c>null</c> for an Admin.</param>
    public async Task<IReadOnlyList<BoardItemDto>> ReadAsync(int? inspectorId, CancellationToken cancellationToken)
    {
        var viewer = new BoardViewer(
            calendar.TodayAt(timeProvider),
            AngebotFollowUp.SentBefore(timeProvider),
            ForOffice: inspectorId is null);

        return BoardComposer.Compose(await boardQueries.GetFactsAsync(inspectorId, cancellationToken), viewer);
    }
}
