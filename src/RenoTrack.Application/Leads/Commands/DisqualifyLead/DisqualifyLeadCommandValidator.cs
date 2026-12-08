using FluentValidation;

namespace RenoTrack.Application.Leads.Commands.DisqualifyLead;

/// <summary>
/// Shape only (CLAUDE.md §5). <c>IsInEnum</c> matters because the JSON converter also accepts
/// numbers, including ones that name no member.
/// </summary>
public sealed class DisqualifyLeadCommandValidator : AbstractValidator<DisqualifyLeadCommand>
{
    public DisqualifyLeadCommandValidator()
    {
        RuleFor(c => c.LeadId).GreaterThan(0);
        RuleFor(c => c.Reason).IsInEnum();
        RuleFor(c => c.ExpectedStatus).IsInEnum();
        RuleFor(c => c.DisqualifiedByAdminId).GreaterThan(0);
    }
}
