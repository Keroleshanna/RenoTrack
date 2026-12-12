using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Application.Common;
using RenoTrack.Infrastructure.Backup;

namespace RenoTrack.Api.Controllers;

/// <summary>
/// The Admin's "Datensicherung" page: when the last backups were made, and a button that makes one
/// now. Like <c>NotificationDeliveriesController</c> it calls an Infrastructure service directly —
/// a backup has no aggregate, no business rule and no state transition, only files and SQL Server.
/// </summary>
[ApiController]
[Route("api/v1/backup")]
[Authorize(Roles = Roles.Admin)]
public sealed class BackupController(IDatabaseBackupService backups) : ControllerBase
{
    /// <summary>Whether backups are set up here, and the newest backups, newest first.</summary>
    [HttpGet]
    [ProducesResponseType<BackupStatusDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public IActionResult GetStatus() => Ok(backups.GetStatus());

    /// <summary>
    /// Backs up the database and the uploaded files now. 409 when backups are not set up here or one
    /// is already running.
    /// </summary>
    [HttpPost]
    [ProducesResponseType<BackupStatusDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> BackUpNow(CancellationToken cancellationToken) =>
        Ok(await backups.BackUpNowAsync(cancellationToken));
}
