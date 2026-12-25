using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Security;
using RenoTrack.Application.Common;
using RenoTrack.Application.Search;

namespace RenoTrack.Api.Controllers;

/// <summary>The search box in the header (<b>D134</b>).</summary>
[ApiController]
[Route("api/v1/search")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
public sealed class SearchController(
    IQueryHandler<GlobalSearchQuery, GlobalSearchResultDto> searchHandler) : ControllerBase
{
    /// <summary>
    /// The first hits among Leads, Angebote, Projects and, for an Admin, invoices. Each kind is scoped
    /// exactly like its own list.
    /// </summary>
    [HttpGet]
    [ProducesResponseType<GlobalSearchResultDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> Search([FromQuery] string searchTerm, CancellationToken cancellationToken) =>
        Ok(await searchHandler.HandleAsync(
            new GlobalSearchQuery(searchTerm, User.RequestingInspectorId()),
            cancellationToken));
}
