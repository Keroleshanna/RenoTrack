using FluentValidation;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Commands.SaveNotebookText;

public sealed class SaveNotebookTextCommandValidator : AbstractValidator<SaveNotebookTextCommand>
{
    public SaveNotebookTextCommandValidator()
    {
        RuleFor(c => c.LeadId).GreaterThan(0);
        RuleFor(c => c.Text).NotNull().MaximumLength(LeadNotebook.MaxTextLength);
        RuleFor(c => c.ExpectedVersion).GreaterThanOrEqualTo(0);
    }
}
