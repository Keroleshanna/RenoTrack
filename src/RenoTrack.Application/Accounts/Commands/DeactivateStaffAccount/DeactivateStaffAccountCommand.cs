using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;

/// <summary>
/// An Admin deactivates an Inspector account (D117). The account can no longer log in or refresh;
/// an access token already issued keeps working until it expires (at most <c>Jwt:AccessTokenMinutes</c>
/// — the accepted, documented tail). Nothing the Inspector owns is reassigned.
/// </summary>
public sealed record DeactivateStaffAccountCommand(int UserId, int PerformedByAdminId);

public sealed class DeactivateStaffAccountCommandValidator : AbstractValidator<DeactivateStaffAccountCommand>
{
    public DeactivateStaffAccountCommandValidator()
    {
        RuleFor(c => c.UserId).GreaterThan(0);
        RuleFor(c => c.PerformedByAdminId).GreaterThan(0);
    }
}
