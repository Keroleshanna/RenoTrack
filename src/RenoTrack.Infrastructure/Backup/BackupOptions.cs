namespace RenoTrack.Infrastructure.Backup;

/// <summary>
/// Where the Admin's "Jetzt sichern" button writes its backups. Optional: with no
/// <see cref="TargetPath"/> the feature is simply off and the page says so — CI and any host
/// without a backup folder start normally.
/// </summary>
public sealed class BackupOptions
{
    public const string SectionName = "Backup";

    /// <summary>The folder that keeps the backups, e.g. the OneDrive folder that syncs them to the cloud.</summary>
    public string TargetPath { get; init; } = string.Empty;

    /// <summary>
    /// The folder SQL Server writes the .bak into before it is moved to <see cref="TargetPath"/>.
    /// SQL Server runs as its own service account, which may write only here.
    /// </summary>
    public string StagingPath { get; init; } = string.Empty;

    /// <summary>How many backups of each kind (database, files) are kept; older ones are deleted.</summary>
    public int Keep { get; init; } = 8;

    /// <summary>
    /// After how many days without a backup the Dashboard warns. The default fits a weekly backup.
    /// </summary>
    public int WarnAfterDays { get; init; } = 8;

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(TargetPath) && !string.IsNullOrWhiteSpace(StagingPath);
}
