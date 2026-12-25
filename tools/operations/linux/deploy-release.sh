#!/usr/bin/env bash
# Installs a RenoTrack package, or updates to it. Run as root:
#
#   bash <package>/operations/linux/deploy-release.sh --admin-email <address> --admin-name "<name>"   (first time)
#   bash <package>/operations/linux/deploy-release.sh                                                 (every update)
#
# It installs the package it is part of. An update stops the applications, makes a backup, applies the
# migrations, starts the new version and checks that it answers. If anything fails and the database was not
# changed, the previous version is started again. If the database WAS changed it stops and says so, because
# only a person may decide to restore a backup (RUNBOOK.md section 5).
# The first time it also creates the only account there is: the Admin. The password is asked for.
set -euo pipefail

admin_email='' admin_name=''
usage='Usage: deploy-release.sh [--admin-email <address> --admin-name <name>]'
while [ $# -gt 0 ]; do
  case "$1" in
    --admin-email) admin_email=${2:?$usage}; shift 2 ;;
    --admin-name) admin_name=${2:?$usage}; shift 2 ;;
    *) echo "$usage" >&2; exit 1 ;;
  esac
done

fail() { echo "FAILED: $*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

[ "$(id -u)" = 0 ] || fail 'run it as root (sudo).'
package=$(cd "$(dirname "$0")/../.." && pwd -P)
for file in api/RenoTrack.Api.dll api/wwwroot/index.html website/RenoTrack.Website.dll provisioning/RenoTrack.AccountProvisioning.dll migrations/efbundle-linux-x64; do
  [ -f "$package/$file" ] || fail "the package is incomplete: $file is missing."
done
for file in hosts.env database-admin.env api.json website.json; do
  [ -f "/etc/renotrack/$file" ] || fail "/etc/renotrack/$file is missing. Run setup-server.sh first."
done
exec 9> /run/renotrack-deploy.lock
flock -n 9 || fail 'another deployment is running.'

# shellcheck source=/dev/null
. /etc/renotrack/hosts.env
# shellcheck source=/dev/null
. /etc/renotrack/database-admin.env
export SQLCMDPASSWORD
sql() { /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -d RenoTrack -C -b -I -h -1 -W -Q "SET NOCOUNT ON; $1"; }
migrations() { sql "IF OBJECT_ID('__EFMigrationsHistory') IS NULL SELECT 0 ELSE EXEC('SELECT COUNT(*) FROM __EFMigrationsHistory')"; }
# Only for the programs that may change the schema, never for the applications.
as_owner() { (cd / && ConnectionStrings__RenoTrackDb="Server=127.0.0.1;Database=RenoTrack;User Id=sa;Password=$SQLCMDPASSWORD;TrustServerCertificate=True" "$@"); }

current=/opt/renotrack/current
previous=$(readlink -f "$current" 2>/dev/null || true)
[ -d "$previous" ] || previous=''

step 'Copying the package'
release=/opt/renotrack/releases/$(basename "$package")
if [ "$package" != "$release" ]; then
  [ "$previous" != "$release" ] || fail "$(basename "$package") is already running. To restart it: systemctl restart renotrack-api renotrack-web"
  # Never over an older copy: files the package no longer has would still be served.
  rm -rf "$release"
  cp -r "$package" "$release"
fi
chown -R root:root "$release"
chmod -R u=rwX,go=rX "$release"
chmod 700 "$release/migrations/efbundle-linux-x64"
ln -sfn /etc/renotrack/api.json "$release/api/appsettings.Production.json"
ln -sfn /etc/renotrack/website.json "$release/website/appsettings.Production.json"

switch_to() { ln -sfn "$1" "$current.new" && mv -T "$current.new" "$current"; }
before=$(migrations)
undo() {
  code=$?
  trap - EXIT
  [ "$code" != 0 ] || exit 0
  set +e
  echo >&2
  if [ -z "$previous" ]; then
    systemctl disable --now renotrack-api renotrack-web renotrack-backup.timer 2>/dev/null
    rm -f "$current"
    echo 'The installation did not finish. Correct the reason above and run this script again.' >&2
  elif [ "$(migrations)" = "$before" ]; then
    switch_to "$previous"
    systemctl restart renotrack-api renotrack-web
    echo "The update did not finish. The database is unchanged and the previous version is running again: $(basename "$previous")" >&2
  else
    systemctl stop renotrack-api renotrack-web
    echo 'The update did not finish, and the database was already changed. The applications are stopped.' >&2
    echo 'The backup made at the start of this update is in /var/lib/renotrack/backups. Read RUNBOOK.md section 5 before restoring it.' >&2
  fi
  exit "$code"
}
trap undo EXIT

if [ -n "$previous" ]; then
  step 'Stopping the applications and backing up'
  systemctl stop renotrack-api renotrack-web
  bash "$release/operations/linux/backup.sh"
fi

step 'Database'
as_owner "$release/migrations/efbundle-linux-x64"
as_owner dotnet "$release/provisioning/RenoTrack.AccountProvisioning.dll" initialize-roles
if [ "$(sql 'SELECT COUNT(*) FROM AspNetUsers')" = 0 ]; then
  if [ -z "$admin_email" ] || [ -z "$admin_name" ]; then fail "there is no account yet. $usage"; fi
  as_owner dotnet "$release/provisioning/RenoTrack.AccountProvisioning.dll" provision-admin --email "$admin_email" --name "$admin_name"
fi

step 'Starting'
switch_to "$release"
systemctl enable renotrack-api renotrack-web renotrack-backup.timer
systemctl reset-failed renotrack-api renotrack-web 2>/dev/null || true
systemctl restart renotrack-api renotrack-web
systemctl start renotrack-backup.timer

# Waits until an address answers with the expected status. Asked directly, so it works before the DNS does.
expect() { # status, host, port, path, service
  local status=''
  for _ in $(seq 60); do
    status=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $2" -H 'X-Forwarded-Proto: https' "http://127.0.0.1:$3$4" || true)
    [ "$status" != "$1" ] || return 0
    sleep 1
  done
  journalctl -u "$5" -n 40 --no-pager -o cat >&2
  fail "$5 answered '$status' instead of $1 at $4. Its log is above; RUNBOOK.md section 6 explains the messages."
}
expect 200 "$STAFF_HOST" 5000 / renotrack-api
expect 401 "$STAFF_HOST" 5000 /api/v1/leads renotrack-api
expect 404 "$CUSTOMER_HOST" 5001 /angebot/test renotrack-web

step 'Done'
echo "Running: $(basename "$release")"
echo "Staff:   https://$STAFF_HOST/"
