using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Board;
using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Dashboard.Queries.GetBoard;

/// <param name="RequestingInspectorId">
/// <c>null</c> for an Admin. Produced only by the controller's fail-secure helper; never a client value (D61).
/// </param>
public sealed record GetBoardQuery(int? RequestingInspectorId);

public sealed class GetBoardQueryHandler(BoardReader reader) : IQueryHandler<GetBoardQuery, BoardDto>
{
    public async Task<BoardDto> HandleAsync(GetBoardQuery query, CancellationToken cancellationToken)
    {
        var items = await reader.ReadAsync(query.RequestingInspectorId, cancellationToken);
        var byStation = items.ToLookup(item => item.Station);

        return new BoardDto(
            [
                .. BoardRules.StationsFor(forOffice: query.RequestingInspectorId is null)
                    .Select(station => new BoardStationDto(
                        station,
                        byStation[station].Count(),
                        byStation[station].Count(item => item.Step is not null),
                        [.. byStation[station].Take(BoardRules.StationLength)])),
            ],
            BoardComposer.Queue(items),
            Enum.GetValues<BoardTurn>().ToDictionary(turn => turn, turn => items.Count(item => item.Turn == turn)));
    }
}
