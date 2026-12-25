using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Queries.GetDashboardSummary;
using RenoTrack.Application.Tests.Fakes;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Tests.Dashboard;

public sealed class GetDashboardSummaryQueryHandlerTests
{
    private readonly FakeDashboardQueries _dashboard = new();
    private readonly FakeInvoiceQueries _invoices = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 7, 31, 22, 30, 0, TimeSpan.Zero));

    private GetDashboardSummaryQueryHandler Handler() =>
        new(_dashboard, _invoices, _clock, InvoiceCalendar.ForEuropeBerlin());

    [Fact]
    public async Task An_admin_gets_the_money_and_the_quotes_awaiting_a_project()
    {
        var summary = await Handler().HandleAsync(new GetDashboardSummaryQuery(null), default);

        Assert.NotNull(summary.Receivables);
        Assert.Equal(2, summary.AwaitingProject!.Count);

        // 22:30 UTC on 31 July is 1 August in Germany.
        var call = Assert.Single(_dashboard.WorkloadCalls);
        Assert.Null(call.InspectorId);
        Assert.Equal(new DateTime(2026, 8, 1), call.Today);
        Assert.Equal(new DateTime(2026, 7, 24, 22, 30, 0), call.UnansweredSince);
    }

    /// <summary>PermissionMatrix.md §5: not asked for, and not merely left out of the answer.</summary>
    [Fact]
    public async Task For_an_inspector_the_money_is_never_even_queried()
    {
        var summary = await Handler().HandleAsync(new GetDashboardSummaryQuery(5), default);

        Assert.Null(summary.Receivables);
        Assert.Null(summary.AwaitingProject);
        Assert.Empty(_invoices.ReceivablesCalls);
        Assert.Equal(0, _dashboard.AwaitingProjectCallCount);
        Assert.Equal(5, Assert.Single(_dashboard.WorkloadCalls).InspectorId);
    }

    [Fact]
    public async Task Every_status_but_disqualified_has_a_number()
    {
        _dashboard.Workload = _dashboard.Workload with
        {
            Leads = new Dictionary<LeadStatus, int> { [LeadStatus.New] = 3, [LeadStatus.Disqualified] = 9 },
        };

        var summary = await Handler().HandleAsync(new GetDashboardSummaryQuery(null), default);

        Assert.Equal(3, summary.Leads[LeadStatus.New]);
        Assert.Equal(0, summary.Leads[LeadStatus.Won]);
        Assert.DoesNotContain(LeadStatus.Disqualified, summary.Leads.Keys);
        Assert.Equal(Enum.GetValues<LeadStatus>().Length - 1, summary.Leads.Count);
    }
}
