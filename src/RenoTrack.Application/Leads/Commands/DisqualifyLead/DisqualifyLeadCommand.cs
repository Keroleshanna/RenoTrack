using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Leads.Commands.DisqualifyLead;

/// <summary>Ends an enquiry that will not be pursued (FR-2.6, BR-16, D120). Admin <c>F</c>.</summary>
/// <param name="ExpectedStatus">
/// The status the Admin was looking at. Three source states are legal, so without it an Admin with
/// an outdated screen could silently discard a visit someone had just scheduled.
/// </param>
/// <param name="DisqualifiedByAdminId">The acting Admin, from the JWT (D61).</param>
public sealed record DisqualifyLeadCommand(
    int LeadId,
    LeadDisqualificationReason Reason,
    LeadStatus ExpectedStatus,
    int DisqualifiedByAdminId);
