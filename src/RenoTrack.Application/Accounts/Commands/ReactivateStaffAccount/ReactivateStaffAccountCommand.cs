using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;

/// <summary>
/// An Admin reactivates an Inspector account (D117 decision 5), so a mistaken deactivation can be
/// undone. The Inspector logs in with their existing password; reactivation does not reset it.
/// </summary>
public sealed record ReactivateStaffAccountCommand(int UserId, int PerformedByAdminId);

public sealed class ReactivateStaffAccountCommandValidator : AbstractValidator<ReactivateStaffAccountCommand>
{
    public ReactivateStaffAccountCommandValidator()
    {
        RuleFor(c => c.UserId).GreaterThan(0);
        RuleFor(c => c.PerformedByAdminId).GreaterThan(0);
    }
}
