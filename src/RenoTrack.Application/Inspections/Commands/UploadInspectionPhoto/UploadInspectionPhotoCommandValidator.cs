using FluentValidation;
using RenoTrack.Application.Common.Photos;
using RenoTrack.Domain.Entities;

namespace RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;

/// <summary>
/// Shape only (CLAUDE.md §5). What the file <em>is</em> counts as shape: it needs no aggregate to answer,
/// and refusing it here keeps an unreadable picture from ever reaching the disk.
/// </summary>
public sealed class UploadInspectionPhotoCommandValidator : AbstractValidator<UploadInspectionPhotoCommand>
{
    public UploadInspectionPhotoCommandValidator()
    {
        RuleFor(c => c.InspectionId).GreaterThan(0);
        RuleFor(c => c.UploadedByInspectorId).GreaterThan(0);

        RuleFor(c => c.Caption)
            .Must(caption => caption is null || caption.Trim().Length <= InspectionPhoto.MaxCaptionLength)
            .WithMessage($"The caption must not exceed {InspectionPhoto.MaxCaptionLength} characters.");

        RuleFor(c => c.FileContent).MustBeAPhoto();
    }
}
