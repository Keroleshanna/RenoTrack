using FluentValidation;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Angebote.Commands.UpdateAngebotSection;

public sealed class UpdateAngebotSectionCommandValidator : AbstractValidator<UpdateAngebotSectionCommand>
{
    public UpdateAngebotSectionCommandValidator()
    {
        RuleFor(c => c.AngebotId).GreaterThan(0);
        RuleFor(c => c.SectionId).GreaterThan(0);
        RuleFor(c => c.Title).NotEmpty().MaximumLength(AngebotSection.MaxTitleLength);
        RuleFor(c => c.Position).GreaterThan(0);
        RuleFor(c => c.ExpectedVersion).GreaterThanOrEqualTo(0);
        RuleFor(c => c.RequestingInspectorId).GreaterThan(0).When(c => c.RequestingInspectorId is not null);
        RuleFor(c => c.PerformedByUserId).GreaterThan(0);
    }
}
