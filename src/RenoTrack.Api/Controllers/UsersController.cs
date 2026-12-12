using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Accounts.Dtos;
using RenoTrack.Api.ErrorHandling;
using RenoTrack.Application.Accounts.Commands.CreateInspectorAccount;
using RenoTrack.Application.Accounts.Commands.DeactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.RemoveStaffAccount;
using RenoTrack.Application.Accounts.Commands.ReactivateStaffAccount;
using RenoTrack.Application.Accounts.Commands.ResetStaffPassword;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Accounts.Queries.GetInspectorOpenWork;
using RenoTrack.Application.Accounts.Queries.GetStaffAccounts;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Infrastructure.Identity;

namespace RenoTrack.Api.Controllers;

/// <summary>
/// The staff directory, and — since D117 — the Admin's management of Inspector accounts.
/// </summary>
/// <remarks>
/// <para>
/// <b>The directory read (<c>GET /users</c>) consumes an Infrastructure query directly</b>, bypassing
/// the CQRS pipeline — D60's exception on D60's own test: no aggregate, no invariant, no transition,
/// no audit milestone (see <see cref="IUserDirectoryQueries"/>). Both roles read it; it exposes a name,
/// a role and whether the account is active — no email, no password or lockout state.
/// </para>
/// <para>
/// <b>Account management (D117) goes through Application commands</b>, because it is no longer
/// rule-free: only Inspector accounts may be managed, each action has a state it must start from,
/// and each is an audit milestone. That is exactly the point at which D60 says an auth concern
/// becomes a command. Every action is Admin-only, role-based, with no ownership check
/// (<c>PermissionMatrix.md</c> §8, <c>F</c>). <b>Nothing here can create, reset or deactivate an
/// Admin</b>: Admin accounts belong to the provisioning tool.
/// </para>
/// <para>
/// <b>Password secrecy (D117):</b> a temporary password arrives in a request body and goes to the
/// command; no response, log line or error ever carries it back.
/// </para>
/// </remarks>
[ApiController]
[Route("api/v1/users")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
public sealed class UsersController(
    IUserDirectoryQueries userDirectory,
    IQueryHandler<GetStaffAccountsQuery, IReadOnlyList<StaffAccountDto>> getAccountsHandler,
    IQueryHandler<GetInspectorOpenWorkQuery, InspectorOpenWorkDto> getOpenWorkHandler,
    ICommandHandler<CreateInspectorAccountCommand, StaffAccountDto> createInspectorHandler,
    ICommandHandler<DeactivateStaffAccountCommand, StaffAccountDto> deactivateHandler,
    ICommandHandler<RemoveStaffAccountCommand, RemoveStaffAccountResult> removeHandler,
    ICommandHandler<ReactivateStaffAccountCommand, StaffAccountDto> reactivateHandler,
    ICommandHandler<ResetStaffPasswordCommand, StaffAccountDto> resetPasswordHandler) : ControllerBase
{
    /// <summary>
    /// Staff members, optionally narrowed to one role. Active accounts only unless asked otherwise.
    /// </summary>
    /// <remarks>
    /// Unpaged: this is a company's internal staff list, not an open collection, and an assignment
    /// dropdown needs the whole set to be useful.
    /// </remarks>
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<UserSummaryDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetStaff(
        [FromQuery] string? role,
        [FromQuery] bool activeOnly = true,
        CancellationToken cancellationToken = default)
    {
        var staff = await userDirectory.GetStaffAsync(role, activeOnly, cancellationToken);

        return Ok(staff);
    }

    /// <summary>Every staff account with its login email and status — the Admin's account screen (D117).</summary>
    [HttpGet("accounts")]
    [Authorize(Roles = Roles.Admin)]
    [ProducesResponseType<IReadOnlyList<StaffAccountDto>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> GetAccounts(CancellationToken cancellationToken) =>
        Ok(await getAccountsHandler.HandleAsync(new GetStaffAccountsQuery(), cancellationToken));

    /// <summary>
    /// What an Inspector still holds, shown in the deactivation confirmation (D117, D83). 404 for an
    /// unknown account, 409 for a non-Inspector.
    /// </summary>
    [HttpGet("{id:int}/open-work")]
    [Authorize(Roles = Roles.Admin)]
    [IdFreeNotFoundResponse]
    [ProducesResponseType<InspectorOpenWorkDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> GetOpenWork(int id, CancellationToken cancellationToken) =>
        Ok(await getOpenWorkHandler.HandleAsync(new GetInspectorOpenWorkQuery(id), cancellationToken));

    /// <summary>
    /// Creates an Inspector account with a temporary password the Inspector must change at first login
    /// (D117). 201 with the account (never the password); 400 field-keyed by Identity error code;
    /// 409 for an email already in use.
    /// </summary>
    /// <remarks>No <c>Location</c>: no single-account read exists, and the list is the screen's re-read.</remarks>
    [HttpPost("inspectors")]
    [Authorize(Roles = Roles.Admin)]
    [ProducesResponseType<StaffAccountDto>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateInspector(
        CreateInspectorAccountRequest request,
        CancellationToken cancellationToken)
    {
        var account = await createInspectorHandler.HandleAsync(
            new CreateInspectorAccountCommand(request.Name, request.Email, request.TemporaryPassword, CurrentUserId()),
            cancellationToken);

        return StatusCode(StatusCodes.Status201Created, account);
    }

    /// <summary>
    /// Deactivates an Inspector: no further login or refresh. 404 unknown, 409 for an Admin target or an
    /// already-inactive account. An access token already issued runs to its expiry (D117).
    /// </summary>
    [HttpPost("{id:int}/deactivate")]
    [Authorize(Roles = Roles.Admin)]
    [IdFreeNotFoundResponse]
    [ProducesResponseType<StaffAccountDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Deactivate(int id, CancellationToken cancellationToken) =>
        Ok(await deactivateHandler.HandleAsync(new DeactivateStaffAccountCommand(id, CurrentUserId()), cancellationToken));

    /// <summary>
    /// Removes an Inspector who left the company: deleted outright when they have no work on record,
    /// otherwise kept hidden for their history (blocked, email released). 404 unknown or already
    /// removed; 409 for an Admin target or an Inspector who still has open Leads or site visits.
    /// </summary>
    [HttpDelete("{id:int}")]
    [Authorize(Roles = Roles.Admin)]
    [IdFreeNotFoundResponse]
    [ProducesResponseType<RemoveStaffAccountResult>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Remove(int id, CancellationToken cancellationToken) =>
        Ok(await removeHandler.HandleAsync(new RemoveStaffAccountCommand(id, CurrentUserId()), cancellationToken));

    /// <summary>Reactivates an Inspector. 404 unknown, 409 for an Admin target or an already-active account.</summary>
    [HttpPost("{id:int}/reactivate")]
    [Authorize(Roles = Roles.Admin)]
    [IdFreeNotFoundResponse]
    [ProducesResponseType<StaffAccountDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Reactivate(int id, CancellationToken cancellationToken) =>
        Ok(await reactivateHandler.HandleAsync(new ReactivateStaffAccountCommand(id, CurrentUserId()), cancellationToken));

    /// <summary>
    /// Replaces an active Inspector's password with a temporary one they must change at next login, and
    /// revokes their refresh tokens (D117). 404 unknown; 409 for an Admin target or an inactive account;
    /// 400 field-keyed by Identity error code.
    /// </summary>
    [HttpPost("{id:int}/password-reset")]
    [Authorize(Roles = Roles.Admin)]
    [IdFreeNotFoundResponse]
    [ProducesResponseType<StaffAccountDto>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ResetPassword(
        int id,
        ResetStaffPasswordRequest request,
        CancellationToken cancellationToken) =>
        Ok(await resetPasswordHandler.HandleAsync(
            new ResetStaffPasswordCommand(id, request.TemporaryPassword, CurrentUserId()),
            cancellationToken));

    private int CurrentUserId()
    {
        var subject = User.FindFirstValue(ClaimTypes.NameIdentifier);

        return int.TryParse(subject, out var userId)
            ? userId
            : throw new ForbiddenException("Authenticated principal has no usable subject claim.");
    }
}
