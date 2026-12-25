using FluentValidation;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Application.Projects.Dtos;

namespace RenoTrack.Application.Projects.Queries.GetProjectInvoiceBalance;

/// <summary>
/// BR-3's running total for one Project (Sequence Diagram §8, Wireframes E1/E2): what was agreed,
/// what has been invoiced so far, and the difference.
/// </summary>
/// <param name="RequestingInspectorId">
/// <c>null</c> for an Admin. An Inspector reads only Projects of Leads assigned to them (<b>D150</b>).
/// </param>
public sealed record GetProjectInvoiceBalanceQuery(int ProjectId, int? RequestingInspectorId);

public sealed class GetProjectInvoiceBalanceQueryValidator : AbstractValidator<GetProjectInvoiceBalanceQuery>
{
    public GetProjectInvoiceBalanceQueryValidator()
    {
        RuleFor(q => q.ProjectId).GreaterThan(0);
    }
}

/// <summary>
/// Reads through <see cref="IProjectQueries"/> — a projection, not aggregate hydration (D36). The
/// answer spans two tables and loading a Project plus every one of its Invoices to sum one column
/// would be work with no purpose.
///
/// <para>
/// <b>The handler applies no policy of its own.</b> It does not clamp <c>Remaining</c>, does not
/// flag over-invoicing, and does not reject anything: BR-3's warning *is* the number, and a negative
/// value is the signal. Anything else here would turn a documented warning into behaviour no
/// document describes.
/// </para>
/// </summary>
public sealed class GetProjectInvoiceBalanceQueryHandler(
    IValidator<GetProjectInvoiceBalanceQuery> validator,
    IProjectQueries projectQueries,
    ProjectAccess projectAccess) : IQueryHandler<GetProjectInvoiceBalanceQuery, ProjectInvoiceBalanceDto>
{
    public async Task<ProjectInvoiceBalanceDto> HandleAsync(
        GetProjectInvoiceBalanceQuery query,
        CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        // Null means Admin, who may read every Project (D150).
        if (query.RequestingInspectorId is { } inspectorId)
        {
            await projectAccess.EnsureReadableByAsync(query.ProjectId, inspectorId, cancellationToken);
        }

        return await projectQueries.GetInvoiceBalanceAsync(query.ProjectId, cancellationToken)
            ?? throw new NotFoundException(nameof(Domain.Entities.Project), query.ProjectId);
    }
}
