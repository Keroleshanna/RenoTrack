using FluentValidation;
using RenoTrack.Application.Angebote;
using RenoTrack.Application.Angebote.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Invoices;
using RenoTrack.Application.Invoices.Dtos;
using RenoTrack.Application.Leads;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Application.Projects;
using RenoTrack.Application.Projects.Dtos;

namespace RenoTrack.Application.Search;

/// <summary>One search box over everything the caller may already list (<b>D134</b>).</summary>
/// <param name="RequestingInspectorId"><c>null</c> for an Admin (D88).</param>
public sealed record GlobalSearchQuery(string SearchTerm, int? RequestingInspectorId);

/// <summary>The best few hits of each kind, with the full number of hits for "show all".</summary>
/// <param name="Invoices"><c>null</c> for an Inspector, who has no invoice permission (PermissionMatrix.md §5).</param>
public sealed record GlobalSearchResultDto(
    PagedResult<LeadDto> Leads,
    PagedResult<AngebotListItemDto> Angebote,
    PagedResult<ProjectListItemDto> Projects,
    PagedResult<InvoiceListItemDto>? Invoices);

public sealed class GlobalSearchQueryValidator : AbstractValidator<GlobalSearchQuery>
{
    /// <summary>One letter matches nearly everything, so it is not a search yet.</summary>
    public const int MinTermLength = 2;

    public GlobalSearchQueryValidator()
    {
        RuleFor(q => q.SearchTerm)
            .NotEmpty()
            .Must(term => term is null || term.Trim().Length >= MinTermLength)
            .WithMessage($"Enter at least {MinTermLength} characters.")
            .MaximumLength(Pagination.MaxSearchTermLength);
    }
}

/// <remarks>
/// It asks the list queries themselves and adds no query of its own, so the search can never find
/// something a list would not show the same person, and "show all" opens the same hits.
/// </remarks>
public sealed class GlobalSearchQueryHandler(
    IValidator<GlobalSearchQuery> validator,
    ILeadQueries leadQueries,
    IAngebotQueries angebotQueries,
    IProjectQueries projectQueries,
    IInvoiceQueries invoiceQueries,
    TimeProvider timeProvider,
    InvoiceCalendar calendar) : IQueryHandler<GlobalSearchQuery, GlobalSearchResultDto>
{
    public const int HitsPerKind = 5;

    public async Task<GlobalSearchResultDto> HandleAsync(
        GlobalSearchQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var inspectorId = query.RequestingInspectorId;

        // One after the other: they share this request's DbContext, which allows one query at a time.
        var leads = await leadQueries.GetPagedAsync(
            status: null, inspectorId, createdFrom: null, createdTo: null, query.SearchTerm,
            Pagination.FirstPage, HitsPerKind, cancellationToken);
        var angebote = await angebotQueries.GetPagedAsync(
            status: null, inspectorId, Pagination.FirstPage, HitsPerKind,
            awaitingProject: false, unansweredSince: null, query.SearchTerm, cancellationToken);
        var projects = await projectQueries.GetPagedAsync(
            status: null, query.SearchTerm, leadId: null, inspectorId,
            Pagination.FirstPage, HitsPerKind, cancellationToken);
        var invoices = inspectorId is null
            ? await invoiceQueries.GetPagedAsync(
                status: null, projectId: null, dueBefore: null, overdueOnly: false, query.SearchTerm,
                calendar.TodayAt(timeProvider), Pagination.FirstPage, HitsPerKind, cancellationToken)
            : null;

        return new GlobalSearchResultDto(leads, angebote, projects, invoices);
    }
}
