using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using RenoTrack.Infrastructure.Retention;

namespace RenoTrack.Infrastructure.Tests.Retention;

public sealed class LeadRetentionWorkerTests
{
    /// <summary>
    /// A failed run must not end the worker: an exception that leaves a background service stops the whole
    /// API. Here every run fails, because the service it asks for does not exist.
    /// </summary>
    [Fact]
    public async Task A_failed_run_is_repeated_an_hour_later()
    {
        var scopes = new CountingScopes();
        var clock = new HandTimer();
        using var worker = new LeadRetentionWorker(scopes, clock, NullLogger<LeadRetentionWorker>.Instance);

        await worker.StartAsync(default);
        await WaitForAsync(() => scopes.Count == 1);
        Assert.Equal(TimeSpan.FromHours(1), clock.Period);

        clock.Tick();
        await WaitForAsync(() => scopes.Count == 2);

        await worker.StopAsync(default);
        Assert.True(worker.ExecuteTask!.IsCompletedSuccessfully);
    }

    private static async Task WaitForAsync(Func<bool> condition)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (!condition())
        {
            await Task.Delay(10, timeout.Token);
        }
    }

    private sealed class CountingScopes : IServiceScopeFactory
    {
        private int _count;

        public int Count => Volatile.Read(ref _count);

        public IServiceScope CreateScope()
        {
            Interlocked.Increment(ref _count);
            return new ServiceCollection().BuildServiceProvider().CreateScope();
        }
    }

    private sealed class HandTimer : TimeProvider
    {
        private TimerCallback? _callback;
        private object? _state;

        public TimeSpan Period { get; private set; }

        public void Tick() => _callback!(_state);

        public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
        {
            (_callback, _state, Period) = (callback, state, period);
            return new Handle();
        }

        private sealed class Handle : ITimer
        {
            public bool Change(TimeSpan dueTime, TimeSpan period) => true;

            public void Dispose()
            {
            }

            public ValueTask DisposeAsync() => ValueTask.CompletedTask;
        }
    }
}
