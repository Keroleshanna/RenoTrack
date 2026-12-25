using RenoTrack.Application.Angebote.Dtos;

namespace RenoTrack.Application.Angebote;

/// <summary>
/// Read-side access to Angebote, bypassing aggregate hydration (D36). Grows on demand, exactly like
/// every repository interface in this project (CLAUDE.md §4).
/// </summary>
public interface IAngebotQueries
{
    /// <summary>
    /// Every Angebot belonging to one Lead, newest first.
    /// </summary>
    /// <param name="requestingInspectorId">
    /// The Inspector whose scope applies, or <see langword="null"/> for an Admin ("F" in
    /// PermissionMatrix.md §3–4). A collection read is scoped by a <c>WHERE</c> clause rather than
    /// by <c>IOwnershipValidator</c>, because ownership-checking a collection after loading would
    /// mean loading everything first (CLAUDE.md §22).
    /// </param>
    Task<IReadOnlyList<AngebotDto>> GetForLeadAsync(
        int leadId,
        int? requestingInspectorId,
        CancellationToken cancellationToken);

    /// <summary>
    /// One line item, found by its own id. Needed by FR-4.10 "save as Catalog item", whose route
    /// (<c>POST /api/v1/angebot-items/{id}/save-as-catalog-item</c>) names the item alone.
    /// </summary>
    /// <remarks>
    /// A read rather than a repository load: the caller copies values out of the item and never
    /// mutates it or its Angebot, so hydrating the whole aggregate to reach one child would be work
    /// with no purpose. Access needs no scope parameter — PermissionMatrix.md §3 marks this action
    /// "F" for Inspectors, since the Catalog is shared company-wide rather than per-Lead.
    /// </remarks>
    Task<ItemDto?> GetItemAsync(int itemId, CancellationToken cancellationToken);

    /// <summary>
    /// Every Angebot in the system, optionally filtered by status — the cross-Lead read the Angebote
    /// workspace and the Cockpit's decision queue need.
    /// </summary>
    /// <remarks>
    /// Distinct from <see cref="GetForLeadAsync"/> rather than a generalisation of it, because the
    /// two answer different questions and return different shapes: that one is a Lead's own bounded
    /// history (unpaged, since StateMachine.md §2.4 allows one non-terminal Angebot per Lead), this
    /// one is an open collection across every Lead and is therefore paged and carries the customer's
    /// name.
    /// </remarks>
    /// <param name="requestingInspectorId">
    /// The Inspector whose scope applies, or <see langword="null"/> for an Admin. Same rule as
    /// <see cref="GetForLeadAsync"/>: scoping a collection is a <c>WHERE</c> clause, and the value
    /// comes from the token rather than the caller (D61).
    /// </param>
    /// <param name="awaitingProject">
    /// Only accepted Angebote that have not been turned into a Project yet — the Cockpit's
    /// "Angenommen – Projekt anlegen". Combined with <paramref name="status"/> like any filter.
    /// </param>
    /// <param name="unansweredSince">
    /// Only Angebote still <c>Sent</c> that went out before this instant; see <see cref="AngebotFollowUp"/>.
    /// </param>
    /// <param name="searchTerm">Part of the Angebot number or the Lead's name.</param>
    Task<Common.PagedResult<AngebotListItemDto>> GetPagedAsync(
        Domain.Enums.AngebotStatus? status,
        int? requestingInspectorId,
        int page,
        int pageSize,
        bool awaitingProject,
        DateTime? unansweredSince,
        string? searchTerm,
        CancellationToken cancellationToken);

    /// <summary>
    /// The Project this Angebot became, or <see langword="null"/>. The Angebot has no such field: the
    /// link is <c>Project.AngebotId</c>, so only a read can answer it from this side.
    /// </summary>
    /// <param name="requestingInspectorId">
    /// <c>null</c> for an Admin. An Inspector is told only of a Project they may open (<b>D150</b>).
    /// </param>
    Task<int?> GetProjectIdAsync(int angebotId, int? requestingInspectorId, CancellationToken cancellationToken);
}
