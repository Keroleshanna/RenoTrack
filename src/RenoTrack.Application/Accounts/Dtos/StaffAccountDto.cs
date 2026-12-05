namespace RenoTrack.Application.Accounts.Dtos;

/// <summary>
/// The role an account holds, as account management sees it (D117).
/// </summary>
/// <remarks>
/// <b>Fail-secure by construction:</b> an account holding both roles is reported as
/// <see cref="Admin"/> — the wider one — so the Inspector-only management actions refuse it rather
/// than treating a mis-provisioned Admin as a manageable Inspector. An account holding no role is
/// <see cref="Unassigned"/> and is likewise not manageable here.
/// </remarks>
public enum StaffRole
{
    Unassigned,
    Inspector,
    Admin,
}

/// <summary>
/// One staff account as the Admin's account screen shows it (D117). Never carries a password, a
/// password hash, a security stamp or a lockout timestamp.
/// </summary>
public sealed record StaffAccountDto(
    int Id,
    string Name,
    string Email,
    StaffRole Role,
    bool IsActive,
    bool MustChangePassword,
    DateTime CreatedAt);

/// <summary>
/// What an Inspector is still responsible for, shown before an Admin deactivates them (D117, D83).
/// Deactivation reassigns nothing; these counts tell the Admin what to reassign by hand.
/// </summary>
/// <param name="OpenLeads">Leads assigned to the Inspector that are neither Won nor Lost.</param>
/// <param name="OpenInspections">The Inspector's Inspections not yet completed.</param>
/// <param name="ActiveAngebote">Angebote the Inspector created that the customer has not yet decided.</param>
public sealed record InspectorOpenWorkDto(int OpenLeads, int OpenInspections, int ActiveAngebote);
