using FluentValidation;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Leads.Commands.UpdateLeadNotes;

/// <summary>Shape validation only (CLAUDE.md §5).</summary>
public sealed class UpdateLeadNotesCommandValidator : AbstractValidator<UpdateLeadNotesCommand>
{
    public UpdateLeadNotesCommandValidator()
    {
        RuleFor(c => c.LeadId).GreaterThan(0);
        RuleFor(c => c.PerformedByUserId).GreaterThan(0);
        RuleFor(c => c.Notes).MaximumLength(Lead.MaxNotesLength);
    }
}
