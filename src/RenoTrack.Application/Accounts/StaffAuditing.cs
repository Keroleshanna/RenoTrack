using RenoTrack.Application.Accounts.Dtos;

namespace RenoTrack.Application.Accounts;

/// <summary>
/// How account events are written to the audit log (D117, CLAUDE.md §10): against the <c>User</c>
/// account the event concerns. <c>details</c> carries the role at most — never an email, a name or a
/// password, temporary or otherwise. Audit stays best-effort (D50).
/// </summary>
public static class StaffAuditing
{
    public const string EntityType = "User";

    public static string RoleDetails(StaffRole role) => $"role={role}";
}
