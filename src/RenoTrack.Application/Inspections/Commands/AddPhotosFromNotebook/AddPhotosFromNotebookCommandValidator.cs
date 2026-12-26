using FluentValidation;

namespace RenoTrack.Application.Inspections.Commands.AddPhotosFromNotebook;

public sealed class AddPhotosFromNotebookCommandValidator : AbstractValidator<AddPhotosFromNotebookCommand>
{
    /// <summary>One request copies this many files at most; the Dashboard sends more in several.</summary>
    public const int MaxPhotos = 50;

    public AddPhotosFromNotebookCommandValidator()
    {
        RuleFor(c => c.InspectionId).GreaterThan(0);
        RuleFor(c => c.AddedByInspectorId).GreaterThan(0);
        RuleFor(c => c.NotebookPhotoIds)
            .NotEmpty()
            .Must(ids => ids is null || ids.Count <= MaxPhotos)
            .WithMessage($"At most {MaxPhotos} photos can be taken over at once.")
            .Must(ids => ids is null || ids.Distinct().Count() == ids.Count)
            .WithMessage("A photo is listed twice.");
    }
}
