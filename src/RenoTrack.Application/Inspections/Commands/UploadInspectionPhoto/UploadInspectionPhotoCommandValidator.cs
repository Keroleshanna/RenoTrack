using FluentValidation;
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

        // Named "File", as the caller sent it, so the message lands on the right field.
        RuleFor(c => c.FileContent)
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .Must(content => content.Length <= PhotoContent.MaxBytes)
            .WithMessage($"A photo must not be larger than {PhotoContent.MaxBytes / (1024 * 1024)} MB.")
            .Must(content => PhotoContent.ExtensionOf(content) is not null)
            .WithMessage("A photo must be a JPEG, PNG or WebP picture.")
            .OverridePropertyName("File");
    }
}
