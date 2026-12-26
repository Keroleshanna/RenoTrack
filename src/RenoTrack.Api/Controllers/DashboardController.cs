using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Security;
using RenoTrack.Application.Common;
using RenoTrack.Application.Dashboard.Dtos;
using RenoTrack.Application.Dashboard.Queries.GetBoard;
using RenoTrack.Application.Dashboard.Queries.GetDashboardSummary;

namespace RenoTrack.Api.Controllers;

/// <summary>The Cockpit's figures (<b>D129</b>) and its station board (<b>D162</b>).</summary>
[ApiController]
[Route("api/v1/dashboard")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
public sealed class DashboardController(
    IQueryHandler<GetDashboardSummaryQuery, DashboardSummaryDto> getSummaryHandler,
    IQueryHandler<GetBoardQuery, BoardDto> getBoardHandler,
    IQueryHandler<GetBoardStationQuery, PagedResult<BoardItemDto>> getBoardStationHandler) : ControllerBase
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

    /// <summary>
    /// Every open customer by station and whose move it is. An Inspector gets their own work and no
    /// invoices.
    /// </summary>
    [HttpGet("board")]
    [ProducesResponseType<BoardDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetBoard(CancellationToken cancellationToken) =>
        Ok(await getBoardHandler.HandleAsync(new GetBoardQuery(User.RequestingInspectorId()), cancellationToken));

    /// <summary>Everybody at one station, in the board's own order.</summary>
    [HttpGet("board/{station}")]
    [ProducesResponseType<PagedResult<BoardItemDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetBoardStation(
        BoardStation station,
        [FromQuery] int page = Pagination.FirstPage,
        [FromQuery] int pageSize = Pagination.DefaultPageSize,
        CancellationToken cancellationToken = default) =>
        Ok(await getBoardStationHandler.HandleAsync(
            new GetBoardStationQuery(station, User.RequestingInspectorId(), page, pageSize),
            cancellationToken));
}
