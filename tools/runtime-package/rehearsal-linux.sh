#!/usr/bin/env bash
# Rehearses the Linux installation (RUNBOOK.md section 11) from the published package, on a clean Ubuntu 24.04
# with systemd. Runs in CI as root, without the source tree. It proves the deployment steps, not the business
# workflow. Usage: rehearsal-linux.sh <package directory>
set -euo pipefail

package=$(cd "$1" && pwd)
operations=$package/operations/linux
staff=app.renotrack.test
customer=kunde.renotrack.test
password="Rehearsal#1a$(openssl rand -hex 12)"
echo "::add-mask::$password"
log=$(mktemp)

ok() { echo "ok  $*"; }
bad() { echo "FAILED: $*" >&2; tail -60 "$log" >&2; exit 1; }
equal() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1: expected '$2', got '$3'"; fi; }
quietly() { "$@" > "$log" 2>&1; }
sql() { (. /etc/renotrack/database-admin.env; SQLCMDPASSWORD=$SQLCMDPASSWORD /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -d RenoTrack -C -b -I -h -1 -W -Q "SET NOCOUNT ON; $1"); }
status() { curl -s -o /dev/null -w '%{http_code}' --resolve "$1:443:127.0.0.1" --resolve "$1:80:127.0.0.1" "${@:3}" "$2"; }
running() { basename "$(readlink -f /opt/renotrack/current)"; }

# A certificate of our own, trusted by this machine, because the Website verifies the API's for real.
install -d -m 700 /etc/renotrack/tls
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$staff" -addext "subjectAltName=DNS:$staff,DNS:$customer" \
  -keyout /etc/renotrack/tls/privkey.pem -out /etc/renotrack/tls/fullchain.pem 2>/dev/null
cp /etc/renotrack/tls/fullchain.pem /usr/local/share/ca-certificates/renotrack-rehearsal.crt
update-ca-certificates >/dev/null 2>&1

# 1. The server.
setup=(bash "$operations/setup-server.sh" --staff-host "$staff" --customer-host "$customer" --accept-sql-server-license)
quietly "${setup[@]}" || bad 'setup-server.sh'
ok 'setup-server.sh prepares the server'
before=$(sha256sum /etc/renotrack/*.json /etc/renotrack/*.env)
quietly "${setup[@]}" || bad 'setup-server.sh, second run'
equal 'setup-server.sh can run again and changes no setting or password' "$before" "$(sha256sum /etc/renotrack/*.json /etc/renotrack/*.env)"
ss -ltnH | awk '{ print $4 }' | grep -E ':(1433|5000|5001|8443)$' | grep -vE '^(127\.0\.0\.1|\[::1\]):' && bad 'an internal port is open to the outside'
ok 'SQL Server is reachable from this server only'
ufw status | grep -q '^Status: active' || bad 'the firewall is off'
ok 'the firewall is on'

# 2. The first installation refuses unfinished settings, and then works.
deploy=(bash "$operations/deploy-release.sh")
if quietly "${deploy[@]}" --admin-email admin@renotrack.test --admin-name Rehearsal <<< "$password"; then bad 'an unfilled api.json must be refused'; fi
grep -q "Email:Host" "$log" || bad 'the refusal names the missing setting'
ok 'the installation stops and names the missing setting'
fill() { sed -i -E "s|^( *\"$1\": )(\"\"\|\[\])|\1$2|" /etc/renotrack/api.json; }
fill Host '"smtp.renotrack.test"'
fill FromAddress '"noreply@renotrack.test"'
fill FromDisplayName '"Rehearsal"'
fill AdminRecipients '["admin@renotrack.test"]'
quietly "${deploy[@]}" || bad 'deploy-release.sh, first installation'
ok 'deploy-release.sh installs the package'
equal 'the only account is the Admin' 1 "$(sql 'SELECT COUNT(*) FROM AspNetUsers')"
for table in Leads Inspections Angebote Customers Projects Invoices CatalogItems; do
  equal "$table is empty" 0 "$(sql "SELECT COUNT(*) FROM $table")"
done

# 3. What a browser sees.
equal 'staff: the Dashboard' 200 "$(status $staff https://$staff/benutzer)"
equal 'staff: the API needs a sign-in' 401 "$(status $staff https://$staff/api/v1/leads)"
curl -sI --resolve "$staff:443:127.0.0.1" "https://$staff/" | grep -qi '^strict-transport-security: max-age=2592000' || bad 'HSTS is missing'
ok 'staff: HSTS is sent, so the API knows its proxy'
equal 'customers: an unknown link is 404, so the Website reaches the API' 404 "$(status $customer https://$customer/angebot/rehearsal-token)"
equal 'HTTP is redirected' 301 "$(status $customer http://$customer/)"
login=$(curl -s --resolve "$staff:443:127.0.0.1" -H 'Content-Type: application/json' -d "{\"email\":\"admin@renotrack.test\",\"password\":\"$password\"}" "https://$staff/api/v1/auth/login")
token=$(sed -E 's/.*"accessToken":"([^"]+)".*/\1/' <<< "$login")
equal 'the Admin signs in' 200 "$(status $staff https://$staff/api/v1/leads -H "Authorization: Bearer $token")"

# 4. Backups: from the Dashboard and from the timer, and back again.
folder=rehearsal
install -d -o renotrack-api -g renotrack-api "/var/lib/renotrack/files/$folder"
echo 'a file' > "/var/lib/renotrack/files/$folder/file.txt"
equal 'the Dashboard'"'"'s backup button' 200 "$(status $staff https://$staff/api/v1/backup -X POST -H "Authorization: Bearer $token")"
equal 'the button leaves nothing in the staging folder' 0 "$(find /var/lib/renotrack/staging -type f | wc -l)"
offsite=$(mktemp -d)
sed -i "s|^OFFSITE=.*|OFFSITE=$offsite|" /etc/renotrack/backup.env
systemctl start renotrack-backup.service || { journalctl -u renotrack-backup -n 40 --no-pager; bad 'the scheduled backup'; }
equal 'the scheduled backup is also copied away from the server' 2 "$(find "$offsite" -type f | wc -l)"
systemctl is-active --quiet renotrack-backup.timer || bad 'the timer is not active'
ok 'the timer is active'
quietly bash "$operations/test-restore.sh" "$offsite" || bad 'test-restore.sh'
grep -q 'The backup can be restored' "$log" || bad 'test-restore.sh says so'
equal 'the restore test removes its copy' 0 "$(sql "SELECT COUNT(*) FROM sys.databases WHERE name = 'RenoTrack_RestoreTest'")"

# 5. An update, and one that fails.
first=$(running)
# Hard links: a package is large.
cp -rl "$package" "$package-next"
quietly bash "$package-next/operations/linux/deploy-release.sh" || bad 'the update'
equal 'the update runs the new version' "$first-next" "$(running)"
equal 'the update keeps the account' 1 "$(sql 'SELECT COUNT(*) FROM AspNetUsers')"
cp -rl "$package" "$package-broken"
rm "$package-broken/website/RenoTrack.Website.dll"
echo 'broken' > "$package-broken/website/RenoTrack.Website.dll"
if quietly bash "$package-broken/operations/linux/deploy-release.sh"; then bad 'a broken package must be refused'; fi
equal 'after a failed update the previous version runs' "$first-next" "$(running)"
for _ in $(seq 60); do [ "$(status $staff https://$staff/api/v1/leads)" != 401 ] || break; sleep 1; done
equal 'and answers' 401 "$(status $staff https://$staff/api/v1/leads)"

# 6. After the trial run: an empty database again, as the runbook describes it.
sql "INSERT INTO AspNetRoles (Name, NormalizedName) VALUES ('Trial', 'TRIAL')" >/dev/null
systemctl stop renotrack-api renotrack-web
(. /etc/renotrack/database-admin.env; SQLCMDPASSWORD=$SQLCMDPASSWORD /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -Q 'DROP DATABASE [RenoTrack]')
installed=/opt/renotrack/current/operations/linux
quietly bash $installed/setup-server.sh --staff-host "$staff" --customer-host "$customer" --accept-sql-server-license || bad 'setup after the trial'
quietly bash $installed/deploy-release.sh --admin-email admin@renotrack.test --admin-name Rehearsal <<< "$password" || bad 'deploy after the trial'
equal 'after the trial only the two roles exist' 2 "$(sql 'SELECT COUNT(*) FROM AspNetRoles')"
equal 'and only the Admin' 1 "$(sql 'SELECT COUNT(*) FROM AspNetUsers')"

# 7. No secret and no customer link in any log.
journalctl --no-pager -o cat > "$log"
cat /var/log/nginx/*.log >> "$log" 2>/dev/null || true
if grep -qF -e "$password" "$log"; then bad 'the password is in a log' ; fi
if grep -F 'rehearsal-token' "$log" | grep -qv 'COMMAND='; then bad 'a customer link is in a log'; fi
ok 'no password and no customer link in the logs'
echo
echo 'Linux rehearsal passed.'
