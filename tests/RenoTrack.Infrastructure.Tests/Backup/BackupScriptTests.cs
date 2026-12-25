using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using RenoTrack.Domain.Entities;
using RenoTrack.Domain.Enums;
using RenoTrack.Infrastructure.Backup;
using RenoTrack.Infrastructure.Identity;
using RenoTrack.Infrastructure.Persistence;

namespace RenoTrack.Infrastructure.Tests.Backup;

/// <summary>
/// The shipped scripts of <c>tools/operations</c>, run for real against SQL Server: a backup is made, restored
/// under another name and compared (D147). Windows PowerShell 5.1 on Windows, as on the company's server.
/// </summary>
public sealed class BackupScriptTests : IAsyncLifetime
{
    private const string DatabaseName = "RenoTrackBackupScriptTests";
    private const string RestoredName = "RenoTrackBackupScriptTests_Restored";
    private const string Photo = "inspections/1/front-door.jpg";
    private const string ServerConnection =
        "Server=(localdb)\\MSSQLLocalDB;Trusted_Connection=True;TrustServerCertificate=True";

    private readonly string _root = Directory.CreateTempSubdirectory("renotrack-backup-script-").FullName;

    private string Files => Path.Combine(_root, "files");
    private string Staging => Path.Combine(_root, "staging");
    private string Target => Path.Combine(_root, "target with space");
    private string RestoredFiles => Path.Combine(_root, "restored");

    public async Task InitializeAsync()
    {
        foreach (var folder in new[] { Files, Staging, Target })
        {
            Directory.CreateDirectory(folder);
        }

        Directory.CreateDirectory(Path.Combine(Files, "inspections", "1"));
        await File.WriteAllTextAsync(Path.Combine(Files, "inspections", "1", "front-door.jpg"), "picture");

        await using var context = Context(DatabaseName);
        await context.Database.EnsureDeletedAsync();
        await context.Database.MigrateAsync();

        var lead = Lead.Create("Jane Doe", "0176 1234567", "jane@example.com", LeadSource.Phone);
        var inspector = new ApplicationUser { Name = "Test Inspector" };
        context.AddRange(lead, inspector);
        await context.SaveChangesAsync();
        var inspection = Inspection.Schedule(lead.Id, new DateTime(2026, 8, 15, 10, 0, 0), inspector.Id);
        inspection.AddPhoto(Photo, "Front door");
        context.Add(inspection);
        await context.SaveChangesAsync();
    }

    public async Task DisposeAsync()
    {
        foreach (var name in new[] { DatabaseName, RestoredName })
        {
            await using var context = Context(name);
            await context.Database.EnsureDeletedAsync();
        }

        Directory.Delete(_root, recursive: true);
    }

    [Fact]
    public async Task A_backup_is_listed_by_the_dashboard_and_restores_without_touching_the_original()
    {
        var backup = BackUp();

        Assert.True(backup.ExitCode == 0, backup.Output);
        var listed = Assert.Single(BackupFolder.List(Target, DatabaseName));
        Assert.Single(Directory.GetFiles(Target, "*-Files_*.zip"));
        Assert.Empty(Directory.GetFiles(Target, "*.partial"));
        Assert.Empty(Directory.GetFiles(Staging));

        // Entered after the backup: the copy must not have it, the original must keep it.
        await using (var context = Context(DatabaseName))
        {
            context.Add(Lead.Create("Later", "0176 7654321", null, LeadSource.Phone));
            await context.SaveChangesAsync();
        }

        var restore = Restore("-RehearsalFilesPath", RestoredFiles, "-Keep");

        Assert.True(restore.ExitCode == 0, restore.Output);
        Assert.Contains(listed.FileName, restore.Output, StringComparison.Ordinal);
        await using (var restored = Context(RestoredName))
        await using (var original = Context(DatabaseName))
        {
            Assert.Equal("Jane Doe", (await restored.Leads.SingleAsync()).Name);
            Assert.Equal(2, await original.Leads.CountAsync());
        }

        Assert.Equal("picture", await File.ReadAllTextAsync(Path.Combine(RestoredFiles, Photo)));

        // The copy is there now, and a second test must not overwrite it.
        var second = Restore();

        Assert.Equal(1, second.ExitCode);
        Assert.Contains("already exists", second.Output, StringComparison.Ordinal);
        await using var kept = Context(RestoredName);
        Assert.Equal(1, await kept.Leads.CountAsync());
    }

    [Fact]
    public async Task A_backup_without_one_of_its_photos_fails_the_restore_test_and_leaves_nothing_behind()
    {
        Assert.Equal(0, BackUp().ExitCode);
        using (var archive = ZipFile.Open(Directory.GetFiles(Target, "*.zip").Single(), ZipArchiveMode.Update))
        {
            archive.Entries.Single(entry => entry.Name == "front-door.jpg").Delete();
        }

        var restore = Restore();

        Assert.Equal(1, restore.ExitCode);
        Assert.Contains("1 of 1 photos and invoices are missing", restore.Output, StringComparison.Ordinal);
        await using var restored = Context(RestoredName);
        Assert.False(await restored.Database.CanConnectAsync());
        Assert.Empty(Directory.GetFiles(Staging));
    }

    [Fact]
    public void The_real_database_name_is_refused_as_the_target_of_a_restore_test()
    {
        Assert.Equal(0, BackUp().ExitCode);

        var restore = Restore("-RehearsalDatabase", DatabaseName);

        Assert.Equal(1, restore.ExitCode);
        Assert.Contains("the backed-up database itself", restore.Output, StringComparison.Ordinal);
    }

    [Fact]
    public void Only_the_newest_backups_stay_and_nothing_else_is_deleted()
    {
        foreach (var name in new[]
                 {
                     $"{DatabaseName}_2026-01-01_2100.bak", $"{DatabaseName}_2026-01-02_2100.bak",
                     $"{DatabaseName}-Files_2026-01-01_2100.zip", "Other_2026-01-01_2100.bak",
                 })
        {
            File.WriteAllText(Path.Combine(Target, name), "old");
        }

        Assert.Equal(0, BackUp("-Keep", "2").ExitCode);

        Assert.Equal(2, BackupFolder.List(Target, DatabaseName).Count);
        Assert.False(File.Exists(Path.Combine(Target, $"{DatabaseName}_2026-01-01_2100.bak")));
        Assert.True(File.Exists(Path.Combine(Target, "Other_2026-01-01_2100.bak")));
    }

    [Fact]
    public void A_failed_backup_says_so_with_its_exit_code_and_deletes_no_older_one()
    {
        var old = Path.Combine(Target, $"{DatabaseName}_2026-01-01_2100.bak");
        File.WriteAllText(old, "old");

        var result = Run("Backup-RenoTrack.ps1", "-Database", "DoesNotExist", "-FilesPath", Files, "-StagingPath", Staging, "-TargetPath", Target);

        Assert.Equal(1, result.ExitCode);
        Assert.Contains("The backup failed", result.Output, StringComparison.Ordinal);
        Assert.Equal([old], Directory.GetFiles(Target));
    }

    private (int ExitCode, string Output) BackUp(params string[] extra) => Run(
        "Backup-RenoTrack.ps1",
        ["-Database", DatabaseName, "-FilesPath", Files, "-StagingPath", Staging, "-TargetPath", Target, .. extra]);

    private (int ExitCode, string Output) Restore(params string[] extra) => Run(
        "Test-RenoTrackRestore.ps1",
        [
            "-BackupPath", Target, "-Database", DatabaseName, "-StagingPath", Staging,
            .. extra.Contains("-RehearsalDatabase") ? [] : new[] { "-RehearsalDatabase", RestoredName }, .. extra,
        ]);

    private static (int ExitCode, string Output) Run(string script, params string[] arguments)
    {
        var start = new ProcessStartInfo(OperatingSystem.IsWindows() ? "powershell.exe" : "pwsh")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        foreach (var argument in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ScriptPath(script) }.Concat(arguments))
        {
            start.ArgumentList.Add(argument);
        }

        start.Environment["RENOTRACK_BACKUP_CONNECTION"] = ServerConnection;
        // Inherited from PowerShell 7 on the build machine, it makes Windows PowerShell load the wrong modules.
        start.Environment.Remove("PSModulePath");

        using var process = Process.Start(start)!;
        var error = process.StandardError.ReadToEndAsync();
        var output = process.StandardOutput.ReadToEnd();
        process.WaitForExit();
        return (process.ExitCode, output + error.Result);
    }

    private static string ScriptPath(string script, [CallerFilePath] string thisFile = "") =>
        Path.GetFullPath(Path.Combine(Path.GetDirectoryName(thisFile)!, "..", "..", "..", "tools", "operations", script));

    // Unpooled: a pool remembers for some seconds that a database did not exist, and these come and go.
    private static RenoTrackDbContext Context(string database) => new(
        new DbContextOptionsBuilder<RenoTrackDbContext>().UseSqlServer($"{ServerConnection};Pooling=False;Database={database}").Options);
}
