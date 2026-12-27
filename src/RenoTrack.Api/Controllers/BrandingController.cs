using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Branding;

namespace RenoTrack.Api.Controllers;

/// <param name="CompanyName"><see langword="null"/> when none is configured; the Dashboard then shows the product's name.</param>
public sealed record BrandingResponse(string? CompanyName, bool HasLogo);

/// <summary>
/// Whose Dashboard this is (<b>D145</b>). Anonymous, because the sign-in page shows it, and it says nothing the
/// company's own website does not.
/// </summary>
[ApiController]
[Route("api/v1/[controller]")]
[Authorize]
public sealed class BrandingController(CompanyBranding branding) : ControllerBase
{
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
    /// The symbol for the browser tab and the home screen (<b>D166</b>). The Dashboard's page names this address
    /// itself, so without a configured icon it leads to the product's own.
    /// </summary>
    [HttpGet("icon")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status302Found)]
    public IActionResult Icon() => branding.Icon is { } icon ? Picture(icon) : LocalRedirect("/favicon.ico");

    private FileContentResult Picture(BrandingImage image)
    {
        Response.Headers.XContentTypeOptions = "nosniff";
        Response.Headers.CacheControl = "private, max-age=3600";
        return File(image.Content, image.ContentType);
    }
}
