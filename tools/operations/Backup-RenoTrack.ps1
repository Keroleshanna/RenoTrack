<#
.SYNOPSIS
    Backs up the RenoTrack database and its files, the way the Dashboard's "Jetzt sichern" button does.
.DESCRIPTION
    1. SQL Server writes the backup into the staging folder and reads it back.
    2. The backup is copied to the target folder, and the uploaded files are zipped next to it.
       The database comes first: a file is stored before its row, so every file the backup names is in the archive.
    3. Only the newest backups are kept.
    The file names are the Dashboard's, so its page lists these backups and warns when they stop.
    Nothing in the database or in the file folder is changed. Any failure ends with exit code 1.

    Works with Windows PowerShell 5.1 and needs no extra tool. Signs in to SQL Server with the Windows account
    it runs under. Only if that is not possible, put a connection string into RENOTRACK_BACKUP_CONNECTION.
.EXAMPLE
    .\Backup-RenoTrack.ps1 -FilesPath D:\RenoTrack\files -StagingPath D:\RenoTrack\staging -TargetPath \\nas\renotrack
#>
[CmdletBinding()]
param(
    [string] $SqlServer = 'localhost',
    [string] $Database = 'RenoTrack',
    # FileStorage:RootPath of the API.
    [Parameter(Mandatory)] [string] $FilesPath,
    # SQL Server's own service account writes here, so it must be a folder on the database server.
    [Parameter(Mandatory)] [string] $StagingPath,
    # Backup:TargetPath of the API. Another machine or a synchronised folder.
    [Parameter(Mandatory)] [string] $TargetPath,
    # How many backups of each kind stay.
    [ValidateRange(1, 1000)] [int] $Keep = 14
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Written under another name first, so a copy that breaks off is never taken for a backup.
function Publish-File([string] $Name, [scriptblock] $Write) {
    $partial = Join-Path $TargetPath "$Name.partial"
    try {
        if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Force }
        & $Write $partial
        Move-Item -LiteralPath $partial -Destination (Join-Path $TargetPath $Name) -Force
    }
    finally {
        if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Force }
    }
}

function Remove-OldBackup([string] $Pattern) {
    Get-ChildItem -LiteralPath $TargetPath -File |
        Where-Object { $_.Name -cmatch $Pattern } |
        Sort-Object -Property Name -Descending |
        Select-Object -Skip $Keep |
        Remove-Item -Force
}

$staged = $null
try {
    foreach ($folder in $FilesPath, $StagingPath, $TargetPath) {
        if (-not (Test-Path -LiteralPath $folder -PathType Container)) { throw "The folder '$folder' does not exist or cannot be reached." }
    }

    $connectionString = $env:RENOTRACK_BACKUP_CONNECTION
    if (-not $connectionString) { $connectionString = "Server=$SqlServer;Database=master;Integrated Security=True" }

    $stamp = (Get-Date).ToString('yyyy-MM-dd_HHmm', [Globalization.CultureInfo]::InvariantCulture)
    $backupName = "${Database}_$stamp.bak"
    # The Dashboard's button may be writing "RenoTrack_<stamp>.bak" into the same folder.
    $staged = Join-Path $StagingPath "scheduled-$PID-$backupName"

    $connection = New-Object System.Data.SqlClient.SqlConnection $connectionString
    try {
        $connection.Open()
        $command = $connection.CreateCommand()
        $command.CommandTimeout = 0
        [void] $command.Parameters.AddWithValue('@path', $staged)

        # COPY_ONLY leaves another backup product's chain alone.
        $command.CommandText = "BACKUP DATABASE [$($Database.Replace(']', ']]'))] TO DISK = @path WITH INIT, CHECKSUM, COPY_ONLY"
        [void] $command.ExecuteNonQuery()

        $command.CommandText = 'RESTORE VERIFYONLY FROM DISK = @path WITH CHECKSUM'
        [void] $command.ExecuteNonQuery()
    }
    finally {
        $connection.Dispose()
    }

    Publish-File $backupName { param($partial) Copy-Item -LiteralPath $staged -Destination $partial }

    if (Get-ChildItem -LiteralPath $FilesPath -Recurse -File | Select-Object -First 1) {
        Publish-File "$Database-Files_$stamp.zip" {
            param($partial)
            # A photo being uploaded at this very moment is locked. It is not in the database backup, so waiting is enough.
            for ($attempt = 1; ; $attempt++) {
                try {
                    [IO.Compression.ZipFile]::CreateFromDirectory($FilesPath, $partial, [IO.Compression.CompressionLevel]::Fastest, $false)
                    return
                }
                catch {
                    if ($attempt -ge 5) { throw }
                    if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Force }
                    Start-Sleep -Seconds 10
                }
            }
        }
    }

    $name = [regex]::Escape($Database)
    Remove-OldBackup "^${name}_\d{4}-\d{2}-\d{2}_\d{4}\.bak$"
    Remove-OldBackup "^${name}-Files_\d{4}-\d{2}-\d{2}_\d{4}\.zip$"

    Write-Output "Backed up and read back: $(Join-Path $TargetPath $backupName)"
}
catch {
    [Console]::Error.WriteLine("The backup failed: $($_.Exception.Message)")
    exit 1
}
finally {
    if ($staged -and (Test-Path -LiteralPath $staged)) { Remove-Item -LiteralPath $staged -Force }
}
exit 0
