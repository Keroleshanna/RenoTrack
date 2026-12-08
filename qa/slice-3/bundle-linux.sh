#!/usr/bin/env bash
# QA-ONLY (Slice 3). Runs the packaged Linux bundle against a real SQL Server 2022 container.
set -euo pipefail
bundle=$1; expected=$2
pw="Qa1#$(openssl rand -hex 16)"; echo "::add-mask::$pw"
docker run -d --name sql -e ACCEPT_EULA=Y -e "MSSQL_SA_PASSWORD=$pw" -p 127.0.0.1:1433:1433 mcr.microsoft.com/mssql/server:2022-latest >/dev/null
q() { docker exec -e "SQLCMDPASSWORD=$pw" sql /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -b -h -1 -W -Q "SET NOCOUNT ON; $1"; }
for _ in $(seq 60); do q "SELECT 1" >/dev/null 2>&1 && break; sleep 2; done
q "CREATE DATABASE RenoTrackQa"
export ConnectionStrings__RenoTrackDb="Server=127.0.0.1,1433;Database=RenoTrackQa;User Id=sa;Password=$pw;TrustServerCertificate=True"
chmod +x "$bundle"
for run in first second; do
  "$bundle" > bundle.log 2>&1 || { cat bundle.log; exit 1; }
  if grep -qF "$pw" bundle.log; then echo "FAILED: the bundle printed the password"; exit 1; fi
  q "USE RenoTrackQa; SELECT MigrationId FROM __EFMigrationsHistory ORDER BY MigrationId" | grep -E '^[0-9]{14}_' > applied.txt
  diff <(sort "$expected") applied.txt
  echo "ok  $run run: $(wc -l < applied.txt) migrations, exactly the source's"
done
users=$(q "USE RenoTrackQa; SELECT COUNT(*) FROM AspNetUsers" | tail -1); roles=$(q "USE RenoTrackQa; SELECT COUNT(*) FROM AspNetRoles" | tail -1)
[ "$users $roles" = "0 0" ]; echo "ok  no users, no roles"
dbs=$(q "SELECT name FROM sys.databases WHERE database_id > 4"); echo "databases: $dbs"; [ "$dbs" = "RenoTrackQa" ]
echo "LINUX BUNDLE PASSED"
