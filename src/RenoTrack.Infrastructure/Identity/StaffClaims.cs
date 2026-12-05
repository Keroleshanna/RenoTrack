namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// Claim names this project adds to its access tokens beyond the standard ones.
/// </summary>
public static class StaffClaims
{
    /// <summary>
    /// Present (value <c>"true"</c>) on every token issued while
    /// <see cref="ApplicationUser.MustChangePassword"/> is set (D117). The API then serves only the
    /// password change and the refresh to that caller — enforced server-side, never only by the
    /// Dashboard. Absent otherwise; there is no <c>"false"</c> value to misread.
    /// </summary>
    public const string PasswordChangeRequired = "pwd_change_required";
}
