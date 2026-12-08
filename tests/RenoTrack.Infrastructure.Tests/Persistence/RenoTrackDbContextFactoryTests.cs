using Microsoft.EntityFrameworkCore;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Tests.Persistence;

/// <summary>
/// Which database the EF tools and the migration bundle reach (D119): the environment variable when it
/// is set, the developer's LocalDB otherwise. Nothing connects here.
/// </summary>
public sealed class RenoTrackDbContextFactoryTests
{
    [Theory]
    [InlineData("Server=sql.renotrack.test;Database=Production", "sql.renotrack.test")]
    [InlineData(null, "(localdb)")]
    [InlineData(" ", "(localdb)")]
    public void The_environment_variable_wins_and_LocalDB_is_the_default(string? configured, string expected)
    {
        var original = Environment.GetEnvironmentVariable(RenoTrackDbContextFactory.ConnectionStringVariable);
        try
        {
            Environment.SetEnvironmentVariable(RenoTrackDbContextFactory.ConnectionStringVariable, configured);

            using var context = new RenoTrackDbContextFactory().CreateDbContext([]);

            Assert.Contains(expected, context.Database.GetConnectionString(), StringComparison.Ordinal);
        }
        finally
        {
            Environment.SetEnvironmentVariable(RenoTrackDbContextFactory.ConnectionStringVariable, original);
        }
    }
}
