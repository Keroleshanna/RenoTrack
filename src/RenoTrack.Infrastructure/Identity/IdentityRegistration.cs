using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// The single registration of the Identity store and of every Identity policy this system enforces,
/// used by <c>AddInfrastructure</c> and by the account-provisioning tool alike (D117).
/// </summary>
/// <remarks>
/// <para>
/// AddIdentityCore, not AddIdentity (D54): AddIdentity wires cookie-authentication defaults this JWT
/// API never uses. No AddDefaultTokenProviders(): no email-confirmation or password-reset token
/// exists in this system — an Admin sets a temporary password instead (D117), so a token provider
/// would be an unused credential-minting capability.
/// </para>
/// <para>
/// <b>Stated explicitly rather than left at Identity's defaults</b>, so the policy is visible in one
/// place and cannot drift between the API and the tool:
/// </para>
/// <list type="bullet">
/// <item><b>Password:</b> at least <see cref="MinimumPasswordLength"/> characters, with an upper- and
/// a lower-case letter, a digit and a non-alphanumeric character (D117 decision 6).</item>
/// <item><b>Email:</b> unique. Every account's <c>UserName</c> is its email, so the unique
/// <c>UserNameIndex</c> is the database-level guarantee and this is the friendly pre-check.</item>
/// <item><b>Lockout:</b> five failures, five minutes, enabled for new accounts — Identity's own
/// defaults, unchanged by D117 and written out only so they are visible. Login and the own-password
/// change both drive the counter explicitly (FR-10.3, D54).</item>
/// </list>
/// </remarks>
public static class IdentityRegistration
{
    public const int MinimumPasswordLength = 12;

    public static void AddRenoTrackIdentityStore(IServiceCollection services)
    {
        services.AddIdentityCore<ApplicationUser>(options =>
            {
                options.Password.RequiredLength = MinimumPasswordLength;
                options.Password.RequireUppercase = true;
                options.Password.RequireLowercase = true;
                options.Password.RequireDigit = true;
                options.Password.RequireNonAlphanumeric = true;
                options.Password.RequiredUniqueChars = 1;

                options.User.RequireUniqueEmail = true;

                options.Lockout.AllowedForNewUsers = true;
                options.Lockout.MaxFailedAccessAttempts = 5;
                options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(5);
            })
            .AddRoles<IdentityRole<int>>()
            .AddEntityFrameworkStores<RenoTrackDbContext>();
    }
}
