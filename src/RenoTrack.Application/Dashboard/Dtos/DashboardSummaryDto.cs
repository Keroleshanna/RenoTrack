using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Dashboard.Dtos;

/// <summary>A number of Angebote and what they add up to.</summary>
public sealed record AngebotTotalDto(int Count, decimal Gross);

/// <summary>
/// The Cockpit's figures in one read (<b>D129</b>), scoped like the lists they link to.
/// </summary>
/// <param name="Leads">Leads per status; a status with none is 0. <c>Disqualified</c> is left out (BR-16).</param>
/// <param name="FollowUpDue">Sent and unanswered for longer than <c>AngebotFollowUp.WaitingDays</c> (D130).</param>
/// <param name="AwaitingProject">Accepted Angebote without a Project. Only an Admin converts, so <c>null</c> for an Inspector.</param>
/// <param name="OverdueVisits">Open visits whose day is over (D127).</param>
/// <param name="Receivables"><c>null</c> for an Inspector: PermissionMatrix.md §5 gives that role no invoices.</param>
public sealed record DashboardSummaryDto(
    IReadOnlyDictionary<LeadStatus, int> Leads,
    AngebotTotalDto InReview,
    AngebotTotalDto AwaitingDecision,
    AngebotTotalDto FollowUpDue,
    int DraftAngebote,
    int ChangesRequestedAngebote,
    AngebotTotalDto? AwaitingProject,
    int OverdueVisits,
    int ActiveProjects,
    ReceivablesSummaryDto? Receivables);

/// <summary>The figures every role has. <see cref="DashboardSummaryDto"/> adds the Admin-only ones.</summary>
public sealed record DashboardWorkload(
    IReadOnlyDictionary<LeadStatus, int> Leads,
    AngebotTotalDto InReview,
    AngebotTotalDto AwaitingDecision,
    AngebotTotalDto FollowUpDue,
    int DraftAngebote,
    int ChangesRequestedAngebote,
    int OverdueVisits,
    int ActiveProjects);
