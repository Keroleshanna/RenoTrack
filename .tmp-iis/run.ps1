# TEMPORARY: runs the runbook's own IIS commands. Removed before the pull request.
$ErrorActionPreference='Stop'
$pkg=$args[0]; $sha=$args[1]
$book=[IO.File]::ReadAllText("$PSScriptRoot\..\RUNBOOK.md")
function Block($marker,$lang){ $i=$book.IndexOf($marker); if($i -lt 0){throw "marker $marker"}; $s=$book.IndexOf('```'+$lang,$i)+3+$lang.Length; $book.Substring($s,$book.IndexOf('```',$s)-$s) }
function Fill($t){ $t.Replace('D:\RenoTrack','C:\RenoTrack').Replace('<commit>','r1').Replace('<staff host>','intern.renotrack.test').Replace('<customer host>','kunde.renotrack.test').Replace('<thumbprint of the certificate in Local Computer, Personal>',$script:thumb) }
$root='C:\RenoTrack'; foreach($d in 'files','staging','content','target','releases'){ New-Item -ItemType Directory -Force "$root\$d" | Out-Null }
Copy-Item -Recurse $pkg "$root\releases\r1"; Copy-Item -Recurse $pkg "$root\releases\r2"
$c=New-SelfSignedCertificate -DnsName 'intern.renotrack.test','kunde.renotrack.test' -CertStoreLocation Cert:\LocalMachine\My; $script:thumb=$c.Thumbprint
$st=New-Object Security.Cryptography.X509Certificates.X509Store 'Root','LocalMachine'; $st.Open('ReadWrite'); $st.Add($c); $st.Close()
Add-Content C:\Windows\System32\drivers\etc\hosts "`r`n127.0.0.1 intern.renotrack.test`r`n127.0.0.1 kunde.renotrack.test"
$sql='localhost\SQLEXPRESS'
sqlcmd -S $sql -E -C -b -Q 'CREATE DATABASE RenoTrack'; if($LASTEXITCODE){throw 'create db'}
$env:ConnectionStrings__RenoTrackDb="Server=$sql;Database=RenoTrack;Trusted_Connection=True;TrustServerCertificate=True"
Set-Location "$root\releases\r1"
.\migrations\efbundle-win-x64.exe; if($LASTEXITCODE){throw 'bundle'}
dotnet provisioning/RenoTrack.AccountProvisioning.dll initialize-roles; if($LASTEXITCODE){throw 'roles'}
[IO.File]::WriteAllText('C:\RenoTrack\pw.txt',"Admin-Stage-2026!x`r`n"); cmd /c 'dotnet provisioning/RenoTrack.AccountProvisioning.dll provision-admin --email admin@example.test --name "Test Admin" < C:\RenoTrack\pw.txt'; if($LASTEXITCODE){throw 'admin'}; "provision exit $LASTEXITCODE"
Remove-Item Env:ConnectionStrings__RenoTrackDb
Write-Host '== 2.6 settings'
Invoke-Expression (Fill (Block '**2.6 Fill in' 'powershell'))
node "$PSScriptRoot\fill.mjs" $release; if($LASTEXITCODE){throw 'fill'}
Write-Host '== 2.7 IIS'
Invoke-Expression (Fill (Block '**On Windows, with IIS.**' 'powershell'))
Fill (Block 'The database login without a password' 'sql') | Set-Content "$root\login.sql"
sqlcmd -S $sql -E -C -b -i "$root\login.sql"; if($LASTEXITCODE){throw 'login sql'}
$svc=(Get-CimInstance Win32_Service -Filter "Name='MSSQL`$SQLEXPRESS'").StartName; icacls "$root\staging" /grant "${svc}:(OI)(CI)M"; icacls "$root\target" /grant 'IIS AppPool\RenoTrackApi:(OI)(CI)M'
Restart-WebAppPool RenoTrackApi; Restart-WebAppPool RenoTrackWebsite; Start-Sleep 5
node "$PSScriptRoot\check.mjs" first; $x=$LASTEXITCODE
if($x -eq 0){
  Write-Host '== 3 update'
  $oldRelease="$root\releases\r1"; $release="$root\releases\r2"
  Stop-Website RenoTrackApi; Stop-Website RenoTrackWebsite; Stop-WebAppPool RenoTrackApi; Stop-WebAppPool RenoTrackWebsite; Start-Sleep 3
  Invoke-Expression (Fill (Block 'With IIS, step 2 is' 'powershell'))
  Start-Sleep 5; node "$PSScriptRoot\check.mjs" second; $x=$LASTEXITCODE
  Get-Website | Format-Table name,state,physicalPath -AutoSize | Out-String | Write-Host
  "IIS log files: $(@(Get-ChildItem C:\inetpub\logs -Recurse -File -ErrorAction SilentlyContinue).Count)"
  icacls "$release\api\appsettings.Production.json"
}
Get-WinEvent -LogName Application -MaxEvents 60 | Where-Object { $_.ProviderName -match 'IIS|\.NET Runtime|ASP' -and $_.Level -le 3 } | Select-Object -First 8 | ForEach-Object { "$($_.ProviderName) $($_.Message.Substring(0,[Math]::Min(700,$_.Message.Length)))" }
exit $x
