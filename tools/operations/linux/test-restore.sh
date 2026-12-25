#!/usr/bin/env bash
# Proves that a RenoTrack backup can be restored, without touching the real database or files.
#
#   bash test-restore.sh [folder or .bak file]      Default: the newest backup in /var/lib/renotrack/backups
#
# Restores it as a NEW database, has SQL Server check every page, counts what is in it, and checks that every
# photo and invoice it names is in the files archive. Then it deletes the copy, because it holds customers' data.
# Ends with exit code 0 only when everything was found intact.
set -euo pipefail

copy=RenoTrack_RestoreTest
staged=/var/lib/renotrack/staging/restore-test-$$.bak
created='' files=''
fail() { echo "The restore test FAILED: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'run it as root (sudo).'
umask 077
# shellcheck source=/dev/null
. /etc/renotrack/database-admin.env
export SQLCMDPASSWORD
rows() { /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -I -h -1 -W -s '|' -Q "SET NOCOUNT ON; $1"; }

cleanup() {
  code=$?
  set +e
  rm -f "$staged"
  [ -z "$created" ] || rows "IF DB_ID('$copy') IS NOT NULL DROP DATABASE [$copy]" >/dev/null
  [ -z "$files" ] || rm -rf "$files"
  exit "$code"
}
trap cleanup EXIT

backup=${1:-/var/lib/renotrack/backups}
if [ -d "$backup" ]; then
  backup=$(find "$backup" -maxdepth 1 -type f -regextype posix-extended -regex '.*/RenoTrack_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.bak' | sort | tail -1)
fi
[ -f "$backup" ] || fail 'there is no backup at that place.'
echo "Backup: $backup"
[ "$(rows "SELECT COUNT(*) FROM sys.databases WHERE name = '$copy'")" = 0 ] || fail "a database '$copy' already exists. It is not overwritten; remove it yourself."

install -o mssql -g mssql -m 600 "$backup" "$staged"
moves=''
while IFS='|' read -r name _ type _; do
  [ -n "$name" ] || continue
  extension=mdf; [ "$type" != L ] || extension=ldf
  moves="$moves, MOVE N'$name' TO N'/var/opt/mssql/data/$copy-$name.$extension'"
done < <(rows "RESTORE FILELISTONLY FROM DISK = N'$staged'")

# No REPLACE: SQL Server itself refuses to overwrite an existing database or file.
created=yes
rows "RESTORE DATABASE [$copy] FROM DISK = N'$staged' WITH CHECKSUM$moves" >/dev/null || fail 'SQL Server could not restore it.'
rows "DBCC CHECKDB ([$copy]) WITH NO_INFOMSGS, ALL_ERRORMSGS" || fail 'SQL Server found damage.'
echo 'Restored, and SQL Server found no damage.'
for table in Leads Angebote Projects Invoices AspNetUsers; do
  printf '%-12s %s\n' "$table" "$(rows "SELECT COUNT(*) FROM [$copy].dbo.[$table]")"
done
echo 'Compare these numbers with the Dashboard.'

named=$(rows "SELECT FileUrl FROM [$copy].dbo.InspectionPhotos UNION SELECT DocumentFileUrl FROM [$copy].dbo.Invoices WHERE DocumentFileUrl IS NOT NULL")
count=$(grep -c . <<< "$named" || true)
if [ "$count" -gt 0 ]; then
  archive=$(sed -E 's|/RenoTrack_([0-9_-]+)\.bak$|/RenoTrack-Files_\1.zip|' <<< "$backup")
  [ -f "$archive" ] || fail "the database names $count file(s), but '$archive' does not exist."
  files=$(mktemp -d)
  unzip -q "$archive" -d "$files"
  while read -r name; do
    [ -s "$files/$name" ] || fail "'$name' is missing from the archive, or empty."
  done <<< "$named"
fi
echo "All $count photos and invoices the database names are in the archive."
echo 'The backup can be restored.'
