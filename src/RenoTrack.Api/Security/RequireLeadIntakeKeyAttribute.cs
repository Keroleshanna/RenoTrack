using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace RenoTrack.Api.Security;

/// <summary>
/// Refuses a request without the website intake key, when the deployment configures one (D118).
/// </summary>
/// <remarks>
/// An authorization filter, so it runs before model binding and an uncredentialed caller learns
/// nothing about validation. <c>[AllowAnonymous]</c> does not skip it: that only switches off
/// ASP.NET's own authorization, and this key identifies a website, not a user. It runs after the rate
/// limiter, so guessing the key is throttled.
/// </remarks>
[AttributeUsage(AttributeTargets.Method)]
public sealed class RequireLeadIntakeKeyAttribute : Attribute, IAuthorizationFilter
{
    public void OnAuthorization(AuthorizationFilterContext context)
    {
        var options = context.HttpContext.RequestServices.GetRequiredService<LeadIntakeOptions>();

        if (options.IsProtected && !options.HasValidKey(context.HttpContext.Request))
        {
            context.Result = new UnauthorizedResult();
        }
    }
}
