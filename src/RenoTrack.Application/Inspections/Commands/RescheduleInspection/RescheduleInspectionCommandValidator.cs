using FluentValidation;

namespace RenoTrack.Application.Inspections.Commands.RescheduleInspection;

/// <summary>
/// Shape only (CLAUDE.md §5). An unchanged time is refused here: nothing would be written, and the
/// audit trail would claim a move. No rule requires a future date, as in scheduling.
/// </summary>
public sealed class RescheduleInspectionCommandValidator : AbstractValidator<RescheduleInspectionCommand>
{
    public RescheduleInspectionCommandValidator()
    {
        RuleFor(c => c.InspectionId).GreaterThan(0);
        RuleFor(c => c.ScheduledAt).NotEqual(default(DateTime));
        RuleFor(c => c.ExpectedScheduledAt).NotEqual(default(DateTime));
        RuleFor(c => c.ScheduledAt)
            .NotEqual(c => c.ExpectedScheduledAt)
            .When(c => c.ScheduledAt != default)
            .WithMessage("The new appointment must differ from the current one.");
        RuleFor(c => c.RescheduledByAdminId).GreaterThan(0);
    }
}
