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
