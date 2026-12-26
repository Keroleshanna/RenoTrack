using Microsoft.AspNetCore.Identity;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// Infrastructure-only — must inherit IdentityUser&lt;int&gt;, and RenoTrack.Domain has zero
/// project references (D1), so this cannot live in Domain even as a matter of preference (D53).
/// Adds only what ERD.md's simplified USER sketch documents beyond IdentityUser's own base
/// columns (Email, PasswordHash, lockout fields, etc.): Name, IsActive (deactivation, resolving
/// SRS OQ-1 per PermissionMatrix.md's "Create/deactivate Inspector accounts"), CreatedAt.
/// </summary>
public sealed class ApplicationUser : IdentityUser<int>
{
    /// <summary>The column length of <see cref="Name"/>; the Application layer's own constant is pinned to it by a test.</summary>
    public const int MaxNameLength = 200;

    public required string Name { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    /// <summary>
    /// Set when someone other than the account holder chose the current password — an Admin creating
    /// an Inspector or resetting their password, or the provisioning tool resetting an Admin's
    /// (D117). While it is set, tokens carry <see cref="StaffClaims.PasswordChangeRequired"/> and the
    /// API serves nothing but the password change and the refresh. Cleared only by the holder's own
    /// password change.
    /// </summary>
    public bool MustChangePassword { get; set; }

    /// <summary>
    /// When an Admin removed this Inspector, who had work on record, from the team. The row stays so
    /// their site visits and Angebote keep their author; the account can no longer sign in, its
    /// email is released, and it no longer appears in the staff list. Null for every current account.
    /// </summary>
    public DateTime? RemovedAt { get; set; }

    /// <summary>
    /// Up to when this user has seen the company's news (<b>D160</b>). On the account, so that what was
    /// read on the phone is not counted again on the computer. Null until the first look.
    /// </summary>
    public DateTime? NewsSeenAt { get; set; }
}
