using RenoTrack.Application.Common;

namespace RenoTrack.Application.Leads.Dtos;

/// <summary>
/// One event in a Lead's history, from the first enquiry to the paid invoice (SRS FR-2.5, D133).
/// </summary>
/// <param name="EntityType"><c>Lead</c>, <c>Angebot</c>, <c>Project</c>, <c>Customer</c> or <c>Invoice</c>.</param>
/// <param name="Reference">The document's number, for an Angebot or an Invoice.</param>
/// <param name="ActorName"><c>null</c> when the customer or the website acted.</param>
/// <param name="Note">
/// What a person wrote as the reason. The audit row's own <c>details</c> is English text for an
/// administrator's log and is never sent.
/// </param>
/// <param name="VisitMovedFrom">A local wall-clock time without a zone, like every appointment (D121).</param>
public sealed record LeadTimelineEntryDto(
    int Id,
    DateTime At,
    AuditAction Action,
    string EntityType,
    int EntityId,
    string? Reference,
    string? ActorName,
    string? Note,
    DateTime? VisitMovedFrom,
    DateTime? VisitMovedTo);
