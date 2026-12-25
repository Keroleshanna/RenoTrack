using RenoTrack.Application.Angebote.Queries.GetAngebote;
using RenoTrack.Application.Tests.Fakes;

namespace RenoTrack.Application.Tests.Angebote.Queries.GetAngebote;

public class GetAngeboteQueryHandlerTests
{
    private readonly FakeAngebotQueries _queries = new();
    private readonly GetAngeboteQueryHandler _handler;

    public GetAngeboteQueryHandlerTests()
    {
        _handler = new GetAngeboteQueryHandler(new GetAngeboteQueryValidator(), _queries, TimeProvider.System);
    }

    [Fact]
    public async Task TheAwaitingProjectFilterReachesTheQuery()
    {
        await _handler.HandleAsync(new GetAngeboteQuery(null, null, AwaitingProject: true), CancellationToken.None);

        Assert.Equal([true], _queries.AwaitingProjectCalls);
    }

    [Fact]
    public async Task WithoutItEveryAngebotIsListed()
    {
        await _handler.HandleAsync(new GetAngeboteQuery(null, null), CancellationToken.None);

        Assert.Equal([false], _queries.AwaitingProjectCalls);
    }
}
