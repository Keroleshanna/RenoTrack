using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Interfaces;

namespace RenoTrack.Application.Accounts.Queries.GetStaffAccounts;

/// <summary>
/// Every staff account, for the Admin's account screen (D117). Admin-only at the API, because it
/// carries each account's login email — <c>GET /api/v1/users</c>, which both roles read, does not.
/// </summary>
public sealed record GetStaffAccountsQuery;

public sealed class GetStaffAccountsQueryHandler(IStaffAccountService accounts)
    : IQueryHandler<GetStaffAccountsQuery, IReadOnlyList<StaffAccountDto>>
{
    public Task<IReadOnlyList<StaffAccountDto>> HandleAsync(GetStaffAccountsQuery query, CancellationToken cancellationToken) =>
        accounts.GetAllAsync(cancellationToken);
}
