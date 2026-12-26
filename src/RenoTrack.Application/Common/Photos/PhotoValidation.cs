using FluentValidation;

namespace RenoTrack.Application.Common.Photos;

public static class PhotoValidation
{
    /// <summary>Small enough and really a picture. Reported as "File", which is what the caller sent.</summary>
    public static void MustBeAPhoto<T>(this IRuleBuilderInitial<T, Stream> rule) =>
        rule
            .Cascade(CascadeMode.Stop)
            .NotNull()
            .Must(content => content.Length <= PhotoContent.MaxBytes)
            .WithMessage($"A photo must not be larger than {PhotoContent.MaxBytes / (1024 * 1024)} MB.")
            .Must(content => PhotoContent.ExtensionOf(content) is not null)
            .WithMessage("A photo must be a JPEG, PNG or WebP picture.")
            .OverridePropertyName("File");
}
