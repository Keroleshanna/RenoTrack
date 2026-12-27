using RenoTrack.Application.Common.Photos;

namespace RenoTrack.Api.Branding;

/// <summary>A configured picture: the logo or the icon.</summary>
public sealed record BrandingImage(byte[] Content, string ContentType);

/// <summary>
/// The configured branding, read once at startup (<b>D145</b>).
/// </summary>
/// <remarks>
/// <b>A logo that cannot be used costs the logo, not the start.</b> It is content, not wiring, so the operator gets a
/// warning and the staff see the company's name instead.
/// </remarks>
public sealed class CompanyBranding
{
    public const int MaxImageBytes = 1024 * 1024;

    public string? CompanyName { get; private init; }

    public BrandingImage? Logo { get; private init; }

    public BrandingImage? Icon { get; private init; }

    /// <summary>Why a configured logo or icon is not shown, one line for each.</summary>
    public IReadOnlyList<string> Problems { get; private init; } = [];

    public static CompanyBranding Load(BrandingOptions options)
    {
        var name = string.IsNullOrWhiteSpace(options.CompanyName) ? null : options.CompanyName.Trim();

        if (name is not null && (name.Length > BrandingOptions.MaxCompanyNameLength || name.Any(char.IsControl)))
        {
            throw new InvalidOperationException(
                $"Configuration '{BrandingOptions.SectionName}:{nameof(BrandingOptions.CompanyName)}' must be one line " +
                $"of at most {BrandingOptions.MaxCompanyNameLength} characters.");
        }

        var (logo, logoProblem) = Read(options.LogoPath, nameof(BrandingOptions.LogoPath));
        var (icon, iconProblem) = Read(options.IconPath, nameof(BrandingOptions.IconPath));

        return new CompanyBranding
        {
            CompanyName = name,
            Logo = logo,
            Icon = icon,
            Problems = [.. new[] { logoProblem, iconProblem }.OfType<string>()],
        };
    }

    private static (BrandingImage? Image, string? Problem) Read(string? path, string option)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return (null, null);
        }

        var key = $"{BrandingOptions.SectionName}:{option}";

        try
        {
            using var file = File.OpenRead(path.Trim());

            if (file.Length > MaxImageBytes)
            {
                return (null, $"'{key}' is larger than 1 MB.");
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
                return (null, $"'{key}' is not a JPEG, PNG or WebP picture.");
            }

            var content = new byte[file.Length];
            file.ReadExactly(content);
            return (new BrandingImage(content, contentType), null);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return (null, $"'{key}' cannot be read: {exception.Message}");
        }
    }
}
