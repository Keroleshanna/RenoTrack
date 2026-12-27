# RUNBOOK.md — Installing and Operating the RenoTrack Runtime Package

**Status:** Living document, introduced with the runtime package (**D119**). It is shipped inside every package. It names no company, host or provider: every value in `<angle brackets>` is yours. The settings themselves are listed in `DEPLOYMENT_CONFIGURATION.md`, in the package's `configuration/` folder.

**What the package is.** CI builds `renotrack-<commit>` from a clean checkout. Deploy the one from the run on `main`; packages built for a pull request are for testing. GitHub deletes artifacts after a while, so **keep your own copy of every package you deploy**: a rollback needs it.

| Folder | Content | Runs as |
|---|---|---|
| `api/` | The API, with the Dashboard inside it (`wwwroot/`) | `dotnet RenoTrack.Api.dll` |
| `website/` | The customer pages and the public website | `dotnet RenoTrack.Website.dll` |
| `provisioning/` | Creates the roles and the first Admin | `dotnet RenoTrack.AccountProvisioning.dll` |
| `operations/` | Scheduled backup and restore test: for Windows (§4), and in `linux/` with installation and update for Ubuntu (§11) | PowerShell, Bash |
| `email-check/` | Sends one test message to the company itself (§9) | `dotnet RenoTrack.EmailCheck.dll` |
| `configuration/` | Settings templates and the list of all settings | – |
| `migrations/` | Applies schema changes | `efbundle-win-x64.exe` or `efbundle-linux-x64` |

**What is never in it, and must live outside the application folders:** secrets, the content pack, uploaded photos and issued invoices (`FileStorage:RootPath`), and the Website's Data Protection keys.

---

## 1. Prerequisites

- [ ] The **ASP.NET Core 10 runtime** on every machine that runs the API, the Website or the provisioning tool. The migration bundles need no .NET.
- [ ] On Linux: `tzdata` (without it the API refuses to start) and the ICU libraries (`libicu`).
- [ ] A SQL Server and an **empty database**, created beforehand.
- [ ] Two database logins: a **deployment** login that may change the schema, and a **runtime** login that may only read and write data. The API never needs more.
- [ ] A durable, backed-up directory for `FileStorage:RootPath`. It holds every issued invoice, and an issued invoice is never generated again.
- [ ] A TLS certificate for both host names. On Windows, IIS holds it (2.7); elsewhere a reverse proxy does (§7).
- [ ] Two host names: one for staff (API and Dashboard), one for customers (Website).
- [ ] On Windows: IIS and the **ASP.NET Core 10 Hosting Bundle**, which contains the runtime. Install IIS first.

---

## 2. First installation

**On an Ubuntu server, use §11 instead of this section.** Its scripts do these steps.

Do the steps in this order. Each one refuses to run if the one before it is missing.

**2.1 Put the connection string into the environment, not into the command history.** The bundle and the provisioning tool both read `ConnectionStrings__RenoTrackDb`. Use the deployment login.

PowerShell:

```powershell
$env:ConnectionStrings__RenoTrackDb = [Net.NetworkCredential]::new('', (Read-Host 'Connection string' -AsSecureString)).Password
```

Linux:

```bash
read -rs ConnectionStrings__RenoTrackDb && export ConnectionStrings__RenoTrackDb
```

Never use the bundle's `--connection` option: it puts the password into the history and the process list. **If the variable is not set, the bundle uses a developer's LocalDB instead of your server**, so check that it is set. Leave connection pooling on (the default); step 2.3 needs it.

**2.2 Apply the migrations.** Safe to run again.

```powershell
.\migrations\efbundle-win-x64.exe
```

```bash
chmod +x migrations/efbundle-linux-x64 && ./migrations/efbundle-linux-x64
```

**Never give the bundle a migration name.** With an older name it removes newer tables and columns, and the data in them.

**2.3 Create the roles.** Exactly `Admin` and `Inspector`, both or neither. It creates no account. Safe to run again.

```powershell
dotnet provisioning/RenoTrack.AccountProvisioning.dll initialize-roles
```

**2.4 Create the first Admin.** The password is asked for twice and never shown. It is never an argument.

```powershell
dotnet provisioning/RenoTrack.AccountProvisioning.dll provision-admin --email <address> --name "<display name>"
```

Exit codes: 0 done, 1 wrong usage, 2 database not ready, 3 refused, 4 password too weak.

**2.5 Close that terminal**, so the deployment login is gone from the environment.

**2.6 Fill in the settings.** Copy the two templates and edit the copies, not the templates:

```powershell
$release = 'D:\RenoTrack\releases\<commit>'
Copy-Item "$release\configuration\api.template.json" "$release\api\appsettings.Production.json"
Copy-Item "$release\configuration\website.template.json" "$release\website\appsettings.Production.json"
```

In a JSON file every `\` in a path is written `\\`. The signing key is a random value nobody needs to know:

```powershell
$bytes = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes); [Convert]::ToBase64String($bytes)
```

The company's name, contact details, Impressum and Datenschutz for the customer pages go into the content folder that `ContentPack:RootPath` names. `configuration/CONTENT_PACK.md` describes its two files. Without `Site` in it, there is no marketing website, only the customer pages.

Keep a copy of both filled-in files in the company's password store: a rebuilt server needs them.

**2.7 Start both applications.** An application runs as Production unless it is told otherwise.

**On Windows, with IIS.** IIS answers the browser itself, so there is no reverse proxy to configure. In a **Windows PowerShell** window (not PowerShell 7) started as administrator:

```powershell
Import-Module WebAdministration
$release = 'D:\RenoTrack\releases\<commit>'
$certificate = '<thumbprint of the certificate in Local Computer, Personal>'
$sites = @(
  @{ Name = 'RenoTrackApi';     Folder = 'api';     HostName = '<staff host>' },
  @{ Name = 'RenoTrackWebsite'; Folder = 'website'; HostName = '<customer host>' })

foreach ($site in $sites) {
  New-WebAppPool -Name $site.Name
  $pool = "IIS:\AppPools\$($site.Name)"
  Set-ItemProperty $pool -Name managedRuntimeVersion -Value ''
  Set-ItemProperty $pool -Name startMode -Value AlwaysRunning
  Set-ItemProperty $pool -Name processModel.idleTimeout -Value ([TimeSpan]::Zero)
  Set-ItemProperty $pool -Name processModel.loadUserProfile -Value $true

  $folder = "$release\$($site.Folder)"
  icacls $folder /grant "IIS AppPool\$($site.Name):(OI)(CI)RX"
  # Administrators, SYSTEM and the application itself; nobody else.
  icacls "$folder\appsettings.Production.json" /inheritance:r /grant '*S-1-5-32-544:F' '*S-1-5-18:F' "IIS AppPool\$($site.Name):R"

  New-Website -Name $site.Name -PhysicalPath $folder -ApplicationPool $site.Name -HostHeader $site.HostName -Port 443 -Ssl -SslFlags 1
  (Get-WebBinding -Name $site.Name -Protocol https).AddSslCertificate($certificate, 'My')
  New-WebBinding -Name $site.Name -Protocol http -Port 80 -HostHeader $site.HostName
  # IIS would log full paths, and the paths of customers' links are their credentials (§7).
  Set-ItemProperty "IIS:\Sites\$($site.Name)" -Name logFile.enabled -Value $false
}
icacls 'D:\RenoTrack\files' /grant 'IIS AppPool\RenoTrackApi:(OI)(CI)M'
# The content folder, and for the Dashboard's backup button also the staging and the target folder:
icacls 'D:\RenoTrack\content' /grant 'IIS AppPool\RenoTrackWebsite:(OI)(CI)RX'
icacls 'D:\RenoTrack\staging' /grant 'IIS AppPool\RenoTrackApi:(OI)(CI)M'
```

- **The database login without a password:** `Server=<server>;Database=RenoTrack;Trusted_Connection=True;TrustServerCertificate=True`. If SQL Server runs on the same machine, the login is `IIS AppPool\RenoTrackApi`; on another machine it is this server's computer account, `<DOMAIN>\<SERVER>$`.

```sql
CREATE LOGIN [IIS AppPool\RenoTrackApi] FROM WINDOWS;
USE [RenoTrack];
CREATE USER [IIS AppPool\RenoTrackApi] FOR LOGIN [IIS AppPool\RenoTrackApi];
ALTER ROLE db_datareader ADD MEMBER [IIS AppPool\RenoTrackApi];
ALTER ROLE db_datawriter ADD MEMBER [IIS AppPool\RenoTrackApi];
-- Only for the Dashboard's backup button:
ALTER ROLE db_backupoperator ADD MEMBER [IIS AppPool\RenoTrackApi];
```

- **The Website calls the API on the same server.** Add `127.0.0.1 <staff host>` to `C:\Windows\System32\drivers\etc\hosts`, set `PublicApi:BaseUrl` to `https://<staff host>`, and set the API's `TrustedForwarders:KnownProxies` to `[ "127.0.0.1" ]`. Otherwise all customers share one rate limit.
- **Do not install IIS's "WebDAV Publishing".** It answers PUT and DELETE itself, and saving in the Dashboard fails with 405.
- **Errors** are in the Event Viewer under Windows Logs, Application. If a site answers 500.30, the reason is there, and §6 explains it.

**Anywhere else**, start each application **from its own folder**. Started from any other folder, it can answer style sheets and scripts with empty files. How they are kept running (systemd, for example) is the host's decision.

```powershell
cd <package>/api; dotnet RenoTrack.Api.dll
```

```powershell
cd <package>/website; dotnet RenoTrack.Website.dll
```

**2.8 Check.**

- [ ] `https://<staff host>/` shows the sign-in page, and the Admin can sign in.
- [ ] Reloading `https://<staff host>/benutzer` keeps the page.
- [ ] `https://<staff host>/api/v1/leads` answers 401 in a browser that is not signed in.
- [ ] The staff host's responses carry `Strict-Transport-Security`. If not, `TrustedForwarders` does not name the proxy (§7).
- [ ] `https://<customer host>/angebot/test` shows the German "not found" page. "Temporarily unavailable" means the Website cannot reach the API.
- [ ] The "Before launch" list in `DEPLOYMENT_CONFIGURATION.md` is done.

---

## 3. Updating

The API starts only on a database whose migrations match its version exactly. So an update has a short downtime, and the order matters.

1. Keep the running package. Unpack the new one **beside** it, never over it: leftover files of the old version would be served.
2. Stop the API and the Website.
3. **Back up the database** (§4).
4. Run the new package's migration bundle (2.1, 2.2). If the release has no new migration, it changes nothing.
5. Run `initialize-roles`. It changes nothing when the roles exist.
6. Copy both `appsettings.Production.json` files into the new package.
7. Start the new API and Website, and repeat the checks in 2.8.

With IIS, step 2 is `Stop-Website` and `Stop-WebAppPool` for both names. Steps 6 and 7 are:

```powershell
foreach ($site in @{ Name = 'RenoTrackApi'; Folder = 'api' }, @{ Name = 'RenoTrackWebsite'; Folder = 'website' }) {
  $folder = "$release\$($site.Folder)"
  Copy-Item "$oldRelease\$($site.Folder)\appsettings.Production.json" $folder
  icacls $folder /grant "IIS AppPool\$($site.Name):(OI)(CI)RX"
  icacls "$folder\appsettings.Production.json" /inheritance:r /grant '*S-1-5-32-544:F' '*S-1-5-18:F' "IIS AppPool\$($site.Name):R"
  Set-ItemProperty "IIS:\Sites\$($site.Name)" -Name physicalPath -Value $folder
  Start-WebAppPool $site.Name; Start-Website $site.Name
}
```

`$release` is the new package and `$oldRelease` the running one. Rolling back (§5) is the same with the two exchanged.

---

## 4. Backup and restore rehearsal

**Back up together:** the database, and the `FileStorage:RootPath` directory. Also keep the configuration and secrets, the content pack, the Data Protection keys and the deployed packages. Back up the database first and the files second: an extra file is harmless, a missing one is a lost invoice.

**From the Dashboard** (Verwaltung, "Datensicherung"), once `Backup:TargetPath` and `Backup:StagingPath` are set. It writes a `.bak` and a `.zip` of the files, in the right order, and says whether SQL Server could read the backup back. "Not checked" means that the runtime login may not do that; check it with the deployment login as in the script below. The page warns when the newest backup in that folder is older than `Backup:WarnAfterDays`.

**On a schedule.** The application has no timer, on purpose (D136). On Windows, `operations/Register-RenoTrackBackup.ps1` adds a daily task to the Task Scheduler.

1. Create a Windows account only for this, for example `FIRMA\svc-renotrack-backup`. Give it "Log on as a batch job", read access to the files, and write access to the staging and the target folder. The target belongs on another machine.
2. Give SQL Server's service account write access to the staging folder, and the new account the rights to back up and to read a backup back:

```sql
CREATE LOGIN [FIRMA\svc-renotrack-backup] FROM WINDOWS;
ALTER SERVER ROLE dbcreator ADD MEMBER [FIRMA\svc-renotrack-backup];
USE [RenoTrack];
CREATE USER [FIRMA\svc-renotrack-backup] FOR LOGIN [FIRMA\svc-renotrack-backup];
ALTER ROLE db_backupoperator ADD MEMBER [FIRMA\svc-renotrack-backup];
```

3. Copy `operations/` to a folder that updates do not replace, and which only administrators can write to. In a PowerShell window started as administrator:

```powershell
powershell -ExecutionPolicy Bypass -File .\Register-RenoTrackBackup.ps1 -Account FIRMA\svc-renotrack-backup -At 21:00 `
  -FilesPath D:\RenoTrack\files -StagingPath D:\RenoTrack\staging -TargetPath \\nas\renotrack
```

4. Start it once and wait for the result. `0` means that the backup was written and read back.

```powershell
Start-ScheduledTask -TaskName 'RenoTrack Backup'
(Get-ScheduledTaskInfo -TaskName 'RenoTrack Backup').LastTaskResult
```

5. Set the API's `Backup:TargetPath` to the same target, `Backup:Keep` to the same number (14), and `Backup:WarnAfterDays` to `2`. The Dashboard then lists these backups and warns when they stop.
6. Run the restore test below.

If the result is not `0`, run `Backup-RenoTrack.ps1` by hand with the same arguments under that account. It names the reason. Each archive holds all files, so plan for 14 times their size.

**To restore** (with the applications stopped, using the deployment login):

```powershell
sqlcmd -S <server> -E -b -Q "RESTORE DATABASE [RenoTrack] FROM DISK = N'<file>.bak' WITH REPLACE, CHECKSUM"
```

Then put the files back into `FileStorage:RootPath` without deleting what is there, and start the package that belongs to that database. `WITH REPLACE` overwrites the database: **back up the current one first**, even if it is damaged. Read §5 before restoring a database that customers have worked with.

**A backup nobody has restored is not a backup.** Before going live, and then every quarter:

```powershell
powershell -ExecutionPolicy Bypass -File .\Test-RenoTrackRestore.ps1 -BackupPath \\nas\renotrack -StagingPath D:\RenoTrack\staging
```

It takes the newest backup, restores it **as a new database** `RenoTrack_RestoreTest`, has SQL Server check it, unpacks the files into a new folder, and checks that every photo and every invoice is there. It cannot overwrite the real database or the real files. At the end it deletes both copies. Compare the numbers it prints with the Dashboard, and write down how long it took. The account needs the `dbcreator` role; a test server is better than the production server.

**Once before going live, also open the copy with the application:**

1. Run the same command with `-Keep -RehearsalFilesPath D:\RenoTrack\restore-test`.
2. Start the API from the same package on another port, with `ConnectionStrings__RenoTrackDb` naming `RenoTrack_RestoreTest` and `FileStorage__RootPath` naming that folder, where customers cannot reach it. **Point its email settings at a test mail server**: this copy holds real customers' addresses.
3. Sign in, open a Project, and download an issued invoice's PDF.
4. Stop it, then delete the copy: `DROP DATABASE [RenoTrack_RestoreTest]` and the folder. They hold personal data.

---

## 5. Rolling back

**The release had no new migration:** stop, start the previous package. Nothing else.

**The release had a new migration:** the previous package refuses the newer database, correctly. Restore the backup from §3 step 3, then start the previous package. Migrations are not run backwards.

**Restoring loses everything entered since that backup.** Decide quickly, before staff and customers work in the new version. If an invoice or an Angebot went out after the backup, do not simply restore: the number sequences go back too, so **the next invoice would get a number a customer already holds**. Prefer a corrected release. If you must restore, record those documents first, and clear the next steps with the company's tax adviser.

**Leave the file storage directory as it is.** Files newer than the restored database are harmless, and they may be the only copy of an invoice a customer already has.

---

## 6. When the API refuses to start

It stops on purpose and says why, on the console and in the log.

| The message contains | What to do |
|---|---|
| `Cannot connect to the RenoTrack database` | Check the connection string, that the server is reachable, and that the database exists |
| `the database is missing N migration(s)` | Run **this package's** migration bundle |
| `its schema is newer than this build` | An older package is running on a newer database. Start the matching package, or see §5 |
| `Required Identity role(s) missing` | Run `initialize-roles` |
| `'Database:Mode' is 'Migrate', which is refused` | Remove that setting, or set it to `Verify` |
| `'Email:Enabled' must be true` | Configure the `Email` settings |
| `'DevelopmentBootstrap:Enabled' is true` | Remove that setting. It belongs to developers' machines |
| The name of any other setting | That setting is missing or wrong. See `DEPLOYMENT_CONFIGURATION.md` |

The warning "published without the Dashboard" means that `api/wwwroot` is missing: the package is incomplete, or the API was started from the wrong folder.

`initialize-roles` and `provision-admin` exit with 2 and the same messages. `Another role provisioning run is still in progress` means exactly that: wait, then run it again. An Admin who is locked out gets a new temporary password with `reset-admin-password --email <address>`.

---

## 7. Reverse proxy and forwarded headers

With IIS as in 2.7 there is no proxy, and only the lines about the Website and about logging apply. IIS's own request log records full paths, so 2.7 turns it off for both sites: the Website's calls to the API carry the same paths.

- The proxy ends TLS, redirects HTTP to HTTPS, passes on the original `Host`, and sets `X-Forwarded-For` and `X-Forwarded-Proto` itself instead of trusting the visitor's.
- **`TrustedForwarders` in both applications names that proxy**, and nothing wider. Without it the API sends no `Strict-Transport-Security`, and all customers share one rate limit.
- **The Website should call the API directly** (`PublicApi:BaseUrl` with an internal HTTPS address), not through the public proxy. Each application reads one forwarding step only, so a second proxy in between can put all customers into one rate limit. Also add the Website's own address to the API's `TrustedForwarders`.
- The proxy must not log the `X-RenoTrack-Intake-Key` header, or the paths under `/angebot/`, `/invoice/` and `/api/v1/public/`. Those paths are customers' credentials.
- `Strict-Transport-Security` makes browsers insist on HTTPS for the staff host for 30 days. Be sure the certificate renews.

---

## 8. Keep the Website's Data Protection keys

The Website signs its forms with keys that ASP.NET Core stores in the home directory of the account it runs under: `%LOCALAPPDATA%\ASP.NET\DataProtection-Keys` on Windows, `~/.aspnet/DataProtection-Keys` on Linux. Run it under a dedicated account whose home directory survives restarts and updates, and keep that account when updating. Under IIS, turn on "Load User Profile".

If the keys are lost, nothing is damaged, but a customer who had the accept or decline page open gets an error when sending it and must reload the page.

---

## 9. Test the company's mailbox

Do this before the first customer gets an email. The tool uses the API's own `Email__…` settings and can write only to `Email:AdminRecipients` and `Email:FromAddress`. `Email__Enabled` may still be `false`.

1. In a PowerShell window, set the settings. The password goes in without being shown:

```powershell
$env:Email__Host = 'smtp.example.de'; $env:Email__Port = '587'; $env:Email__SecurityMode = 'StartTls'
$env:Email__FromAddress = 'angebote@example.de'; $env:Email__FromDisplayName = '<company>'
$env:Email__AdminRecipients__0 = 'buero@example.de'
$env:Email__Username = 'angebote@example.de'
$env:Email__Password = [Net.NetworkCredential]::new('', (Read-Host 'Password' -AsSecureString)).Password
```

2. Show the settings. This sends nothing: `dotnet email-check/RenoTrack.EmailCheck.dll`
3. Send one message: `dotnet email-check/RenoTrack.EmailCheck.dll --to buero@example.de`
4. Check that it is in the inbox and not in the spam folder, that the sender's name and the umlauts are right, and that a reply goes to the right address.
5. Add a **private address of your own at another provider** to `Email__AdminRecipients__1` and send one there too. Open the message's headers: `spf`, `dkim` and `dmarc` should all say `pass`. If not, the domain's DNS records are missing something, and customers will find your invoices in their spam folder.
6. Close the window, so the password is gone from the environment.

Exit codes: 0 done, 1 wrong usage or a refused address, 2 a setting is missing, 3 not sent, with the reason.

**With a Microsoft 365 mailbox, read this first.** Microsoft starts switching off signing in with a password for sending at the end of January 2027; an administrator can get an exemption until 31 March 2027. RenoTrack signs in with a password (D148). Use a relay or a mail provider that keeps accepting one, or have OAuth built first.

---

## 10. Before the first real customer

Everything here happens on the company's server or belongs to the company. In this order:

- [ ] §2 done, and every check in 2.8 passed.
- [ ] The API's startup warnings read. Each one names a setting left empty on purpose.
- [ ] The mailbox test arrived, also at another provider (§9).
- [ ] The scheduled backup ran once, and its restore test passed (§4).
- [ ] One complete trial run with a made-up customer and **your own email address**: enquiry, visit with a photo, Angebot, accept it through the emailed link, project, invoice, payment. Compare the name, tax number and IBAN on the invoice PDF with the company's papers.
- [ ] The tax adviser has seen that PDF (`INVOICING_OPEN_QUESTIONS.md` in the repository, above all the retention notice for private customers).
- [ ] Impressum and Datenschutz open on the customer host.
- [ ] Decided whether closed enquiries are erased after a month, as the company's privacy notice says (§12).
- [ ] **Start with an empty database.** The trial's Angebot and invoice took numbers, and an invoice is never deleted. Do the trial with a database and a file folder of its own. Then repeat 2.1 to 2.5 and the SQL commands of 2.7 for the real database, and change the connection string and `FileStorage:RootPath`.
- [ ] The Inspectors' accounts are created under "Benutzer", and each of them has signed in once.

---

## 11. On an Ubuntu 24.04 server

For one rented server (VPS) with at least 4 GB of memory, better 8, that runs nothing else. Three scripts replace §2, §3 and the Windows scripts of §4. Everything else in this file still applies.

| Place on the server | Content |
|---|---|
| `/etc/renotrack/` | Settings, passwords, certificate, `content/`. **Keep a copy in the company's password store** |
| `/var/lib/renotrack/` | `files/` (photos and issued invoices), `backups/`, `staging/` |
| `/opt/renotrack/releases/` | The installed packages. `/opt/renotrack/current` points to the running one |

**11.1 Before you start.**

- [ ] Ubuntu 24.04, without a control panel. Sign in with an SSH key, and turn password sign-in off.
- [ ] In the domain's DNS, two `A` records point to the server's IPv4 address: the staff host and the customer host. If the provider gives the server an IPv6 address, add `AAAA` records too, or none at all. Leave the records of the company's website and mail as they are.
- [ ] The package from the CI run on `main`, copied to the server and unpacked, for example to `/root/renotrack-<commit>`. Do not rename the folder: its name tells you later which version is running.

**11.2 Prepare the server.** Read [Microsoft's terms](https://www.microsoft.com/licensing/) for SQL Server Express and [Let's Encrypt's](https://letsencrypt.org/repository/) first: the command accepts both.

```bash
cd /root/renotrack-<commit>/operations/linux
bash setup-server.sh --staff-host <staff host> --customer-host <customer host> --accept-sql-server-license --certificate-email <address>
```

It creates an **empty** database, random passwords, and settings files in which everything the server knows is filled in. Running it again changes no existing setting. If the DNS is not ready, leave out `--certificate-email` and run it again later with it.

**11.3 Fill in the rest.** `nano /etc/renotrack/api.json`: `Email`, `CompanyLegalIdentity`, `Branding`. `nano /etc/renotrack/website.json`: once `site.json` and `legal.json` are in `/etc/renotrack/content/` (`CONTENT_PACK.md`), set `ContentPack:RootPath` to that folder and run `chgrp -R renotrack-web /etc/renotrack/content && chmod -R g=rX /etc/renotrack/content`. Then test the mailbox (§9).

**11.4 Install.** The Admin's password is asked for twice and not shown.

```bash
bash deploy-release.sh --admin-email <address> --admin-name "<name>"
```

Afterwards the database holds the two roles and this one account, and nothing else. Do the checks in 2.8.

**11.5 Copy the backups away from the server.** Every evening at 21:00 a backup is written to `/var/lib/renotrack/backups`, and the newest 14 stay. **That alone does not survive the loss of the server.** The provider's own snapshots are no replacement either: they are rarer and in the same account. Set up a second place with `rclone config` (OneDrive, for example; the backups hold customers' data, so prefer an rclone `crypt` destination, and keep its password outside the server). Then:

```bash
nano /etc/renotrack/backup.env                     # OFFSITE=onedrive:RenoTrack-Backups
systemctl start renotrack-backup && journalctl -u renotrack-backup -n 5
bash /opt/renotrack/current/operations/linux/test-restore.sh
```

The other side keeps 60 days. The Dashboard warns when backups stop, but it sees only those on the server: look into the other place once a month. Repeat the restore test every quarter; give it a folder to test a backup you fetched back.

**11.6 Update.** Unpack the new package beside the old one and run its script:

```bash
bash /root/renotrack-<new commit>/operations/linux/deploy-release.sh
```

It stops the applications for a few minutes, makes a backup, updates the database, starts the new version and checks that it answers. If something fails before the database was changed, the previous version runs again by itself. Otherwise it stops and says so; then read §5. To go back to a version with the same database, run that version's script. A package needs almost 2 GB: delete old folders in `/opt/renotrack/releases`, but keep the previous one.

**11.7 After the trial run (§10), start empty.** This **deletes the database**. Only before the first real customer:

```bash
bash /opt/renotrack/current/operations/linux/backup.sh
systemctl stop renotrack-api renotrack-web
mv /var/lib/renotrack/files /var/lib/renotrack/files-trial
(. /etc/renotrack/database-admin.env; SQLCMDPASSWORD=$SQLCMDPASSWORD /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -Q 'DROP DATABASE [RenoTrack]')
```

Then run `setup-server.sh` (11.2) and `deploy-release.sh` (11.4) again, both from `/opt/renotrack/current/operations/linux`. Settings, passwords and the certificate stay.

**11.8 Restore for real.** Read §5 first.

```bash
systemctl stop renotrack-api renotrack-web
install -o mssql -g mssql -m 600 <file>.bak /var/lib/renotrack/staging/restore.bak
(. /etc/renotrack/database-admin.env; SQLCMDPASSWORD=$SQLCMDPASSWORD /opt/mssql-tools18/bin/sqlcmd -S 127.0.0.1 -U sa -C -b -Q "RESTORE DATABASE [RenoTrack] FROM DISK = N'/var/lib/renotrack/staging/restore.bak' WITH REPLACE, CHECKSUM")
rm /var/lib/renotrack/staging/restore.bak
unzip -n <file>.zip -d /var/lib/renotrack/files && chown -R renotrack-api:renotrack-api /var/lib/renotrack/files
systemctl start renotrack-api renotrack-web
```

On a new server, run 11.2 first, with the saved `/etc/renotrack` put back **before** it. After restoring, run `setup-server.sh` once more if the applications cannot sign in to the database.

**11.9 Once a month.** `apt update && apt upgrade`, then `reboot`, in the evening. Ubuntu installs its own security updates by itself, but SQL Server's come only this way, and a running application uses an updated .NET only after a restart.

**Good to know.** `systemctl status renotrack-api renotrack-web` shows whether both run, and `journalctl -u renotrack-api -n 50` why not (§6). After changing a settings file: `systemctl restart renotrack-api renotrack-web`. The customer pages reach the API at port 8443, which only the server itself can open. nginx logs no requests on purpose (§7).

---

## 12. Erasing closed enquiries after one month

RenoTrack erases an enquiry one month after it was closed without a job, with its photos, notes and Angebote (BR-17). Open enquiries, customers, projects and invoices are never touched. **It is off until you switch it on, and it cannot be undone.**

1. Make a backup (§4, on Ubuntu `systemctl start renotrack-backup`).
2. In the API's settings file, set `LeadRetention` to `{ "Enabled": true }`. In a settings file from before this version, add the section.
3. Restart the API. It erases what is already due at once, and looks again every hour. Each erased enquiry is one line in the log, with its number and no name. The startup warning "Closed enquiries are not erased" is gone.

**An enquiry must be closed for its month to begin.** One that nobody closes is kept forever: disqualify it, or record the customer's answer to its Angebot.

**What the erasure does not reach:**

- **Backups.** The server keeps the newest 14, about two weeks. The copy elsewhere is deleted after 60 days, and Google Drive keeps deleted files in its trash for up to 30 more. So an erased enquiry can be in a backup for about three months. After restoring an old backup, the API erases what is due again when it starts.
- **The company's mailbox and WhatsApp.** The notice of a new enquiry carries the name, phone number and email address.
