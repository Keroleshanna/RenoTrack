#!/usr/bin/env bash
# Backs up the RenoTrack database and its files, the way the Dashboard's "Jetzt sichern" button does.
#
# SQL Server writes the backup and reads it back, the files are zipped next to it, and only the newest of each
# are kept. The database comes first: a file is stored before its row, so every file the backup names is in the
# archive. The names are the Dashboard's, so its page lists these backups and warns when they stop.
# Then both are copied to OFFSITE (/etc/renotrack/backup.env), if set. Any failure ends with exit code 1.
set -euo pipefail

keep=14
offsite_days=60
data=/var/lib/renotrack
database=RenoTrack
umask 027

[ "$(id -u)" = 0 ] || { echo 'Run it as root (sudo).' >&2; exit 1; }
# shellcheck source=/dev/null
. /etc/renotrack/database-admin.env
export SQLCMDPASSWORD
OFFSITE=''
# shellcheck source=/dev/null
. /etc/renotrack/backup.env

stamp=$(date +%Y-%m-%d_%H%M)
backup=${database}_$stamp.bak
archive=$database-Files_$stamp.zip
# The Dashboard's button may be writing "RenoTrack_<stamp>.bak" into the same folder.
staged=$data/staging/scheduled-$$-$backup
finish() {
  local code=$?
  rm -f "$staged" "$data/backups/$backup.partial" "$data/backups/$archive.partial"
  [ "$code" = 0 ] || { echo 'The backup FAILED.' >&2; exit 1; }
}
trap finish EXIT

# COPY_ONLY leaves another backup product's chain alone.
/opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -Q "SET NOCOUNT ON;
  BACKUP DATABASE [$database] TO DISK = N'$staged' WITH INIT, CHECKSUM, COPY_ONLY;
  RESTORE VERIFYONLY FROM DISK = N'$staged' WITH CHECKSUM;"

# Written under another name first, so a copy that breaks off is never taken for a backup.
publish() { chown renotrack-api:renotrack-api "$1.partial"; chmod 640 "$1.partial"; mv -f "$1.partial" "$1"; }
cp "$staged" "$data/backups/$backup.partial"
publish "$data/backups/$backup"

if [ -n "$(find "$data/files" -type f -print -quit)" ]; then
  # zip appends ".zip" to a name without an extension; this one has one.
  (cd "$data/files" && zip -q -r -1 "$data/backups/$archive.partial" .)
  publish "$data/backups/$archive"
fi

prune() { find "$data/backups" -maxdepth 1 -type f -regextype posix-extended -regex ".*/$1_[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.$2" | sort -r | tail -n "+$((keep + 1))" | xargs -r -d '\n' rm -f; }
prune "$database" bak
prune "$database-Files" zip
echo "Backed up and read back: $data/backups/$backup"

if [ -n "$OFFSITE" ]; then
  # "copy", never "sync": an emptied folder here must not empty the other side too.
  copied=(--include "/$backup" --include "/$archive")
  rclone copy "$data/backups" "$OFFSITE" "${copied[@]}"
  rclone check "$data/backups" "$OFFSITE" --one-way "${copied[@]}"
  rclone delete "$OFFSITE" --min-age "${offsite_days}d" --include "/${database}_*.bak" --include "/$database-Files_*.zip"
  echo "Copied to $OFFSITE"
else
  echo 'WARNING: OFFSITE is not set in /etc/renotrack/backup.env. This backup is lost together with the server.' >&2
fi
