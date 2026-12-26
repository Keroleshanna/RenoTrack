using FluentValidation;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Notebooks.Commands.AddNotebookPhoto;

public sealed class AddNotebookPhotoCommandValidator : AbstractValidator<AddNotebookPhotoCommand>
{
    public AddNotebookPhotoCommandValidator()
    {
        RuleFor(c => c.LeadId).GreaterThan(0);

        RuleFor(c => c.Caption)
            .Must(caption => caption is null || caption.Trim().Length <= NotebookPhoto.MaxCaptionLength)
            .WithMessage($"The caption must not exceed {NotebookPhoto.MaxCaptionLength} characters.");

        RuleFor(c => c.FileContent).MustBeAPhoto();
    }
}
