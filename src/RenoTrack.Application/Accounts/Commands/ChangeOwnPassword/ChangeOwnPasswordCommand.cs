using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.ChangeOwnPassword;

/// <summary>
/// An account holder changes their own password (D117, <c>PermissionMatrix.md</c> §8 "Change own
/// password — Admin F, Inspector F"). The user id always comes from the token, never the body (D61).
/// </summary>
/// <remarks>
/// <para>
/// A wrong current password counts as a failed login, so the lockout that protects login (FR-10.3)
/// protects this endpoint too — it can never be used to guess a password.
/// </para>
/// <para>
/// On success the forced-change flag is cleared and every refresh token the holder has is revoked —
/// including other devices'. The controller issues the caller a fresh pair. <b>Accepted, documented
/// tail (D117):</b> access tokens already issued, in this tab or any other session, keep working until
/// they expire, at most <c>Jwt:AccessTokenMinutes</c>.
/// </para>
/// </remarks>
public sealed record ChangeOwnPasswordCommand(int UserId, string CurrentPassword, string NewPassword);

public sealed class ChangeOwnPasswordCommandValidator : AbstractValidator<ChangeOwnPasswordCommand>
{
    public ChangeOwnPasswordCommandValidator()
    {
        RuleFor(c => c.UserId).GreaterThan(0);
        RuleFor(c => c.CurrentPassword).NotEmpty();
        RuleFor(c => c.NewPassword).NotEmpty();
    }
}
