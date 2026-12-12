using System.IO.Compression;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using RenoTrack.Application.Common.Exceptions;
using RenoTrack.Infrastructure.FileStorage;

namespace RenoTrack.Infrastructure.Backup;

public interface IDatabaseBackupService
{
    BackupStatusDto GetStatus();

    Task<BackupStatusDto> BackUpNowAsync(CancellationToken cancellationToken);
}

/// <summary>
/// The Admin's "Jetzt sichern": the same three steps as <c>backup-db.ps1</c> — SQL Server writes a
/// .bak into the staging folder, it is moved to the backup folder, the uploaded files are zipped next
/// to it — then only the newest backups are kept. It only ever adds a backup; nothing in the database
/// changes, which is why the button needs no confirmation.
/// </summary>
public sealed class DatabaseBackupService(
    BackupOptions options,
    FileStorageOptions fileStorage,
    string connectionString,
    ILogger<DatabaseBackupService> logger) : IDatabaseBackupService
{
    // One backup at a time across the whole API: a double click must not start two.
    private static readonly SemaphoreSlim Running = new(1, 1);

    private string Database => new SqlConnectionStringBuilder(connectionString).InitialCatalog;

    public BackupStatusDto GetStatus() =>
        options.IsConfigured
            ? new BackupStatusDto(true, BackupFolder.List(options.TargetPath, Database))
            : new BackupStatusDto(false, []);

    public async Task<BackupStatusDto> BackUpNowAsync(CancellationToken cancellationToken)
    {
        if (!options.IsConfigured)
        {
            throw new ConflictException("Backups are not configured on this installation.");
        }

        if (!await Running.WaitAsync(0, cancellationToken))
        {
            throw new ConflictException("A backup is already running.");
        }

        try
        {
            var database = Database;
            var stamp = BackupFolder.Timestamp(DateTime.Now);
            var bakName = BackupFolder.DatabaseFileName(database, stamp);
            var staged = Path.Combine(options.StagingPath, bakName);

            Directory.CreateDirectory(options.TargetPath);

            await using (var connection = new SqlConnection(connectionString))
            {
                await connection.OpenAsync(cancellationToken);
                await using var command = connection.CreateCommand();
                command.CommandTimeout = 600;
                // The database name comes from our own connection string, never from the request;
                // QUOTENAME-style bracket escaping keeps even an odd name a single identifier.
                command.CommandText =
                    $"BACKUP DATABASE [{database.Replace("]", "]]")}] TO DISK = @path WITH INIT, CHECKSUM";
                command.Parameters.AddWithValue("@path", staged);
                await command.ExecuteNonQueryAsync(cancellationToken);
            }

            File.Copy(staged, Path.Combine(options.TargetPath, bakName), overwrite: true);
            File.Delete(staged);

            var files = fileStorage.RootPath;
            if (Directory.Exists(files) && Directory.EnumerateFiles(files, "*", SearchOption.AllDirectories).Any())
            {
                var archive = Path.Combine(options.TargetPath, BackupFolder.FilesArchiveName(database, stamp));
                ZipFile.CreateFromDirectory(files, archive, CompressionLevel.Optimal, includeBaseDirectory: false);
            }

            BackupFolder.Prune(options.TargetPath, database, options.Keep);
            logger.LogInformation("Backup {File} written to {Folder}", bakName, options.TargetPath);

            return GetStatus();
        }
        finally
        {
            Running.Release();
        }
    }
}
