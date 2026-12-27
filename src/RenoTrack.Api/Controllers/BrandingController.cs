using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Branding;

namespace RenoTrack.Api.Controllers;

/// <param name="CompanyName"><see langword="null"/> when none is configured; the Dashboard then shows the product's name.</param>
public sealed record BrandingResponse(string? CompanyName, bool HasLogo);

/// <summary>The W3C web app manifest, with the names the standard gives its members.</summary>
public sealed record WebManifest(
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("short_name")] string ShortName,
    [property: JsonPropertyName("start_url")] string StartUrl,
    [property: JsonPropertyName("scope")] string Scope,
    [property: JsonPropertyName("display")] string Display,
    [property: JsonPropertyName("icons")] IReadOnlyList<WebManifestIcon> Icons);

public sealed record WebManifestIcon(
    [property: JsonPropertyName("src")] string Src,
    [property: JsonPropertyName("sizes")] string Sizes,
    [property: JsonPropertyName("type")] string Type);

/// <summary>
/// Whose Dashboard this is (<b>D145</b>). Anonymous, because the sign-in page shows it, and it says nothing the
/// company's own website does not.
/// </summary>
[ApiController]
[Route("api/v1/[controller]")]
[Authorize]
public sealed class BrandingController(CompanyBranding branding) : ControllerBase
{
    /// <summary>In the Dashboard's own files (<c>public/</c>).</summary>
    private const string ProductIcon = "/renotrack-icon.png";

    private const string CacheControl = "private, max-age=3600";

    [HttpGet]
    [AllowAnonymous]
    [ProducesResponseType<BrandingResponse>(StatusCodes.Status200OK)]
    public IActionResult Get() => Ok(new BrandingResponse(branding.CompanyName, branding.Logo is not null));

    [HttpGet("logo")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult Logo() => branding.Logo is { } logo ? Picture(logo) : NotFound();

    /// <summary>
    /// The symbol for the browser tab and the home screen (<b>D166</b>). The Dashboard's page names it, and phones and
    /// browsers also ask for the root addresses on their own (<b>D168</b>). Without a configured icon every one of them
    /// leads to the product's own.
    /// </summary>
    [HttpGet("icon")]
    [HttpGet("/favicon.ico")]
    [HttpGet("/apple-touch-icon.png")]
    [HttpGet("/apple-touch-icon-precomposed.png")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status302Found)]
    public IActionResult Icon() => branding.Icon is { } icon ? Picture(icon) : LocalRedirect(ProductIcon);

    /// <summary>
    /// What a phone writes under the icon and opens from the home screen (<b>D168</b>): the company, not the title of
    /// the page the shortcut was made on, which is usually the sign-in page.
    /// </summary>
    [HttpGet("manifest")]
    [AllowAnonymous]
    [ProducesResponseType<WebManifest>(StatusCodes.Status200OK)]
    public IActionResult Manifest()
    {
        var name = branding.CompanyName ?? "RenoTrack";
        var icon = branding.Icon is { } own
            ? new WebManifestIcon("/api/v1/branding/icon", "512x512", own.ContentType)
            : new WebManifestIcon(ProductIcon, "512x512", "image/png");

        Response.Headers.CacheControl = CacheControl;
        return new JsonResult(new WebManifest(name, name, "/", "/", "browser", [icon]))
        {
            ContentType = "application/manifest+json",
        };
    }

    private FileContentResult Picture(BrandingImage image)
    {
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = CacheControl;
        return File(image.Content, image.ContentType);
    }
}
