using RenoTrack.Domain.Enums;
using RenoTrack.Application.Common;
using RenoTrack.Application.Projects;
using RenoTrack.Application.Projects.Dtos;

namespace RenoTrack.Application.Tests.Fakes;

/// <summary>
/// Promoted out of <c>GetProjectByIdQueryHandlerTests</c> in Phase 8 Slice 3, when a second handler
/// (<c>GetProjectInvoiceBalanceQueryHandler</c>) needed the same interface — the same
/// third-occurrence discipline D28 applied to <c>IOwnershipValidator</c>, one interface earlier.
/// </summary>
public sealed class FakeProjectQueries : IProjectQueries
{
    private readonly Dictionary<int, ProjectDetailDto> _projects = [];
    private readonly Dictionary<int, ProjectInvoiceBalanceDto> _balances = [];

    public void Seed(ProjectDetailDto project) => _projects[project.Id] = project;

    public void Seed(ProjectInvoiceBalanceDto balance) => _balances[balance.ProjectId] = balance;

    public Task<ProjectDetailDto?> GetByIdAsync(int id, DateTime today, CancellationToken cancellationToken)
    {
        TodayCalls.Add(today);
        return Task.FromResult(_projects.GetValueOrDefault(id));
    }

    public List<DateTime> TodayCalls { get; } = [];

    public List<string?> SearchTerms { get; } = [];

    public Task<ProjectInvoiceBalanceDto?> GetInvoiceBalanceAsync(int projectId, CancellationToken cancellationToken) =>
        Task.FromResult(_balances.GetValueOrDefault(projectId));

    /// <summary>Records the list call's filter and paging, and returns a canned page.</summary>
    public List<(ProjectStatus? Status, int Page, int PageSize)> PagedCalls { get; } = [];

    public List<int?> PagedScopes { get; } = [];

    /// <summary>The Lead behind each Project, by Project id.</summary>
    public Dictionary<int, int> LeadIds { get; } = [];

    public Task<int?> GetLeadIdAsync(int projectId, CancellationToken cancellationToken) =>
        Task.FromResult<int?>(LeadIds.TryGetValue(projectId, out var leadId) ? leadId : null);

    public PagedResult<ProjectListItemDto> PagedResult { get; set; } = new([], 1, 25, 0);

    public Task<PagedResult<ProjectListItemDto>> GetPagedAsync(
        ProjectStatus? status,
        string? searchTerm,
        int? leadId,
        int? requestingInspectorId,
        int page,
        int pageSize,
        CancellationToken cancellationToken)
    {
        PagedCalls.Add((status, page, pageSize));
        SearchTerms.Add(searchTerm);
        PagedScopes.Add(requestingInspectorId);
        return Task.FromResult(PagedResult);
    }
}
