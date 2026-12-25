using RenoTrack.Application.Dashboard;
using RenoTrack.Application.Dashboard.Dtos;

namespace RenoTrack.Application.Tests.Fakes;

/// <summary>Records which scope and dates reached the query; the counting is SQL and tested there.</summary>
public sealed class FakeDashboardQueries : IDashboardQueries
{
    private static readonly AngebotTotalDto None = new(0, 0m);

    public DashboardWorkload Workload { get; set; } =
        new(new Dictionary<Domain.Enums.LeadStatus, int>(), None, None, None, 0, 0, 0, 0);

    public List<(int? InspectorId, DateTime Today, DateTime UnansweredSince)> WorkloadCalls { get; } = [];

    public int AwaitingProjectCallCount { get; private set; }

    public Task<DashboardWorkload> GetWorkloadAsync(
        int? inspectorId, DateTime today, DateTime unansweredSince, CancellationToken cancellationToken)
    {
        WorkloadCalls.Add((inspectorId, today, unansweredSince));
        return Task.FromResult(Workload);
    }

    public Task<AngebotTotalDto> GetAwaitingProjectAsync(CancellationToken cancellationToken)
    {
        AwaitingProjectCallCount++;
        return Task.FromResult(new AngebotTotalDto(2, 500m));
    }
}
