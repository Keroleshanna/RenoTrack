namespace RenoTrack.Api.Accounts.Dtos;

/// <summary>
/// <c>POST /api/v1/users/inspectors</c> (D117). No role field — the endpoint creates Inspectors only —
/// and no actor id: the Admin comes from the token (D61).
/// </summary>
public sealed record CreateInspectorAccountRequest(string Name, string Email, string TemporaryPassword);

/// <summary><c>POST /api/v1/users/{id}/password-reset</c> (D117). The target comes from the route.</summary>
public sealed record ResetStaffPasswordRequest(string TemporaryPassword);

/// <summary>
/// <c>PUT /api/v1/account/password</c> (D117). Whose password is changed comes from the token, never
/// the body (D61).
/// </summary>
public sealed record ChangeOwnPasswordRequest(string CurrentPassword, string NewPassword);
