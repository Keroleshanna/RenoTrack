#!/usr/bin/env bash
# Prepares an empty Ubuntu 24.04 server for RenoTrack. Run it once, as root. Running it again repairs what
# is missing and keeps every password, setting, certificate and file that already exists.
#
# It installs the ASP.NET Core runtime, SQL Server Express, nginx and certbot, opens only SSH, HTTP and
# HTTPS, and creates an EMPTY database, the accounts, the folders, the settings files, the services and
# the daily backup. It starts no application and creates no user: deploy-release.sh does that.
#
# --accept-sql-server-license confirms Microsoft's licence terms for SQL Server Express.
# --certificate-email orders the certificate from Let's Encrypt and confirms its terms. Both host names must
#   already point to this server. Without it a temporary certificate is used that no browser accepts; run
#   the script again with it once the names point here.
set -euo pipefail

usage="Usage: setup-server.sh --staff-host <name> --customer-host <name> --accept-sql-server-license [--certificate-email <address>]"
staff_host='' customer_host='' certificate_email='' license=''
while [ $# -gt 0 ]; do
  case "$1" in
    --staff-host) staff_host=${2:?$usage}; shift 2 ;;
    --customer-host) customer_host=${2:?$usage}; shift 2 ;;
    --certificate-email) certificate_email=${2:?$usage}; shift 2 ;;
    --accept-sql-server-license) license=yes; shift ;;
    *) echo "$usage" >&2; exit 1 ;;
  esac
done

fail() { echo "Setup stopped: $*" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

[ "$(id -u)" = 0 ] || fail 'run it as root (sudo).'
# shellcheck source=/dev/null
[ "$(. /etc/os-release && echo "$ID $VERSION_ID")" = 'ubuntu 24.04' ] || fail 'this script is for Ubuntu 24.04.'
[ "$license" = yes ] || fail "the SQL Server licence was not accepted. $usage"
for host in "$staff_host" "$customer_host"; do
  [[ $host =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || fail "'$host' is not a host name in lower case, without https://. $usage"
done
[ "$staff_host" != "$customer_host" ] || fail 'staff and customers need two different host names.'

here=$(cd "$(dirname "$0")" && pwd)
templates=$here/../../configuration
[ -f "$templates/api.template.json" ] || fail 'run this script from inside the unpacked package.'
umask 077

step 'Packages'
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq ca-certificates curl gnupg
[ -f /usr/share/keyrings/microsoft-prod.gpg ] ||
  curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --batch --dearmor -o /usr/share/keyrings/microsoft-prod.gpg
chmod 644 /usr/share/keyrings/microsoft-prod.gpg
for list in mssql-server-2025 prod; do
  grep -rqs "packages.microsoft.com/ubuntu/24.04/$list " /etc/apt/sources.list.d ||
    curl -fsSL "https://packages.microsoft.com/config/ubuntu/24.04/$list.list" -o "/etc/apt/sources.list.d/renotrack-$list.list"
done
chmod 644 /etc/apt/sources.list.d/*
apt-get update -q
ACCEPT_EULA=Y apt-get install -yq aspnetcore-runtime-10.0 libicu74 tzdata mssql-server mssql-tools18 \
  nginx certbot rclone zip unzip openssl ufw unattended-upgrades
timedatectl set-timezone Europe/Berlin

step 'Firewall: SSH, HTTP and HTTPS only'
for port in $(sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }' | sort -u | grep . || echo 22); do ufw allow "$port/tcp"; done
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

step 'Accounts and folders'
for name in api web; do
  id "renotrack-$name" >/dev/null 2>&1 ||
    useradd --system --user-group --create-home --home-dir "/var/lib/renotrack-$name" --shell /usr/sbin/nologin "renotrack-$name"
done
install -d -m 755 /etc/renotrack /opt/renotrack /opt/renotrack/releases /var/lib/renotrack
install -d -m 750 -o renotrack-api -g renotrack-api /var/lib/renotrack/files /var/lib/renotrack/backups
# SQL Server writes a backup here and the API takes it away: the folder's group is given to every file in it.
install -d -m 2770 -o mssql -g renotrack-api /var/lib/renotrack/staging
install -d -m 750 -g renotrack-web /etc/renotrack/content
printf 'STAFF_HOST=%s\nCUSTOMER_HOST=%s\n' "$staff_host" "$customer_host" > /etc/renotrack/hosts.env

step 'SQL Server Express, reachable from this server only'
new_password() { echo "Rt1-$(openssl rand -hex 24)"; }
admin=/etc/renotrack/database-admin.env
if [ ! -f "$admin" ]; then
  [ ! -f /var/opt/mssql/data/master.mdf ] || fail "SQL Server is already set up here, but $admin is missing."
  printf 'SQLCMDPASSWORD=%s\n' "$(new_password)" > "$admin"
fi
# shellcheck source=/dev/null
. "$admin"
export SQLCMDPASSWORD
if [ ! -f /var/opt/mssql/data/master.mdf ]; then
  /opt/mssql/bin/mssql-conf set network.ipaddress 127.0.0.1
  MSSQL_PID=Express ACCEPT_EULA=Y MSSQL_SA_PASSWORD=$SQLCMDPASSWORD /opt/mssql/bin/mssql-conf -n setup accept-eula
fi
systemctl enable mssql-server
systemctl start mssql-server
sql() { /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -I -h -1 -W "$@"; }
for attempt in $(seq 60); do
  sql -Q 'SELECT 1' >/dev/null 2>&1 && break
  [ "$attempt" -lt 60 ] || fail 'SQL Server does not answer. See: journalctl -u mssql-server'
  sleep 2
done
sql -Q "IF DB_ID('RenoTrack') IS NULL CREATE DATABASE [RenoTrack]"

step 'Settings files'
# Fills one empty value of a template and leaves its comments in place.
fill() {
  grep -qE "^ *\"$2\": (\"\"|\[\])" "$1" || fail "the template has no empty \"$2\"."
  sed -i -E "s|^( *\"$2\": )(\"\"\|\[\])|\1$3|" "$1"
}
data=/var/lib/renotrack
api=/etc/renotrack/api.json
if [ ! -f "$api" ]; then
  runtime_password=$(new_password)
  # Through standard input, so the password is not in the process list.
  sql >/dev/null <<SQL
IF SUSER_ID('renotrack') IS NULL CREATE LOGIN [renotrack] WITH PASSWORD = '$runtime_password';
ELSE ALTER LOGIN [renotrack] WITH PASSWORD = '$runtime_password';
SQL
  draft=$(mktemp /etc/renotrack/draft.XXXXXX)
  cat "$templates/api.template.json" > "$draft"
  fill "$draft" RenoTrackDb "\"Server=127.0.0.1;Database=RenoTrack;User Id=renotrack;Password=$runtime_password;TrustServerCertificate=True\""
  fill "$draft" AllowedHosts "\"$staff_host\""
  fill "$draft" SigningKey "\"$(openssl rand -base64 48 | tr -d '\n')\""
  fill "$draft" RootPath "\"$data/files\""
  fill "$draft" PublicBaseUrl "\"https://$customer_host\""
  fill "$draft" TargetPath "\"$data/backups\""
  fill "$draft" StagingPath "\"$data/staging\""
  fill "$draft" KnownProxies '["127.0.0.1"]'
  # Without a key, anyone on the internet could enter enquiries (D118). The company's website needs the same one.
  sed -i -E "s|^  // (\"LeadIntake\": \{ \"WebsiteKey\": )\"\"|  , \1\"$(openssl rand -hex 32)\"|" "$draft"
  grep -q '^  , "LeadIntake": { "WebsiteKey": "[0-9a-f]' "$draft" || fail 'the template has no place for the website key.'
  chown root:renotrack-api "$draft"; chmod 640 "$draft"
  mv "$draft" "$api"
fi
# Every time, so a database that was replaced by an empty one gets them again. The applications may read,
# write and back up, and never change the schema.
sql -d RenoTrack -Q "IF USER_ID('renotrack') IS NULL CREATE USER [renotrack] FOR LOGIN [renotrack];
  ALTER ROLE db_datareader ADD MEMBER [renotrack];
  ALTER ROLE db_datawriter ADD MEMBER [renotrack];
  ALTER ROLE db_backupoperator ADD MEMBER [renotrack];"
website=/etc/renotrack/website.json
if [ ! -f "$website" ]; then
  draft=$(mktemp /etc/renotrack/draft.XXXXXX)
  cat "$templates/website.template.json" > "$draft"
  fill "$draft" AllowedHosts "\"$customer_host\""
  fill "$draft" BaseUrl "\"https://$staff_host:8443\""
  fill "$draft" KnownProxies '["127.0.0.1"]'
  chown root:renotrack-web "$draft"; chmod 640 "$draft"
  mv "$draft" "$website"
fi
[ -f /etc/renotrack/backup.env ] || cat > /etc/renotrack/backup.env <<'ENV'
# Where the backup is copied to, outside this server: an rclone destination such as onedrive:RenoTrack-Backups.
# Empty means that the only backup is on the server it is meant to replace. RUNBOOK.md section 11 explains it.
OFFSITE=
ENV

step 'nginx'
# The customer pages call the API over HTTPS under the staff name, without leaving this server.
grep -qE "^127\.0\.0\.1[[:space:]]+$staff_host\$" /etc/hosts || echo "127.0.0.1 $staff_host" >> /etc/hosts
# A folder of our own (/etc/renotrack/tls) is replaced by a link to Let's Encrypt's once there is one.
if [ ! -e /etc/renotrack/tls/fullchain.pem ]; then
  install -d -m 700 /etc/renotrack/tls
  openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=$staff_host" -addext "subjectAltName=DNS:$staff_host,DNS:$customer_host" \
    -keyout /etc/renotrack/tls/privkey.pem -out /etc/renotrack/tls/fullchain.pem 2>/dev/null
fi
install -d -m 755 /var/www/letsencrypt
# No request is logged, and no error that would quote one: the paths of customers' links are their credentials.
cat > /etc/nginx/sites-available/renotrack <<NGINX
# Written by setup-server.sh. RUNBOOK.md section 11 explains it.
ssl_certificate     /etc/renotrack/tls/fullchain.pem;
ssl_certificate_key /etc/renotrack/tls/privkey.pem;

server {
    listen 80 default_server;
    listen [::]:80 default_server;
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    access_log off;
    error_log /var/log/nginx/error.log emerg;
    return 444;
}

server {
    listen 80;
    listen [::]:80;
    server_name $staff_host $customer_host;
    access_log off;
    error_log /var/log/nginx/error.log emerg;
    location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 301 https://\$host\$request_uri; }
}

# Staff: the API with the Dashboard.
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name $staff_host;
    access_log off;
    error_log /var/log/nginx/error.log emerg;
    client_max_body_size 64m;
    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 600s;
    }
}

# The customer pages' own way to the API. Only this server can reach it, so the visitor's address they send is
# passed on instead of replaced; otherwise all customers would share one rate limit.
server {
    listen 127.0.0.1:8443 ssl;
    server_name $staff_host;
    access_log off;
    error_log /var/log/nginx/error.log emerg;
    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$http_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}

# Customers.
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name $customer_host;
    access_log off;
    error_log /var/log/nginx/error.log emerg;
    location / {
        proxy_pass http://127.0.0.1:5001;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto https;
    }
}
NGINX
chmod 644 /etc/nginx/sites-available/renotrack
ln -sfn ../sites-available/renotrack /etc/nginx/sites-enabled/renotrack
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
if ! systemctl restart nginx; then
  journalctl -u nginx -n 20 --no-pager >&2 || true
  ss -ltnp '( sport = :80 or sport = :443 or sport = :8443 )' >&2 || true
  fail 'nginx does not start. The lines above say why; afterwards run this script again.'
fi

if [ -n "$certificate_email" ]; then
  step 'Certificate'
  certbot certonly --non-interactive --agree-tos --email "$certificate_email" --webroot -w /var/www/letsencrypt \
    --cert-name renotrack --keep-until-expiring -d "$staff_host" -d "$customer_host"
  if [ ! -L /etc/renotrack/tls ]; then
    rm -rf /etc/renotrack/tls
    ln -s /etc/letsencrypt/live/renotrack /etc/renotrack/tls
  fi
  install -d -m 755 /etc/letsencrypt/renewal-hooks/deploy
  printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/renotrack
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/renotrack
  systemctl reload nginx
fi

step 'Services and the daily backup'
service() { # name, folder, assembly, port, writable folders
  cat > "/etc/systemd/system/renotrack-$1.service" <<UNIT
[Unit]
Description=RenoTrack $2
After=network-online.target mssql-server.service
Wants=network-online.target
StartLimitIntervalSec=600
StartLimitBurst=10

[Service]
User=renotrack-$1
WorkingDirectory=/opt/renotrack/current/$2
ExecStart=/usr/bin/dotnet $3
Environment=ASPNETCORE_ENVIRONMENT=Production ASPNETCORE_URLS=http://127.0.0.1:$4 DOTNET_CLI_TELEMETRY_OPTOUT=1
Restart=on-failure
RestartSec=10
UMask=0027
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=$5

[Install]
WantedBy=multi-user.target
UNIT
}
service api api RenoTrack.Api.dll 5000 '/var/lib/renotrack /var/lib/renotrack-api'
service web website RenoTrack.Website.dll 5001 /var/lib/renotrack-web
cat > /etc/systemd/system/renotrack-backup.service <<'UNIT'
[Unit]
Description=RenoTrack backup
After=mssql-server.service

[Service]
Type=oneshot
ExecStart=/bin/bash /opt/renotrack/current/operations/linux/backup.sh
UNIT
cat > /etc/systemd/system/renotrack-backup.timer <<'UNIT'
[Unit]
Description=RenoTrack backup, every evening

[Timer]
OnCalendar=21:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
chmod 644 /etc/systemd/system/renotrack-*
systemctl daemon-reload

step 'Done'
cat <<TEXT
The server is ready. The database is empty and nothing is running yet. Next:
  1. Fill in what is still empty in $api and $website.
  2. Run deploy-release.sh with the package.
TEXT
