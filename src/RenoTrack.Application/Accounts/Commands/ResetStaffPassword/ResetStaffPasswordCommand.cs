using FluentValidation;

namespace RenoTrack.Application.Accounts.Commands.ResetStaffPassword;

/// <summary>
/// An Admin replaces an Inspector's password with a temporary one (D117 decision 3) — the only
/// recovery for a forgotten password, since no email-reset flow exists.
/// </summary>
/// <remarks>
/// <para>
/// The Inspector must change it at next login, every refresh token they hold is revoked, and any
/// lockout is cleared so the temporary password can actually be used.
/// </para>
/// <para>
/// <b>Accepted, documented tail (D117):</b> an access token the Inspector already holds keeps
/// working until it expires — at most <c>Jwt:AccessTokenMinutes</c>. It was issued before the reset,
/// so it carries no forced-change claim. No access-token revocation mechanism is introduced.
/// </para>
/// </remarks>
public sealed record ResetStaffPasswordCommand(int UserId, string TemporaryPassword, int PerformedByAdminId);

public sealed class ResetStaffPasswordCommandValidator : AbstractValidator<ResetStaffPasswordCommand>
{
    public ResetStaffPasswordCommandValidator()
    {
        RuleFor(c => c.UserId).GreaterThan(0);
        RuleFor(c => c.TemporaryPassword).NotEmpty();
        RuleFor(c => c.PerformedByAdminId).GreaterThan(0);
    }
}
