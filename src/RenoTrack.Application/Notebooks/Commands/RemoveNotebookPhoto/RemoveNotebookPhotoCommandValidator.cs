using FluentValidation;

namespace RenoTrack.Application.Notebooks.Commands.RemoveNotebookPhoto;

public sealed class RemoveNotebookPhotoCommandValidator : AbstractValidator<RemoveNotebookPhotoCommand>
{
    public RemoveNotebookPhotoCommandValidator()
    {
        RuleFor(c => c.LeadId).GreaterThan(0);
        RuleFor(c => c.PhotoId).GreaterThan(0);
    }
}
