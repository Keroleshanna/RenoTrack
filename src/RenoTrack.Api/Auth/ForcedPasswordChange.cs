using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RenoTrack.Infrastructure.Identity;

namespace RenoTrack.Api.Auth;

/// <summary>
/// Marks an authenticated endpoint a caller may still reach while their password must be changed
/// (D117). Exactly one endpoint carries it: <c>PUT /api/v1/account/password</c>. The refresh needs no
/// marker — it is anonymous, and anonymous endpoints are never restricted.
/// </summary>
[AttributeUsage(AttributeTargets.Method | AttributeTargets.Class, AllowMultiple = false, Inherited = true)]
public sealed class AllowedDuringPasswordChangeAttribute : Attribute;

/// <summary>
/// Enforces the forced password change on the server (D117): a caller whose token carries
/// <see cref="StaffClaims.PasswordChangeRequired"/> gets a 403 from every authenticated business
/// endpoint except the ones marked <see cref="AllowedDuringPasswordChangeAttribute"/>.
/// </summary>
/// <remarks>
/// <para>
/// <b>Why middleware and not an <c>[Authorize]</c> policy.</b> An action's
/// <c>[Authorize(Roles = …)]</c> does not combine with the default policy, so a requirement added
/// there would silently miss every role-gated endpoint — which is almost all of them. This runs after
/// authorization, once per request, against the matched endpoint's own metadata, so it cannot miss
/// one: whatever requires authorization is covered, whatever is anonymous is not.
/// </para>
/// <para>
/// <b>What it never touches</b>, by construction rather than by a list of paths:
/// </para>
/// <list type="bullet">
/// <item>anonymous endpoints — login, refresh, the contact form, every public token route;</item>
/// <item>endpoints with no authorization metadata at all (Development's API documentation);</item>
/// <item>any caller whose token lacks the claim.</item>
/// </list>
/// <para>
/// Presentation in the Dashboard (the redirect to the password page) is a courtesy on top of this,
/// never the enforcement (CLAUDE.md §23).
/// </para>
/// </remarks>
public sealed class ForcedPasswordChangeMiddleware(RequestDelegate next)
{
    public const string Detail = "A password change is required before this action.";

    public async Task InvokeAsync(HttpContext context, IProblemDetailsService problemDetails)
    {
        if (IsBlocked(context))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await problemDetails.WriteAsync(new ProblemDetailsContext
            {
                HttpContext = context,
                ProblemDetails = new ProblemDetails
                {
                    Status = StatusCodes.Status403Forbidden,
                    Title = "Forbidden",
                    Detail = Detail,
                },
            });
            return;
        }

        await next(context);
    }

    internal static bool IsBlocked(HttpContext context)
    {
        if (context.User.Identity?.IsAuthenticated != true
            || !context.User.HasClaim(StaffClaims.PasswordChangeRequired, "true"))
        {
            return false;
        }

        var endpoint = context.GetEndpoint();
        if (endpoint is null)
        {
            return false;
        }

        var metadata = endpoint.Metadata;

        if (metadata.GetMetadata<IAllowAnonymous>() is not null
            || metadata.GetMetadata<AllowedDuringPasswordChangeAttribute>() is not null)
        {
            return false;
        }

        // Only endpoints that require authorization are business endpoints in this API.
        return metadata.GetOrderedMetadata<IAuthorizeData>().Count > 0;
    }
}
