using RenoTrack.Application.Projects.Dtos;

namespace RenoTrack.Application.Projects;

/// <summary>
/// Read-side access to Projects, bypassing aggregate hydration (D36). Grows on demand, exactly like
/// every repository interface in this project (CLAUDE.md §4) — one method today, because one
/// endpoint needs one shape.
///
/// <para>
/// Lives here rather than in <c>Common/Interfaces</c> because its return type is a feature DTO, so
/// <c>Common</c> would otherwise depend on a feature folder — the same reasoning as
/// <c>ILeadQueries</c> and <c>IAngebotQueries</c> (D23).
/// </para>
/// </summary>
public interface IProjectQueries
{
    /// <summary>
    /// One Project with the originating context Wireframe E1 renders, or <see langword="null"/> if
    /// no such Project exists.
    ///
    /// <para>
    /// <b>It does not scope.</b> The handler has already asked <c>ProjectAccess</c> whether this caller
    /// may read the Project (<b>D150</b>).
    /// </para>
    /// </summary>
    /// <param name="today">The date that decides which of the Project's invoices are overdue (D124).</param>
    Task<ProjectDetailDto?> GetByIdAsync(int id, DateTime today, CancellationToken cancellationToken);

    /// <summary>
    /// BR-3's running total for one Project — agreed, already invoiced, and the difference — or
    /// <see langword="null"/> if no such Project exists. Sequence Diagram §8.
    ///
    /// <para>
    /// <b><c>AlreadyInvoiced</c> excludes <c>Void</c> invoices and nothing else.</b>
    /// StateMachine.md §3.3's side-effect column says a voided invoice is "excluded from
    /// 'remaining balance' math going forward"; no document excludes any other status, so a
    /// <c>Draft</c> invoice counts exactly as a <c>Paid</c> one does.
    /// </para>
    /// <para>
    /// <b>It does not scope</b>, for the same reason <see cref="GetByIdAsync"/> does not.
    /// </para>
    /// </summary>
    Task<ProjectInvoiceBalanceDto?> GetInvoiceBalanceAsync(int projectId, CancellationToken cancellationToken);

    /// <summary>The Lead a Project grew out of, or <see langword="null"/> if no such Project exists.</summary>
    Task<int?> GetLeadIdAsync(int projectId, CancellationToken cancellationToken);

    /// <summary>
    /// Projects, newest first, optionally filtered by status — the list the Projekte workspace and
    /// the Cockpit need. Before Phase 10 a Project was reachable only by id.
    /// </summary>
    /// <param name="requestingInspectorId">
    /// <c>null</c> for an Admin. Otherwise only Projects whose Lead is assigned to this Inspector (<b>D150</b>).
    /// </param>
    Task<Common.PagedResult<ProjectListItemDto>> GetPagedAsync(
        Domain.Enums.ProjectStatus? status,
        string? searchTerm,
        int? leadId,
        int? requestingInspectorId,
        int page,
        int pageSize,
        CancellationToken cancellationToken);
}
