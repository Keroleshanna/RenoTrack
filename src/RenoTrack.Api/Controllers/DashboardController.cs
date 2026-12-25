using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Security;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Dashboard.Queries.GetDashboardSummary;

namespace RenoTrack.Api.Controllers;

/// <summary>The Cockpit's figures (<b>D129</b>).</summary>
[ApiController]
[Route("api/v1/dashboard")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
public sealed class DashboardController(
    IQueryHandler<GetDashboardSummaryQuery, DashboardSummaryDto> getSummaryHandler) : ControllerBase
{
    /// <summary>
    /// Every count and sum the Cockpit shows. An Inspector gets their own work; the money and the
    /// accepted quotes awaiting a Project are Admin-only and <c>null</c> for them.
    /// </summary>
    [HttpGet("summary")]
    [ProducesResponseType<DashboardSummaryDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetSummary(CancellationToken cancellationToken) =>
        Ok(await getSummaryHandler.HandleAsync(
            new GetDashboardSummaryQuery(User.RequestingInspectorId()),
            cancellationToken));
}
