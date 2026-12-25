using System.Globalization;
using System.Text.RegularExpressions;

namespace RenoTrack.Infrastructure.Backup;

/// <summary>One database backup in the backup folder.</summary>
public sealed record BackupEntryDto(string FileName, DateTimeOffset CreatedAt, long SizeBytes);

/// <summary>What the Admin's backup page shows.</summary>
/// <param name="IsOverdue">
/// The newest backup is older than <c>Backup:WarnAfterDays</c>, or there is none (D136). A schedule that
/// silently stopped looks exactly like one that works, until the day the backup is needed.
/// </param>
/// <param name="Verified">
/// After a backup made just now: whether SQL Server read the file back and found it intact.
/// <see langword="null"/> when nothing was made in this request.
/// </param>
public sealed record BackupStatusDto(
    bool Configured,
    IReadOnlyList<BackupEntryDto> Recent,
    bool IsOverdue = false,
    bool? Verified = null);

/// <summary>
/// The naming and housekeeping of the backup folder, kept apart from SQL Server so it can be tested
/// on a plain temp folder. The names match <c>backup-db.ps1</c> (<c>RenoTrack_2026-12-11_2152.bak</c>,
/// <c>RenoTrack-Files_2026-12-11_2152.zip</c>), so backups from the script and from the button are
/// one list and share one retention.
/// </summary>
public static class BackupFolder
{
    private const string StampFormat = "yyyy-MM-dd_HHmm";
    private static readonly Regex Stamp = new(@"_(\d{4}-\d{2}-\d{2}_\d{4})\.(bak|zip)$", RegexOptions.CultureInvariant);

    public static string Timestamp(DateTime localNow) => localNow.ToString(StampFormat, CultureInfo.InvariantCulture);

    public static string DatabaseFileName(string database, string stamp) => $"{database}_{stamp}.bak";

    public static string FilesArchiveName(string database, string stamp) => $"{database}-Files_{stamp}.zip";

    /// <summary>The database backups, newest first.</summary>
    public static IReadOnlyList<BackupEntryDto> List(string folder, string database)
    {
        if (!Directory.Exists(folder))
        {
            return [];
        }

        return Matching(folder, DatabasePattern(database))
            .Select(file => new BackupEntryDto(file.Name, new DateTimeOffset(file.LastWriteTime), file.Length))
            .ToList();
    }

    /// <summary>Whether the newest backup is older than it should be; none at all counts too.</summary>
    public static bool IsOverdue(IReadOnlyList<BackupEntryDto> backups, DateTimeOffset now, int warnAfterDays) =>
        backups.Count == 0 || now - backups[0].CreatedAt > TimeSpan.FromDays(warnAfterDays);

    /// <summary>
    /// Puts a finished file in place under its final name, so a copy that broke off half-way is never
    /// listed as a backup and never pushes a good one out of the retention.
    /// </summary>
    public static async Task PublishAsync(string folder, string fileName, Func<string, Task> write)
    {
        var partial = Path.Combine(folder, fileName + ".partial");
        try
        {
            await write(partial);
            File.Move(partial, Path.Combine(folder, fileName), overwrite: true);
        }
        finally
        {
            File.Delete(partial);
        }
    }

    /// <summary>Keeps the newest <paramref name="keep"/> database backups and file archives, deletes the rest.</summary>
    public static void Prune(string folder, string database, int keep)
    {
        foreach (var pattern in new[] { DatabasePattern(database), FilesPattern(database) })
        {
            foreach (var old in Matching(folder, pattern).Skip(Math.Max(1, keep)))
            {
                old.Delete();
            }
        }
    }

    // Exact names only: "RenoTrack" must not match "RenoTrack_Test_…", and nothing else in the
    // folder is ever touched.
    private static Regex DatabasePattern(string database) =>
        new($"^{Regex.Escape(database)}_\\d{{4}}-\\d{{2}}-\\d{{2}}_\\d{{4}}\\.bak$", RegexOptions.CultureInvariant);

    private static Regex FilesPattern(string database) =>
        new($"^{Regex.Escape(database)}-Files_\\d{{4}}-\\d{{2}}-\\d{{2}}_\\d{{4}}\\.zip$", RegexOptions.CultureInvariant);

    // Newest first by the stamp in the name (the same order backup-db.ps1 uses), so a copied or
    // restored file with a fresh write time cannot jump the queue.
    private static IEnumerable<FileInfo> Matching(string folder, Regex pattern) =>
        new DirectoryInfo(folder)
            .EnumerateFiles()
            .Where(file => pattern.IsMatch(file.Name))
            .OrderByDescending(file => Stamp.Match(file.Name).Groups[1].Value, StringComparer.Ordinal);
}
