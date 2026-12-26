using RenoTrack.Application.Dashboard;
using RenoTrack.Application.Dashboard.Board;

namespace RenoTrack.Application.Tests.Fakes;

public sealed class FakeBoardQueries : IBoardQueries
{
    public BoardFacts Facts { get; set; } = new([], [], [], [], []);

    public List<int?> Calls { get; } = [];

    public Task<BoardFacts> GetFactsAsync(int? inspectorId, CancellationToken cancellationToken)
    {
        Calls.Add(inspectorId);
        return Task.FromResult(Facts);
    }
}
