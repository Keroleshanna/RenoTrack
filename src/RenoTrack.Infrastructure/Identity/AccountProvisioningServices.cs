using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Application.Common.Interfaces;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// The account-provisioning tool's composition root (D117): exactly what creating or resetting an
/// Admin account needs, and nothing the API's startup does.
/// </summary>
/// <remarks>
/// <para>
/// <b>Verify, never Migrate.</b> The tool runs the same read-only readiness check the API runs at
/// startup (D63: migration history in both directions, required roles present) and refuses to touch
/// a database that fails it. It never applies a migration and never seeds a role — schema and
/// reference data belong to the deployment step that precedes it.
/// </para>
/// <para>
/// Separate from <c>AddInfrastructure</c>, deliberately: the API's composition requires file storage,
/// token-link, JWT and email configuration the tool has no use for, and supplying placeholders for
/// them would be configuration invented to satisfy a container. Both share
/// <see cref="IdentityRegistration"/>, so the tool and the API enforce one password policy.
/// </para>
/// <para>
/// The caller supplies logging and an <c>IHostEnvironment</c>, as every hand-composed container in this
/// codebase does.
/// </para>
/// </remarks>
public static class AccountProvisioningServices
{
    public static IServiceCollection AddAccountProvisioning(this IServiceCollection services, string connectionString)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException("Connection string 'RenoTrackDb' is not configured.");
        }

        services.AddDbContext<RenoTrackDbContext>(options => options.UseSqlServer(connectionString));
        IdentityRegistration.AddRenoTrackIdentityStore(services);

        services.AddScoped<StaffAccountService>();
        services.AddScoped<IAuditService, AuditService>();

        services.AddSingleton(new DatabaseInitializationOptions { Mode = DatabaseInitializationMode.Verify });
        services.AddScoped<DatabaseInitializer>();

        return services;
    }
}
