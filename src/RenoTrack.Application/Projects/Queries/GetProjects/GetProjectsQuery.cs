using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Projects.Dtos;
using RenoTrack.Domain.Enums;

namespace RenoTrack.Application.Projects.Queries.GetProjects;

/// <summary>
/// The Project list: every Project for an Admin, their own Leads' Projects for an Inspector (<b>D150</b>).
/// </summary>
/// <remarks>
/// Before Phase 10 a Project was reachable only by id, so the list was unreachable without already
/// knowing every id — a gap `PHASE10_PROGRESS.md` recorded before any of this was built.
/// <para>
/// <c>LeadId</c> narrows the list to what one enquiry became, for the customer's file on the Lead screen
/// (<b>D139</b>). It narrows and never widens: the Inspector's scope applies as well.
/// </para>
/// </remarks>
/// <param name="RequestingInspectorId">
/// <c>null</c> for an Admin. Produced only by the controller's fail-secure helper; never a client value (D61).
/// </param>
public sealed record GetProjectsQuery(
    ProjectStatus? Status,
    int? RequestingInspectorId,
    int Page = Pagination.FirstPage,
    int PageSize = Pagination.DefaultPageSize,
    string? SearchTerm = null,
    int? LeadId = null);

public sealed class GetProjectsQueryValidator : AbstractValidator<GetProjectsQuery>
{
    public GetProjectsQueryValidator()
    {
        RuleFor(q => q.Page).GreaterThanOrEqualTo(Pagination.FirstPage);
        RuleFor(q => q.PageSize).InclusiveBetween(1, Pagination.MaxPageSize);
        RuleFor(q => q.SearchTerm).MaximumLength(Pagination.MaxSearchTermLength);
        RuleFor(q => q.LeadId).GreaterThan(0).When(q => q.LeadId.HasValue);
        RuleFor(q => q.Status).IsInEnum().When(q => q.Status.HasValue);
    }
}

public sealed class GetProjectsQueryHandler(
    IValidator<GetProjectsQuery> validator,
    IProjectQueries projectQueries) : IQueryHandler<GetProjectsQuery, PagedResult<ProjectListItemDto>>
{
    public async Task<PagedResult<ProjectListItemDto>> HandleAsync(
        GetProjectsQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        return await projectQueries.GetPagedAsync(
            query.Status,
            query.SearchTerm,
            query.LeadId,
            query.RequestingInspectorId,
            query.Page,
            query.PageSize,
            cancellationToken);
    }
}
