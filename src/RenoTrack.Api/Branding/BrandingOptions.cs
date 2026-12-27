namespace RenoTrack.Api.Branding;

/// <summary>
/// The name and logo the Dashboard shows its staff (<b>D145</b>). Optional: without it the Dashboard shows the
/// product's own name.
/// </summary>
/// <remarks>
/// Not <c>CompanyLegalIdentity</c>: that is the name an invoice must print. This one is a heading, and it is
/// readable before anybody has signed in.
/// </remarks>
public sealed class BrandingOptions
{
    public const string SectionName = "Branding";

    /// <summary>Longer than this does not fit the navigation column.</summary>
    public const int MaxCompanyNameLength = 60;

    public string? CompanyName { get; init; }

    /// <summary>The path of a JPEG, PNG or WebP file. SVG is not accepted, because it can carry script.</summary>
    public string? LogoPath { get; init; }

    /// <summary>
    /// The path of the square symbol for the browser tab and a phone's home screen (<b>D166</b>), under the same
    /// rules. A logo with a name in it is unreadable at 16 pixels, so it is never used in its place.
    /// </summary>
    public string? IconPath { get; init; }
}
