using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace RenoTrack.Infrastructure.Retention;

/// <summary>
/// Runs <see cref="LeadErasureService"/> when the API starts and every hour after that (<b>D165</b>).
/// Hourly, so that "one month" is not a month and a day; a server that was off catches up when it starts.
/// </summary>
/// <remarks>
/// The only background work in RenoTrack. D69 keeps notifications out of the background, and that stays so.
/// </remarks>
public sealed class LeadRetentionWorker(
    IServiceScopeFactory scopeFactory,
    TimeProvider timeProvider,
    ILogger<LeadRetentionWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Interval, timeProvider);

        try
        {
            do
            {
                try
                {
                    await using var scope = scopeFactory.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<LeadErasureService>().EraseDueAsync(stoppingToken);
                }
                catch (Exception exception) when (!stoppingToken.IsCancellationRequested)
                {
                    // An exception that leaves here would stop the whole API. The next hour tries again.
                    logger.LogError(exception, "Closed enquiries could not be erased.");
                }
            }
            while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // The API is shutting down.
        }
    }
}
