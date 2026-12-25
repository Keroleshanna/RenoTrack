using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Projects.Dtos;

namespace RenoTrack.Application.Projects.Queries.GetProjectById;

/// <summary>
/// Reads one Project with its originating context (SRS FR-7.4, Wireframe E1).
/// </summary>
/// <param name="RequestingInspectorId">
/// <c>null</c> for an Admin. An Inspector reads only Projects of Leads assigned to them (<b>D150</b>).
/// </param>
public sealed record GetProjectByIdQuery(int Id, int? RequestingInspectorId);

public sealed class GetProjectByIdQueryValidator : AbstractValidator<GetProjectByIdQuery>
{
    public GetProjectByIdQueryValidator()
    {
        RuleFor(q => q.Id).GreaterThan(0);
    }
}

/// <summary>
/// Reads through <see cref="IProjectQueries"/> — a DTO projection — rather than through
/// <c>IProjectRepository</c>: the response spans three tables (Projects, Customers, Angebote), so
/// hydrating aggregates to then read four fields off them would be work with no purpose (D36).
/// </summary>
public sealed class GetProjectByIdQueryHandler(
    IValidator<GetProjectByIdQuery> validator,
    IProjectQueries projectQueries,
    ProjectAccess projectAccess,
    TimeProvider timeProvider,
    InvoiceCalendar calendar) : IQueryHandler<GetProjectByIdQuery, ProjectDetailDto>
{
    public async Task<ProjectDetailDto> HandleAsync(GetProjectByIdQuery query, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        // Null means Admin, who may read every Project (D150).
        if (query.RequestingInspectorId is { } inspectorId)
        {
            await projectAccess.EnsureReadableByAsync(query.Id, inspectorId, cancellationToken);
        }

        return await projectQueries.GetByIdAsync(query.Id, calendar.TodayAt(timeProvider), cancellationToken)
            ?? throw new NotFoundException(nameof(Domain.Entities.Project), query.Id);
    }
}
