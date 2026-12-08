using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace RenoTrack.Infrastructure.Persistence;

/// <summary>
/// Design-time only — used by `dotnet ef migrations add`/`database update`, and by the migration
/// bundle built from them (D119), to construct a RenoTrackDbContext without needing the app's real DI
/// composition (Slice 14). The connection string here never needs to be reachable for
/// `migrations add` (it only builds the model), and is a LocalDB dev default consistent with
/// RenoTrack.Infrastructure.Tests' own fixture — not used by the running application at all.
///
/// <para><b>The environment variable <c>ConnectionStrings__RenoTrackDb</c> wins when it is set</b>
/// (D119): the same key the API and the provisioning tool read, so a production connection string
/// needs no command-line argument, where shell history and process listings would keep it.</para>
/// </summary>
public sealed class RenoTrackDbContextFactory : IDesignTimeDbContextFactory<RenoTrackDbContext>
{
    public const string ConnectionStringVariable = "ConnectionStrings__RenoTrackDb";

    private const string LocalDevelopmentConnectionString =
        "Server=(localdb)\\MSSQLLocalDB;Database=RenoTrack;Trusted_Connection=True;TrustServerCertificate=True";

    public RenoTrackDbContext CreateDbContext(string[] args)
    {
        var configured = Environment.GetEnvironmentVariable(ConnectionStringVariable);

        var optionsBuilder = new DbContextOptionsBuilder<RenoTrackDbContext>()
            .UseSqlServer(string.IsNullOrWhiteSpace(configured) ? LocalDevelopmentConnectionString : configured);

        return new RenoTrackDbContext(optionsBuilder.Options);
    }
}
