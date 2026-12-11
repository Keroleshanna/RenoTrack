using FluentValidation;
using RenoTrack.Application.Angebote.Commands.RecordAngebotDecision;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Angebote.Commands.RecordAngebotDecisionByStaff;

/// <summary>
/// The Admin records the customer's decision on a sent Angebot, given by phone, mail or in person
/// rather than through the token link. The same Domain transition as the customer's own decision
/// (Angebot → CustomerApproved/CustomerRejected, Lead → Won/Lost); the audit names the Admin.
/// </summary>
public sealed record RecordAngebotDecisionByStaffCommand(
    int AngebotId,
    CustomerDecision Decision,
    string? Reason,
    int RecordedByAdminId);

public sealed class RecordAngebotDecisionByStaffCommandValidator
    : AbstractValidator<RecordAngebotDecisionByStaffCommand>
{
    public RecordAngebotDecisionByStaffCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.RecordedByAdminId).GreaterThan(0);
        RuleFor(c => c.Decision).IsInEnum();
        RuleFor(c => c.Reason).MaximumLength(Angebot.MaxDecisionReasonLength);

        // Same rule as the customer's own decision: an approval carries no reason.
        RuleFor(c => c.Reason)
            .Must(string.IsNullOrWhiteSpace)
            .When(c => c.Decision == CustomerDecision.Approve)
            .WithMessage("A reason may only be given when rejecting an Angebot.");
    }
}
