using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.RemoveStaffAccount;

/// <summary>An Admin removes an Inspector who has left the company.</summary>
public sealed record RemoveStaffAccountCommand(int UserId, int PerformedByAdminId);

/// <summary>What happened to the account: deleted outright, or kept hidden for its history.</summary>
public sealed record RemoveStaffAccountResult(bool Deleted);

public sealed class RemoveStaffAccountCommandValidator : AbstractValidator<RemoveStaffAccountCommand>
{
    public RemoveStaffAccountCommandValidator()
    {
        RuleFor(c => c.UserId).GreaterThan(0);
        RuleFor(c => c.PerformedByAdminId).GreaterThan(0);
    }
}
