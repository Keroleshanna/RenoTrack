using System.Security.Claims;
using RenoTrack.Api.Controllers;
using RenoTrack.Application.Common.Exceptions;

namespace RenoTrack.Api.Security;

/// <summary>
/// Whose data a read may cover, decided from the token (CLAUDE.md §22). Shared by the endpoints that read
/// across resources; the resource controllers keep their own copy with their own message.
/// </summary>
internal static class CallerScope
{
    /// <summary>
    /// The Inspector's own id, or <see langword="null"/> for an Admin. "Unrestricted" is reached only by
    /// positively holding the Admin role; anything else is refused, never widened.
    /// </summary>
    public static int? RequestingInspectorId(this ClaimsPrincipal user)
    {
        if (user.IsInRole(Roles.Inspector))
        {
            return int.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var userId)
                ? userId
                : throw new ForbiddenException("Authenticated principal has no usable subject claim.");
        }

        return user.IsInRole(Roles.Admin)
            ? null
            : throw new ForbiddenException("This account has no role that grants access to this data.");
    }
}
