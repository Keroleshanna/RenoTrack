using System.Transactions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Identity;

/// <summary>
/// Creates the two Identity roles in a Production database, as an explicit operator step (D119).
/// </summary>
/// <remarks>
/// <para>
/// <b>Three separate concerns stay separate:</b> database readiness (<see cref="DatabaseInitializer"/>,
/// read-only in Production), role provisioning (this class), and account provisioning
/// (<see cref="StaffAccountService"/>). Only the provisioning tool's container registers this class, so
/// API startup cannot reach it.
/// </para>
/// <para>
/// <b>The migration history is checked before anything is written.</b> A database that is missing,
/// behind this build or ahead of it is refused untouched.
/// </para>
/// <para>
/// <b>Both roles or neither.</b> <see cref="IdentityRoleSeeder"/> commits each role in its own scope, by
/// design (D55), and is used here unchanged. The ambient transaction is what joins its two commits. The
/// seeder opens its connections one after another, so the pool hands back the same enlisted connection
/// and the transaction is never distributed. With <c>Pooling=False</c> it would have to be, which fails
/// before anything is committed.
/// </para>
/// <para>
/// <b>Concurrent runs queue on an application lock.</b> Holding the first role's row until the second is
/// written would otherwise let two runs wait on each other's rows and deadlock. The lock belongs to the
/// transaction, so it is released however the run ends.
/// </para>
/// </remarks>
public sealed class RoleProvisioningService(IServiceScopeFactory scopeFactory, IdentityRoleSeeder seeder)
{
    private const string AcquireLockSql =
        """
        DECLARE @result int;
        EXEC @result = sp_getapplock @Resource = N'RenoTrack.RoleProvisioning', @LockMode = N'Exclusive',
            @LockOwner = N'Transaction', @LockTimeout = 20000;
        IF @result < 0 THROW 50000, N'Another role provisioning run is still in progress.', 1;
        """;

    public async Task EnsureRolesAsync(CancellationToken cancellationToken = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<RenoTrackDbContext>();

        await MigrationHistory.EnsureCompatibleAsync(dbContext, cancellationToken);

        using var transaction = new TransactionScope(
            TransactionScopeOption.RequiresNew,
            new TransactionOptions { IsolationLevel = IsolationLevel.ReadCommitted },
            TransactionScopeAsyncFlowOption.Enabled);

        await dbContext.Database.ExecuteSqlRawAsync(AcquireLockSql, cancellationToken);
        await seeder.SeedRolesAsync();

        transaction.Complete();
    }
}
