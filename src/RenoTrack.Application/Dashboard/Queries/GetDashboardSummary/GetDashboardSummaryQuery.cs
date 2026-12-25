using RenoTrack.Application.Angebote;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Invoices;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Dashboard.Queries.GetDashboardSummary;

/// <param name="RequestingInspectorId">
/// <c>null</c> for an Admin. Produced only by the controller's fail-secure helper; never a client value (D61).
/// </param>
public sealed record GetDashboardSummaryQuery(int? RequestingInspectorId);

/// <remarks>
/// The Cockpit used to ask about twenty questions one by one, each a request with its own chance to
/// fail, and one failure blanked the whole page (D129).
/// </remarks>
public sealed class GetDashboardSummaryQueryHandler(
    IDashboardQueries dashboardQueries,
    IInvoiceQueries invoiceQueries,
    TimeProvider timeProvider,
    InvoiceCalendar calendar) : IQueryHandler<GetDashboardSummaryQuery, DashboardSummaryDto>
{
    public async Task<DashboardSummaryDto> HandleAsync(
        GetDashboardSummaryQuery query,
        CancellationToken cancellationToken)
    {
        var today = calendar.TodayAt(timeProvider);
        var isAdmin = query.RequestingInspectorId is null;

        var workload = await dashboardQueries.GetWorkloadAsync(
            query.RequestingInspectorId,
            today,
            AngebotFollowUp.SentBefore(timeProvider),
            cancellationToken);

        // Asked only for the role that may see the answer, and never fetched and then hidden (§23).
        var awaitingProject = isAdmin
            ? await dashboardQueries.GetAwaitingProjectAsync(cancellationToken)
            : null;
        var receivables = isAdmin
            ? await invoiceQueries.GetReceivablesAsync(
                ReceivablesPeriod.For(DateOnly.FromDateTime(today), calendar),
                cancellationToken)
            : null;

        return new DashboardSummaryDto(
            Enum.GetValues<LeadStatus>()
                .Where(status => status != LeadStatus.Disqualified)
                .ToDictionary(status => status, status => workload.Leads.GetValueOrDefault(status)),
            workload.InReview,
            workload.AwaitingDecision,
            workload.FollowUpDue,
            workload.DraftAngebote,
            workload.ChangesRequestedAngebote,
            awaitingProject,
            workload.OverdueVisits,
            workload.ActiveProjects,
            receivables);
    }
}
