using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Application.Leads.Dtos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Leads.Queries.GetLeadTimeline;

/// <param name="RequestingInspectorId"><c>null</c> for an Admin (D88).</param>
public sealed record GetLeadTimelineQuery(int LeadId, int? RequestingInspectorId);

public sealed class GetLeadTimelineQueryValidator : AbstractValidator<GetLeadTimelineQuery>
{
    public GetLeadTimelineQueryValidator()
    {
        RuleFor(q => q.LeadId).GreaterThan(0);
    }
}

/// <remarks>
/// PermissionMatrix.md §1, "View Lead activity/audit timeline": the same scope as the Lead itself, so the
/// Lead is loaded and checked exactly as <c>GetLeadByIdQueryHandler</c> does.
/// </remarks>
public sealed class GetLeadTimelineQueryHandler(
    IValidator<GetLeadTimelineQuery> validator,
    ILeadRepository leadRepository,
    IOwnershipValidator ownershipValidator,
    ILeadTimelineQueries timelineQueries)
    : IQueryHandler<GetLeadTimelineQuery, IReadOnlyList<LeadTimelineEntryDto>>
{
    public async Task<IReadOnlyList<LeadTimelineEntryDto>> HandleAsync(
        GetLeadTimelineQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var lead = await leadRepository.GetByIdAsync(query.LeadId, cancellationToken)
            ?? throw new NotFoundException(nameof(Lead), query.LeadId);

        if (query.RequestingInspectorId is { } inspectorId)
        {
            ownershipValidator.EnsureLeadOwnership(lead, inspectorId);
        }

        return await timelineQueries.GetAsync(lead.Id, query.RequestingInspectorId, cancellationToken);
    }
}
