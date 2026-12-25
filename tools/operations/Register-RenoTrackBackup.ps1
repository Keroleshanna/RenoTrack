<#
.SYNOPSIS
    Adds the daily RenoTrack backup to the Windows Task Scheduler. Run it once, as an administrator.
.DESCRIPTION
    The task runs Backup-RenoTrack.ps1 from this folder, also when nobody is signed in, and catches up after the
    machine was off. Running this script again replaces the task. The password is asked for and never an argument.
.EXAMPLE
    .\Register-RenoTrackBackup.ps1 -Account FIRMA\svc-renotrack-backup -At 21:00 -FilesPath D:\RenoTrack\files -StagingPath D:\RenoTrack\staging -TargetPath \\nas\renotrack
#>
[CmdletBinding()]
param(
    # A dedicated Windows account. SYSTEM is possible, but usually cannot write to another machine.
    [Parameter(Mandatory)] [string] $Account,
    [DateTime] $At = '21:00',
    [string] $TaskName = 'RenoTrack Backup',
    [string] $SqlServer = 'localhost',
    [string] $Database = 'RenoTrack',
    [Parameter(Mandatory)] [string] $FilesPath,
    [Parameter(Mandatory)] [string] $StagingPath,
    [Parameter(Mandatory)] [string] $TargetPath,
    [ValidateRange(1, 1000)] [int] $Keep = 14
)

$ErrorActionPreference = 'Stop'

# A trailing backslash would escape the closing quote, so it is doubled.
function Format-Argument([string] $Value) {
    if ($Value.Contains('"')) { throw "'$Value' must not contain a quotation mark." }
    '"' + ($Value -replace '(\\+)$', '$1$1') + '"'
}

$script = Join-Path $PSScriptRoot 'Backup-RenoTrack.ps1'
if (-not (Test-Path -LiteralPath $script)) { throw "'$script' is missing. Keep the scripts together." }

$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File {0} -SqlServer {1} -Database {2} -FilesPath {3} -StagingPath {4} -TargetPath {5} -Keep {6}' -f `
(Format-Argument $script), (Format-Argument $SqlServer), (Format-Argument $Database), (Format-Argument $FilesPath),
(Format-Argument $StagingPath), (Format-Argument $TargetPath), $Keep

$task = @{
    TaskName    = $TaskName
    Description = 'Backs up the RenoTrack database and files. See RUNBOOK.md, section 4.'
    Action      = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
    Trigger     = New-ScheduledTaskTrigger -Daily -At $At
    Settings    = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 4) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 30)
    User        = $Account
    Force       = $true
}
if ($Account -ne 'SYSTEM') {
    $credential = Get-Credential -UserName $Account -Message 'The account the backup runs under'
    $task.Password = $credential.GetNetworkCredential().Password
}

[void] (Register-ScheduledTask @task)
Write-Output "The task '$TaskName' runs daily at $($At.ToString('HH:mm')). Start it once now:"
Write-Output "  Start-ScheduledTask -TaskName '$TaskName'"
Write-Output "  (Get-ScheduledTaskInfo -TaskName '$TaskName').LastTaskResult    # 0 means it worked"
