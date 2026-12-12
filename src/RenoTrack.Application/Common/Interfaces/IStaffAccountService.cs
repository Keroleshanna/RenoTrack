using RenoTrack.Application.Accounts.Dtos;

namespace RenoTrack.Application.Common.Interfaces;

/// <summary>
/// Staff account management (D117): the Application boundary over ASP.NET Core Identity, which is
/// Infrastructure-only (D53).
/// </summary>
/// <remarks>
/// <para>
/// <b>Mechanism only.</b> Every business rule — which accounts may be managed, in which state, and
/// what is audited — lives in the command handlers that call this, in a fixed order (404, then the
/// target's role, then its state). This interface answers "do it", never "may it be done".
/// </para>
/// <para>
/// <b>One named method per operation</b> (CLAUDE.md §9, §11), never a generic "update user".
/// There is deliberately no method that creates an Admin: that happens only in the
/// account-provisioning tool, outside the API.
/// </para>
/// <para>
/// <b>Password secrecy:</b> passwords are passed in and never returned, logged, or placed in an
/// exception message or a result. Failures are reported as Identity error <i>codes</i>.
/// </para>
/// </remarks>
public interface IStaffAccountService
{
    Task<IReadOnlyList<StaffAccountDto>> GetAllAsync(CancellationToken cancellationToken);

    Task<StaffAccountDto?> FindAsync(int userId, CancellationToken cancellationToken);

    /// <summary>
    /// Creates an Inspector account whose temporary password must be changed at first login. The
    /// account and its role are written in one transaction: either both exist afterwards, or neither.
    /// </summary>
    Task<StaffAccountWriteResult> CreateInspectorAccountAsync(
        string name,
        string email,
        string temporaryPassword,
        CancellationToken cancellationToken);

    /// <summary>Deactivates the account and revokes every refresh token it holds, in one transaction.</summary>
    Task DeactivateAsync(int userId, CancellationToken cancellationToken);

    Task ReactivateAsync(int userId, CancellationToken cancellationToken);

    /// <summary>
    /// Removes an Inspector from the team. An account with no work on record (no site visit, Angebot
    /// or Lead ever pointed at it) is deleted outright and <c>true</c> is returned; otherwise it is
    /// kept for that history but signed out, blocked, its email released and hidden from the staff
    /// list, and <c>false</c> is returned.
    /// </summary>
    Task<bool> RemoveInspectorAsync(int userId, CancellationToken cancellationToken);

    /// <summary>
    /// Replaces the password with a temporary one that must be changed at next login, clears any
    /// lockout, and revokes every refresh token the account holds — in one transaction.
    /// </summary>
    Task<StaffAccountWriteResult> ResetPasswordAsync(
        int userId,
        string temporaryPassword,
        CancellationToken cancellationToken);

    /// <summary>
    /// The holder's own change. A wrong current password counts as a failed login (lockout, FR-10.3).
    /// On success the forced-change flag is cleared and every refresh token is revoked; the caller
    /// issues the holder a fresh pair.
    /// </summary>
    Task<StaffAccountWriteResult> ChangeOwnPasswordAsync(
        int userId,
        string currentPassword,
        string newPassword,
        CancellationToken cancellationToken);

    Task<InspectorOpenWorkDto> GetOpenWorkAsync(int inspectorId, CancellationToken cancellationToken);
}

/// <summary>
/// The outcome of an account write. On failure, <see cref="Errors"/> holds Identity error codes keyed
/// by the request field they concern — never a password, and never Identity's prose descriptions.
/// </summary>
public sealed record StaffAccountWriteResult(
    StaffAccountDto? Account,
    IReadOnlyList<StaffAccountError> Errors,
    bool DuplicateEmail)
{
    public bool Succeeded => Account is not null && Errors.Count == 0 && !DuplicateEmail;

    public static StaffAccountWriteResult Success(StaffAccountDto account) => new(account, [], false);

    public static StaffAccountWriteResult Failure(IReadOnlyList<StaffAccountError> errors) => new(null, errors, false);

    public static StaffAccountWriteResult Duplicate() => new(null, [], true);
}

/// <param name="Field">The request field the error concerns, e.g. <c>TemporaryPassword</c>.</param>
/// <param name="Code">The Identity error code, e.g. <c>PasswordTooShort</c> or <c>PasswordMismatch</c>.</param>
public sealed record StaffAccountError(string Field, string Code);
