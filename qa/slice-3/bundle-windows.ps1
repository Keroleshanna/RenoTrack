# QA-ONLY (Slice 3). The bundle goes where ConnectionStrings__RenoTrackDb says, and nowhere else.
param([string]$Bundle)
# A native program's stderr is not an error in itself; `throw` still stops the script.
$ErrorActionPreference = 'Continue'
function Databases {
  $c = New-Object System.Data.SqlClient.SqlConnection 'Server=(localdb)\MSSQLLocalDB;Database=master;Trusted_Connection=True;Pooling=False'
  $c.Open(); $q = $c.CreateCommand(); $q.CommandText = 'SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name'
  $r = $q.ExecuteReader(); $names = @(); while ($r.Read()) { $names += $r.GetString(0) }; $c.Close(); return ($names -join ',')
}
$Bundle = (Resolve-Path $Bundle).Path
if ((Databases) -ne '') { throw "Not a clean LocalDB: $(Databases)" }

$env:ConnectionStrings__RenoTrackDb = 'Server=127.0.0.1,1;Database=Elsewhere;Trusted_Connection=True;TrustServerCertificate=True;Connect Timeout=3'
& $Bundle *> unreachable.log
if ($LASTEXITCODE -eq 0) { throw 'FAILED: an unreachable server reported success.' }
if ((Databases) -ne '') { throw "FAILED: fell back to LocalDB: $(Databases)" }
"ok  unreachable server: exit $LASTEXITCODE, nothing created in LocalDB"

$env:ConnectionStrings__RenoTrackDb = 'Server=(localdb)\MSSQLLocalDB;Database=QaNamedTarget;Trusted_Connection=True;TrustServerCertificate=True'
& $Bundle *> named.log
if ($LASTEXITCODE -ne 0) { Get-Content named.log; throw 'FAILED: the bundle failed.' }
if ((Databases) -ne 'QaNamedTarget') { throw "FAILED: unexpected databases: $(Databases)" }
'ok  named database migrated; the developer default database RenoTrack was not created'
'WINDOWS BUNDLE TARGET PASSED'
exit 0
