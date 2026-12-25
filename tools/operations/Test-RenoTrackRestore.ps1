<#
.SYNOPSIS
    Proves that a RenoTrack backup can be restored, without touching the real database or files.
.DESCRIPTION
    1. Restores the backup as a NEW database. An existing database of that name is refused, never overwritten,
       and so is the backup's own database name.
    2. Has SQL Server check every page of the copy, and counts what is in it.
    3. Unpacks the files into a NEW folder, and checks that every photo and invoice the copy names is there.
    4. Deletes both copies, because they hold customers' data. -Keep leaves them, to start a test API on them.
    Ends with exit code 0 only when everything was found intact.

    The account needs the right to create databases (dbcreator). Run it on a test server if you have one; on the
    production server it only costs disk space and some load.
.EXAMPLE
    .\Test-RenoTrackRestore.ps1 -BackupPath \\nas\renotrack -StagingPath D:\RenoTrack\staging
#>
[CmdletBinding()]
param(
    [string] $SqlServer = 'localhost',
    # A .bak file, or the folder whose newest backup of -Database is taken.
    [Parameter(Mandatory)] [string] $BackupPath,
    [string] $Database = 'RenoTrack',
    # SQL Server's own service account reads the backup here.
    [Parameter(Mandatory)] [string] $StagingPath,
    [string] $RehearsalDatabase = 'RenoTrack_RestoreTest',
    # Must not exist yet. The default is a new folder in the temporary folder.
    [string] $RehearsalFilesPath,
    [switch] $Keep
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Invoke-Query([string] $Sql, [hashtable] $Parameters = @{}) {
    $command = $connection.CreateCommand()
    $command.CommandTimeout = 0
    $command.CommandText = $Sql
    foreach ($key in $Parameters.Keys) { [void] $command.Parameters.AddWithValue($key, $Parameters[$key]) }
    $table = New-Object System.Data.DataTable
    $reader = $command.ExecuteReader()
    try { $table.Load($reader) } finally { $reader.Dispose() }
    return , $table
}

function Format-Name([string] $Name) { "[$($Name.Replace(']', ']]'))]" }

$connection = $null
$staged = $null
$created = $false
$extracted = $false
$failed = $false
$watch = [Diagnostics.Stopwatch]::StartNew()
try {
    if (Test-Path -LiteralPath $BackupPath -PathType Container) {
        $pattern = "^$([regex]::Escape($Database))_\d{4}-\d{2}-\d{2}_\d{4}\.bak$"
        $backup = Get-ChildItem -LiteralPath $BackupPath -File | Where-Object { $_.Name -cmatch $pattern } |
            Sort-Object -Property Name -Descending | Select-Object -First 1
        if (-not $backup) { throw "There is no backup of '$Database' in '$BackupPath'." }
    }
    else {
        $backup = Get-Item -LiteralPath $BackupPath
    }
    Write-Output "Backup: $($backup.FullName)"

    if (-not $RehearsalFilesPath) { $RehearsalFilesPath = Join-Path ([IO.Path]::GetTempPath()) "RenoTrack-RestoreTest-$([Guid]::NewGuid().ToString('N'))" }
    if (Test-Path -LiteralPath $RehearsalFilesPath) { throw "'$RehearsalFilesPath' already exists. Name a new folder." }

    $connectionString = $env:RENOTRACK_BACKUP_CONNECTION
    if (-not $connectionString) { $connectionString = "Server=$SqlServer;Database=master;Integrated Security=True" }
    $connection = New-Object System.Data.SqlClient.SqlConnection $connectionString
    $connection.Open()

    $staged = Join-Path $StagingPath "restore-test-$PID.bak"
    Copy-Item -LiteralPath $backup.FullName -Destination $staged

    # ---- The database ----------------------------------------------------------------------------
    $header = Invoke-Query 'RESTORE HEADERONLY FROM DISK = @path' @{ '@path' = $staged }
    if ($header.Rows[0]['DatabaseName'] -eq $RehearsalDatabase) { throw "'$RehearsalDatabase' is the name of the backed-up database itself. Choose another one." }
    $existing = Invoke-Query 'SELECT DB_ID(@name) AS Id' @{ '@name' = $RehearsalDatabase }
    if ($existing.Rows[0]['Id'] -isnot [DBNull]) { throw "A database '$RehearsalDatabase' already exists. It is not overwritten; choose another name or remove it yourself." }

    $folders = Invoke-Query "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(4000)) AS Data, CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(4000)) AS [Log]"
    $unique = [Guid]::NewGuid().ToString('N')
    $moves = @()
    foreach ($file in (Invoke-Query 'RESTORE FILELISTONLY FROM DISK = @path' @{ '@path' = $staged }).Rows) {
        if ($file['Type'] -eq 'L') { $target = "$($folders.Rows[0]['Log'])$unique-$($moves.Count).ldf" }
        else { $target = "$($folders.Rows[0]['Data'])$unique-$($moves.Count).mdf" }
        $moves += "MOVE N'$($file['LogicalName'].Replace("'", "''"))' TO N'$($target.Replace("'", "''"))'"
    }

    # From here on the copy is ours to remove, also when the restore breaks off half-way. No REPLACE: SQL Server
    # itself refuses to overwrite an existing database or file.
    $created = $true
    [void] (Invoke-Query "RESTORE DATABASE $(Format-Name $RehearsalDatabase) FROM DISK = @path WITH CHECKSUM, $($moves -join ', ')" @{ '@path' = $staged })
    Write-Output "Restored as '$RehearsalDatabase'."

    [void] (Invoke-Query "DBCC CHECKDB ($(Format-Name $RehearsalDatabase)) WITH NO_INFOMSGS, ALL_ERRORMSGS")
    Write-Output 'SQL Server found no damage.'

    $connection.ChangeDatabase($RehearsalDatabase)
    foreach ($table in 'Leads', 'Angebote', 'Projects', 'Invoices') {
        Write-Output ("{0,-10} {1}" -f $table, (Invoke-Query "SELECT COUNT(*) AS N FROM $table").Rows[0]['N'])
    }
    Write-Output "Newest enquiry (UTC): $((Invoke-Query 'SELECT MAX(CreatedAt) AS Newest FROM Leads').Rows[0]['Newest'])"
    Write-Output 'Compare these numbers with the Dashboard.'

    # ---- The files -------------------------------------------------------------------------------
    $named = @((Invoke-Query 'SELECT FileUrl FROM InspectionPhotos UNION SELECT DocumentFileUrl FROM Invoices WHERE DocumentFileUrl IS NOT NULL').Rows |
            ForEach-Object { $_['FileUrl'] })
    $archive = Join-Path $backup.DirectoryName ($backup.Name -creplace '_(\d{4}-\d{2}-\d{2}_\d{4})\.bak$', '-Files_$1.zip')
    if (Test-Path -LiteralPath $archive) {
        [void] (New-Item -ItemType Directory -Path $RehearsalFilesPath)
        $extracted = $true
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $RehearsalFilesPath)
    }
    elseif ($named.Count -gt 0) {
        throw "The database names $($named.Count) file(s), but '$archive' does not exist."
    }

    $missing = @($named | Where-Object {
            $file = Get-Item -LiteralPath (Join-Path $RehearsalFilesPath $_) -ErrorAction SilentlyContinue
            -not $file -or $file.Length -eq 0
        })
    if ($missing.Count -gt 0) { throw "$($missing.Count) of $($named.Count) photos and invoices are missing or empty, for example '$($missing[0])'." }
    Write-Output "All $($named.Count) photos and invoices the database names are in the archive."
    Write-Output "The backup can be restored. It took $([Math]::Ceiling($watch.Elapsed.TotalMinutes)) minute(s)."
}
catch {
    $failed = $true
    [Console]::Error.WriteLine("The restore test failed: $($_.Exception.GetBaseException().Message)")
}
finally {
    if ($staged -and (Test-Path -LiteralPath $staged)) { Remove-Item -LiteralPath $staged -Force }
    if ($Keep -and -not $failed) {
        Write-Output "Kept: database '$RehearsalDatabase' and '$RehearsalFilesPath'. Both hold customers' data; delete them afterwards."
    }
    else {
        if ($created -and $connection.State -eq 'Open') {
            $connection.ChangeDatabase('master')
            [void] (Invoke-Query "IF DB_ID(@name) IS NOT NULL DROP DATABASE $(Format-Name $RehearsalDatabase)" @{ '@name' = $RehearsalDatabase })
        }
        if ($extracted) { Remove-Item -LiteralPath $RehearsalFilesPath -Recurse -Force }
    }
    if ($connection) { $connection.Dispose() }
}
if ($failed) { exit 1 }
exit 0
