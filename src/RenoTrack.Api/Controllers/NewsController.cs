using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Infrastructure.Persistence.Queries;

namespace RenoTrack.Api.Controllers;

/// <summary>
/// New enquiries and accepted Angebote, with the number the Dashboard shows on its badge (<b>D160</b>).
/// Admin only (`PermissionMatrix.md` §9). It uses <see cref="INewsFeed"/> directly, by D60's test.
/// </summary>
[ApiController]
[Route("api/v1/news")]
[Authorize(Roles = Roles.Admin)]
public sealed class NewsController(INewsFeed news) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType<NewsDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Get(CancellationToken cancellationToken) =>
        Ok(await news.GetAsync(CurrentUserId(), cancellationToken));

    /// <summary>Marks what the caller was shown as seen, for the caller alone.</summary>
    [HttpPost("seen")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> MarkSeen(MarkNewsSeenRequest request, CancellationToken cancellationToken)
    {
        await news.MarkSeenAsync(CurrentUserId(), request.SeenThrough.UtcDateTime, cancellationToken);
        return NoContent();
    }

    private int CurrentUserId() =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)
            ? userId
            : throw new ForbiddenException("Authenticated principal has no usable subject claim.");
}

/// <param name="SeenThrough">The <c>asOf</c> of the news that was shown.</param>
public sealed record MarkNewsSeenRequest(DateTimeOffset SeenThrough);
