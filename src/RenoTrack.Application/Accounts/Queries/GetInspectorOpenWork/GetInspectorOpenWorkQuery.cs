using FluentValidation;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Queries.GetInspectorOpenWork;

/// <summary>
/// What an Inspector still holds, read before an Admin confirms their deactivation (D117, D83).
/// Same refusal order as the account commands: 404 for an unknown account, 409 for a non-Inspector.
/// </summary>
public sealed record GetInspectorOpenWorkQuery(int UserId);

public sealed class GetInspectorOpenWorkQueryValidator : AbstractValidator<GetInspectorOpenWorkQuery>
{
    public GetInspectorOpenWorkQueryValidator()
    {
        RuleFor(q => q.UserId).GreaterThan(0);
    }
}

public sealed class GetInspectorOpenWorkQueryHandler(
    IValidator<GetInspectorOpenWorkQuery> validator,
    IStaffAccountService accounts) : IQueryHandler<GetInspectorOpenWorkQuery, InspectorOpenWorkDto>
{
    public async Task<InspectorOpenWorkDto> HandleAsync(GetInspectorOpenWorkQuery query, CancellationToken cancellationToken)
    {
        await validator.ValidateAndThrowAsync(query, cancellationToken);

        var account = await StaffAccountRules.LoadManageableInspectorAsync(accounts, query.UserId, cancellationToken);

        return await accounts.GetOpenWorkAsync(account.Id, cancellationToken);
    }
}
