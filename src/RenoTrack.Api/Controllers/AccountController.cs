using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Api.Accounts.Dtos;
using RenoTrack.Api.Auth;
using RenoTrack.Api.Auth.Dtos;
using RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;
using RenoTrack.Application.Accounts.Dtos;
using RenoTrack.Application.Common;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Infrastructure.Identity;

namespace RenoTrack.Api.Controllers;

/// <summary>
/// The signed-in user's own account (D117, <c>PermissionMatrix.md</c> §8 "Change own password —
/// Admin F, Inspector F").
/// </summary>
[ApiController]
[Route("api/v1/account")]
[Authorize(Roles = $"{Roles.Admin},{Roles.Inspector}")]
public sealed class AccountController(
    ICommandHandler<ChangeOwnPasswordCommand, StaffAccountDto> changePasswordHandler,
    UserManager<ApplicationUser> userManager,
    ITokenService tokenService) : ControllerBase
{
    /// <summary>
    /// Changes the caller's own password and returns a fresh token pair (D117).
    /// </summary>
    /// <remarks>
    /// <para>
    /// The one authenticated endpoint a caller may reach while their password must be changed
    /// (<see cref="AllowedDuringPasswordChangeAttribute"/>).
    /// </para>
    /// <para>
    /// 400 field-keyed by Identity error code — <c>CurrentPassword: PasswordMismatch</c> for a wrong or
    /// locked-out current password, the policy codes under <c>NewPassword</c>. A wrong current password
    /// counts as a failed login (FR-10.3). Never 401: that would make the Dashboard try a refresh.
    /// </para>
    /// <para>
    /// On success every refresh token the caller held is revoked — other devices included — and this
    /// response carries the only live one. <b>Accepted, documented tail:</b> access tokens already
    /// issued, here or elsewhere, keep working until they expire, at most <c>Jwt:AccessTokenMinutes</c>.
    /// The response never carries either password.
    /// </para>
    /// </remarks>
    [HttpPut("password")]
    [AllowedDuringPasswordChange]
    [ProducesResponseType<AuthResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> ChangePassword(
        ChangeOwnPasswordRequest request,
        CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();

        var account = await changePasswordHandler.HandleAsync(
            new ChangeOwnPasswordCommand(userId, request.CurrentPassword, request.NewPassword),
            cancellationToken);

        var user = await userManager.FindByIdAsync(userId.ToString())
            ?? throw new ForbiddenException("Authenticated principal no longer exists.");
        var roles = await userManager.GetRolesAsync(user);

        // Issued after the command revoked every refresh token, so this pair is the only live one.
        var tokens = await tokenService.IssueAsync(
            user.Id, user.Email!, user.Name, roles, account.MustChangePassword, cancellationToken);

        return Ok(new AuthResponse(
            tokens.AccessToken,
            tokens.AccessTokenExpiresAt,
            tokens.RefreshToken,
            tokens.RefreshTokenExpiresAt,
            user.Id,
            user.Name,
            user.Email!,
            roles.FirstOrDefault() ?? string.Empty,
            account.MustChangePassword));
    }

    private int CurrentUserId()
    {
        var subject = User.FindFirstValue(ClaimTypes.NameIdentifier);

        return int.TryParse(subject, out var userId)
            ? userId
            : throw new ForbiddenException("Authenticated principal has no usable subject claim.");
    }
}
