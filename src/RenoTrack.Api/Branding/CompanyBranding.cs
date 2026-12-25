using RenoTrack.Application.Inspections.Commands.UploadInspectionPhoto;

namespace RenoTrack.Api.Branding;

public sealed record BrandingLogo(byte[] Content, string ContentType);

/// <summary>
/// The configured branding, read once at startup (<b>D145</b>).
/// </summary>
/// <remarks>
/// <b>A logo that cannot be used costs the logo, not the start.</b> It is content, not wiring, so the operator gets a
/// warning and the staff see the company's name instead.
/// </remarks>
public sealed class CompanyBranding
{
    public const int MaxLogoBytes = 1024 * 1024;

    private const string LogoKey = $"{BrandingOptions.SectionName}:{nameof(BrandingOptions.LogoPath)}";

    public string? CompanyName { get; private init; }

    public BrandingLogo? Logo { get; private init; }

    /// <summary>Why the configured logo is not shown, or <see langword="null"/>.</summary>
    public string? LogoProblem { get; private init; }

    public static CompanyBranding Load(BrandingOptions options)
    {
        var name = string.IsNullOrWhiteSpace(options.CompanyName) ? null : options.CompanyName.Trim();

        if (name is not null && (name.Length > BrandingOptions.MaxCompanyNameLength || name.Any(char.IsControl)))
        {
            throw new InvalidOperationException(
                $"Configuration '{BrandingOptions.SectionName}:{nameof(BrandingOptions.CompanyName)}' must be one line " +
                $"of at most {BrandingOptions.MaxCompanyNameLength} characters.");
        }

        var (logo, problem) = string.IsNullOrWhiteSpace(options.LogoPath) ? (null, null) : ReadLogo(options.LogoPath.Trim());

        return new CompanyBranding { CompanyName = name, Logo = logo, LogoProblem = problem };
    }

    private static (BrandingLogo? Logo, string? Problem) ReadLogo(string path)
    {
        try
        {
            using var file = File.OpenRead(path);

            if (file.Length > MaxLogoBytes)
            {
                return (null, $"'{LogoKey}' is larger than 1 MB.");
            }

            var contentType = PhotoContent.ExtensionOf(file) switch
            {
                ".jpg" => "image/jpeg",
                ".png" => "image/png",
                ".webp" => "image/webp",
                _ => null,
            };

            if (contentType is null)
            {
                return (null, $"'{LogoKey}' is not a JPEG, PNG or WebP picture.");
            }

            var content = new byte[file.Length];
            file.ReadExactly(content);
            return (new BrandingLogo(content, contentType), null);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return (null, $"'{LogoKey}' cannot be read: {exception.Message}");
        }
    }
}
