namespace RenoTrack.Api.Auth.Dtos;

/// <param name="Email">SRS FR-10.1 — staff log in with email + password.</param>
public sealed record LoginRequest(string Email, string Password);

/// <param name="RefreshToken">
/// The plaintext refresh token from a previous login/refresh response. It is the only copy that
/// exists anywhere — the server stores just a SHA-256 hash — so a client that loses it must log in
/// again rather than recover it.
/// </param>
public sealed record RefreshRequest(string RefreshToken);

/// <summary>
/// Login/refresh response. Carries the user's own details alongside the tokens so the Dashboard can
/// render "signed in as ..." without decoding the JWT client-side — the token already contains the
/// same values, so this exposes nothing new; it just avoids pushing token parsing into Angular for
/// data the server can simply state.
/// <para>
/// <c>MustChangePassword</c> (D117) tells the Dashboard to send the user straight to the password
/// change. It is a convenience only: the same fact is a claim in the access token, and the API
/// enforces it server-side whatever the client does with this field.
/// </para>
/// </summary>
public sealed record AuthResponse(
    string AccessToken,
    DateTime AccessTokenExpiresAt,
    string RefreshToken,
    DateTime RefreshTokenExpiresAt,
    int UserId,
    string Name,
    string Email,
    string Role,
    bool MustChangePassword);
