using Microsoft.EntityFrameworkCore;

namespace RenoTrack.Infrastructure.Persistence;

/// <summary>
/// The read-only check that a database's migration history matches this build exactly (D63). Shared by
/// API startup (<see cref="DatabaseInitializer"/>) and role provisioning (D119), so both accept and
/// refuse the same databases. It writes nothing.
/// </summary>
internal static class MigrationHistory
{
    public static async Task EnsureCompatibleAsync(RenoTrackDbContext dbContext, CancellationToken cancellationToken)
    {
        // Checked first and separately, because the two failures are genuinely different and were
        // observed to be confusable: a database that does not exist surfaces as SQL error 4060,
        // which EF Core wraps in an "…likely due to a transient failure, consider enabling
        // EnableRetryOnFailure" message that points an operator at retry policies rather than at
        // the missing database. Naming it plainly here avoids that wild goose chase.
        if (!await dbContext.Database.CanConnectAsync(cancellationToken))
        {
            throw new InvalidOperationException(
                "Cannot connect to the RenoTrack database. Verify the 'RenoTrackDb' connection string, " +
                "that the database server is reachable, and that the database itself has been created — " +
                "a database that does not yet exist reports a login failure rather than a missing schema.");
        }

        var applied = (await dbContext.Database.GetAppliedMigrationsAsync(cancellationToken))
            .ToHashSet(StringComparer.Ordinal);
        var known = dbContext.Database.GetMigrations().ToHashSet(StringComparer.Ordinal);

        // Known but not applied: the database is behind this build.
        var pending = known.Except(applied).Order(StringComparer.Ordinal).ToList();

        // Applied but not known: the database is ahead of, or simply unknown to, this build —
        // typically a newer version was deployed and then rolled back to this one. Undetectable by
        // GetPendingMigrations alone, which only reports the other direction.
        var unknown = applied.Except(known).Order(StringComparer.Ordinal).ToList();

        if (pending.Count == 0 && unknown.Count == 0)
        {
            return;
        }

        var problems = new List<string>();

        if (pending.Count > 0)
        {
            problems.Add(
                $"the database is missing {pending.Count} migration(s) this application requires " +
                $"[{string.Join(", ", pending)}]");
        }

        if (unknown.Count > 0)
        {
            problems.Add(
                $"the database has {unknown.Count} applied migration(s) this application does not know about " +
                $"[{string.Join(", ", unknown)}], so its schema is newer than this build");
        }

        throw new InvalidOperationException(
            $"Database migration history is incompatible with this application: {string.Join("; and ", problems)}. " +
            "Apply the pending migrations as part of deployment, or deploy the application version that " +
            "matches the database (ARCHITECTURE_DECISIONS.md D63).");
    }
}
