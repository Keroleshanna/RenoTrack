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
/// .bak into the staging folder and reads it back, it is copied to the backup folder, the uploaded files are zipped next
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
        options.IsConfigured ? Status(verified: null) : new BackupStatusDto(false, []);

    private BackupStatusDto Status(bool? verified)
    {
        var recent = BackupFolder.List(options.TargetPath, Database);
        return new BackupStatusDto(
            true,
            recent,
            BackupFolder.IsOverdue(recent, DateTimeOffset.Now, options.WarnAfterDays),
            verified);
    }

    public async Task<BackupStatusDto> BackUpNowAsync(CancellationToken cancellationToken)
    {
        if (!options.IsConfigured)
        {
            throw new ConflictException("Backups are not configured on this installation.", ConflictReason.BackupNotConfigured);
        }

        if (!await Running.WaitAsync(0, cancellationToken))
        {
            throw new ConflictException("A backup is already running.", ConflictReason.BackupRunning);
        }

        var database = Database;
        var stamp = BackupFolder.Timestamp(DateTime.Now);
        var bakName = BackupFolder.DatabaseFileName(database, stamp);
        var staged = Path.Combine(options.StagingPath, bakName);

        try
        {
            bool verified;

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

                verified = await VerifyAsync(connection, staged, cancellationToken);
            }

            await BackupFolder.PublishAsync(options.TargetPath, bakName, async partial =>
            {
                await using var source = File.OpenRead(staged);
                await using var target = File.Create(partial);
                await source.CopyToAsync(target, cancellationToken);
            });

            var files = fileStorage.RootPath;
            if (Directory.Exists(files) && Directory.EnumerateFiles(files, "*", SearchOption.AllDirectories).Any())
            {
                // After the database, never before it: a file is written before its row is committed, so
                // every file the backed-up database names is in this archive.
                await BackupFolder.PublishAsync(
                    options.TargetPath,
                    BackupFolder.FilesArchiveName(database, stamp),
                    partial => Task.Run(
                        () => ZipFile.CreateFromDirectory(
                            files, partial, CompressionLevel.Optimal, includeBaseDirectory: false),
                        cancellationToken));
            }

            BackupFolder.Prune(options.TargetPath, database, options.Keep);
            logger.LogInformation("Backup {File} written to {Folder}", bakName, options.TargetPath);

            return Status(verified);
        }
        finally
        {
            if (File.Exists(staged))
            {
                File.Delete(staged);
            }

            Running.Release();
        }
    }

    /// <summary>
    /// Has SQL Server read the file back and compare its checksums (D136). A damaged file fails the
    /// backup, because the Admin must not be told that it worked.
    /// </summary>
    /// <remarks>
    /// Reading a backup back needs the <c>CREATE DATABASE</c> permission, which the runtime login
    /// deliberately may not have (D63). Then the backup is kept and reported as not checked.
    /// </remarks>
    private async Task<bool> VerifyAsync(
        SqlConnection connection,
        string path,
        CancellationToken cancellationToken)
    {
        await using var command = connection.CreateCommand();
        command.CommandTimeout = 600;
        command.CommandText = "RESTORE VERIFYONLY FROM DISK = @path WITH CHECKSUM";
        command.Parameters.AddWithValue("@path", path);

        try
        {
            await command.ExecuteNonQueryAsync(cancellationToken);
            return true;
        }
        catch (SqlException exception) when (exception.Errors.Cast<SqlError>().Any(e => e.Number == CreateDatabaseDenied))
        {
            logger.LogWarning(
                exception,
                "The backup was written but could not be verified: the login may not read backups back.");
            return false;
        }
    }

    private const int CreateDatabaseDenied = 262;
}
