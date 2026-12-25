using RenoTrack.Infrastructure.Backup;

namespace RenoTrack.Infrastructure.Tests.Backup;

/// <summary>The backup folder's naming and retention, on a plain temp folder — no SQL Server needed.</summary>
public sealed class BackupFolderTests : IDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("renotrack-backup-").FullName;

    public void Dispose() => Directory.Delete(_folder, recursive: true);

    private void Touch(string name) => File.WriteAllText(Path.Combine(_folder, name), "x");

    [Fact]
    public void NamesMatchTheBackupScript()
    {
        var stamp = BackupFolder.Timestamp(new DateTime(2026, 12, 11, 21, 52, 0));

        Assert.Equal("RenoTrack_2026-12-11_2152.bak", BackupFolder.DatabaseFileName("RenoTrack", stamp));
        Assert.Equal("RenoTrack-Files_2026-12-11_2152.zip", BackupFolder.FilesArchiveName("RenoTrack", stamp));
    }

    [Fact]
    public void ListsOnlyThisDatabasesBackupsNewestFirst()
    {
        Touch("RenoTrack_2026-12-10_0900.bak");
        Touch("RenoTrack_2026-12-11_2152.bak");
        Touch("RenoTrack_Test_2026-12-12_0100.bak");
        Touch("RenoTrack-Files_2026-12-11_2152.zip");
        Touch("notes.txt");

        var list = BackupFolder.List(_folder, "RenoTrack");

        Assert.Equal(["RenoTrack_2026-12-11_2152.bak", "RenoTrack_2026-12-10_0900.bak"], list.Select(e => e.FileName));
    }

    [Fact]
    public void NoBackupOrAnOldNewestOneIsOverdue()
    {
        var now = new DateTimeOffset(2026, 12, 20, 12, 0, 0, TimeSpan.Zero);
        BackupEntryDto At(int daysAgo) => new("x.bak", now.AddDays(-daysAgo), 1);

        Assert.True(BackupFolder.IsOverdue([], now, 8));
        Assert.True(BackupFolder.IsOverdue([At(9), At(10)], now, 8));
        Assert.False(BackupFolder.IsOverdue([At(8), At(30)], now, 8));
    }

    /// <summary>A copy that broke off is not a backup: it must neither be listed nor replace the good one.</summary>
    [Fact]
    public async Task ACopyThatFailsLeavesTheOldFileAndNoPartialOne()
    {
        const string name = "RenoTrack_2026-12-11_2152.bak";
        Touch(name);

        await Assert.ThrowsAsync<IOException>(() => BackupFolder.PublishAsync(_folder, name, async partial =>
        {
            await File.WriteAllTextAsync(partial, "half");
            throw new IOException("disk full");
        }));

        Assert.Equal([name], Directory.GetFiles(_folder).Select(Path.GetFileName));
        Assert.Equal("x", File.ReadAllText(Path.Combine(_folder, name)));

        await BackupFolder.PublishAsync(_folder, name, partial => File.WriteAllTextAsync(partial, "whole"));
        Assert.Equal("whole", File.ReadAllText(Path.Combine(_folder, name)));
    }

    [Fact]
    public void AMissingFolderHasNoBackups()
    {
        Assert.Empty(BackupFolder.List(Path.Combine(_folder, "missing"), "RenoTrack"));
    }

    [Fact]
    public void KeepsTheNewestAndNeverTouchesAnythingElse()
    {
        for (var day = 1; day <= 10; day++)
        {
            Touch($"RenoTrack_2026-12-{day:00}_1200.bak");
            Touch($"RenoTrack-Files_2026-12-{day:00}_1200.zip");
        }
        Touch("RenoTrack_Test_2026-12-01_1200.bak");
        Touch("notes.txt");

        BackupFolder.Prune(_folder, "RenoTrack", keep: 8);

        var left = Directory.GetFiles(_folder).Select(Path.GetFileName).ToHashSet();
        Assert.Equal(8, left.Count(n => n!.EndsWith(".bak") && !n.Contains("_Test_")));
        Assert.Equal(8, left.Count(n => n!.EndsWith(".zip")));
        Assert.DoesNotContain("RenoTrack_2026-12-01_1200.bak", left);
        Assert.DoesNotContain("RenoTrack_2026-12-02_1200.bak", left);
        Assert.Contains("RenoTrack_2026-12-10_1200.bak", left);
        Assert.Contains("RenoTrack_Test_2026-12-01_1200.bak", left);
        Assert.Contains("notes.txt", left);
    }
}
