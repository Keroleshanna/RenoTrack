using Microsoft.EntityFrameworkCore;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// Revokes every outstanding refresh token a user holds. Shared by reuse detection in
/// <see cref="TokenService"/> and by account management (D117: deactivation, an Admin's password
/// reset, and the holder's own password change), so "end this user's sessions" means one thing.
/// </summary>
/// <remarks>
/// One conditional <c>UPDATE … WHERE UserId = @id AND RevokedAt IS NULL</c>, which runs inside the
/// context's current transaction when one is open — so an account write and the revocation it implies
/// commit or roll back together. Access tokens are not touched: an already-issued access token stays
/// valid until it expires, the accepted, documented tail of D117.
/// </remarks>
internal static class RefreshTokenRevocation
{
    public static Task<int> RevokeAllForUserAsync(
        RenoTrackDbContext dbContext,
        int userId,
        DateTime now,
        CancellationToken cancellationToken) =>
        dbContext.RefreshTokens
            .Where(t => t.UserId == userId && t.RevokedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(t => t.RevokedAt, now), cancellationToken);
}
