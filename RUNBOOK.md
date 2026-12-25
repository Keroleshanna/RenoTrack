# RUNBOOK.md — Installing and Operating the RenoTrack Runtime Package

**Status:** Living document, introduced with the runtime package (**D119**). It is shipped inside every package. It names no company, host or provider: every value in `<angle brackets>` is yours. The settings themselves are listed in the repository's `DEPLOYMENT_CONFIGURATION.md`.

**What the package is.** CI builds `renotrack-<commit>` from a clean checkout. Deploy the one from the run on `main`; packages built for a pull request are for testing. GitHub deletes artifacts after a while, so **keep your own copy of every package you deploy**: a rollback needs it.

| Folder | Content | Runs as |
|---|---|---|
| `api/` | The API, with the Dashboard inside it (`wwwroot/`) | `dotnet RenoTrack.Api.dll` |
| `website/` | The customer pages and the public website | `dotnet RenoTrack.Website.dll` |
| `provisioning/` | Creates the roles and the first Admin | `dotnet RenoTrack.AccountProvisioning.dll` |
| `migrations/` | Applies schema changes | `efbundle-win-x64.exe` or `efbundle-linux-x64` |

**What is never in it, and must live outside the application folders:** secrets, the content pack, uploaded photos and issued invoices (`FileStorage:RootPath`), and the Website's Data Protection keys.

---

## 1. Prerequisites

- [ ] The **ASP.NET Core 10 runtime** on every machine that runs the API, the Website or the provisioning tool. The migration bundles need no .NET.
- [ ] On Linux: `tzdata` (without it the API refuses to start) and the ICU libraries (`libicu`).
- [ ] A SQL Server and an **empty database**, created beforehand.
- [ ] Two database logins: a **deployment** login that may change the schema, and a **runtime** login that may only read and write data. The API never needs more.
- [ ] A durable, backed-up directory for `FileStorage:RootPath`. It holds every issued invoice, and an issued invoice is never generated again.
- [ ] A TLS certificate and a reverse proxy, or certificates on both applications (§7).
- [ ] Two host names: one for staff (API and Dashboard), one for customers (Website).
- [ ] The settings in `DEPLOYMENT_CONFIGURATION.md`, as environment variables or from a secret store.

---

## 2. First installation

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

**2.6 Start both applications** with the runtime login and `ASPNETCORE_ENVIRONMENT=Production`, **each from its own folder**. Started from any other folder, it can answer style sheets and scripts with empty files.

```powershell
cd <package>/api; dotnet RenoTrack.Api.dll
```

```powershell
cd <package>/website; dotnet RenoTrack.Website.dll
```

How they are kept running (a Windows service, IIS, systemd) is the host's decision.

**2.7 Check.**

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
6. Start the new API and Website with the same configuration, and repeat the checks in 2.7.

---

## 4. Backup and restore rehearsal

**Back up together:** the database, and the `FileStorage:RootPath` directory. Also keep the configuration and secrets, the content pack, the Data Protection keys and the deployed packages. Back up the database first and the files second: an extra file is harmless, a missing one is a lost invoice.

**From the Dashboard** (Verwaltung, "Datensicherung"), once `Backup:TargetPath` and `Backup:StagingPath` are set. It writes a `.bak` and a `.zip` of the files, in the right order, and says whether SQL Server could read the backup back. "Not checked" means that the runtime login may not do that; check it with the deployment login as in the script below. The page warns when the newest backup in that folder is older than `Backup:WarnAfterDays`.

**On a schedule.** The application has no timer, on purpose (D136). Use the operating system's. On Windows, save this as `backup.ps1` outside the package, adapt the first four lines, and run it daily with the Task Scheduler under an account that may back up the database and read the files:

```powershell
$server = "localhost"; $database = "RenoTrack"
$files  = "D:\RenoTrack\files"
$staging = "D:\RenoTrack\staging"    # SQL Server's service account must be able to write here
$target = "\\nas\renotrack"          # another machine
$ErrorActionPreference = "Stop"
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$bak = Join-Path $staging "scheduled-$database-$stamp.bak"

sqlcmd -S $server -E -b -Q "BACKUP DATABASE [$database] TO DISK = N'$bak' WITH INIT, CHECKSUM"
if ($LASTEXITCODE -ne 0) { throw "The backup failed." }
sqlcmd -S $server -E -b -Q "RESTORE VERIFYONLY FROM DISK = N'$bak' WITH CHECKSUM"
if ($LASTEXITCODE -ne 0) { throw "The backup cannot be read back." }
Copy-Item $bak $target; Remove-Item $bak

# The files after the database, never before it.
robocopy $files (Join-Path $target "files") /E /R:2 /W:5
if ($LASTEXITCODE -ge 8) { throw "Copying the files failed." }
exit 0
```

`robocopy /E` adds and never deletes, so an invoice removed by mistake is still in the copy. The script does not delete old `.bak` files; decide how long to keep them. **It has not been run on a production machine.** Run it once by hand and restore the result before relying on it.

**To restore** (with the applications stopped, using the deployment login):

```powershell
sqlcmd -S <server> -E -b -Q "RESTORE DATABASE [RenoTrack] FROM DISK = N'<file>.bak' WITH REPLACE, CHECKSUM"
```

Then put the files back into `FileStorage:RootPath` without deleting what is there, and start the package that belongs to that database. `WITH REPLACE` overwrites the database: **back up the current one first**, even if it is damaged. Read §5 before restoring a database that customers have worked with.

**A backup nobody has restored is not a backup.** Before going live, and regularly afterwards:

1. Restore the database under another name, and the files into another directory.
2. Start the API from the same package against those copies, on a machine customers cannot reach. **Point its email settings at a test mail server**: this copy holds real customers' addresses.
3. Sign in, open a Project, and download an issued invoice's PDF.
4. Write down how long it took. That is your real recovery time.
5. Delete the copies. They contain personal data.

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

- The proxy ends TLS, redirects HTTP to HTTPS, passes on the original `Host`, and sets `X-Forwarded-For` and `X-Forwarded-Proto` itself instead of trusting the visitor's.
- **`TrustedForwarders` in both applications names that proxy**, and nothing wider. Without it the API sends no `Strict-Transport-Security`, and all customers share one rate limit.
- **The Website should call the API directly** (`PublicApi:BaseUrl` with an internal HTTPS address), not through the public proxy. Each application reads one forwarding step only, so a second proxy in between can put all customers into one rate limit. Also add the Website's own address to the API's `TrustedForwarders`.
- The proxy must not log the `X-RenoTrack-Intake-Key` header, or the paths under `/angebot/`, `/invoice/` and `/api/v1/public/`. Those paths are customers' credentials.
- `Strict-Transport-Security` makes browsers insist on HTTPS for the staff host for 30 days. Be sure the certificate renews.

---

## 8. Keep the Website's Data Protection keys

The Website signs its forms with keys that ASP.NET Core stores in the home directory of the account it runs under: `%LOCALAPPDATA%\ASP.NET\DataProtection-Keys` on Windows, `~/.aspnet/DataProtection-Keys` on Linux. Run it under a dedicated account whose home directory survives restarts and updates, and keep that account when updating. Under IIS, turn on "Load User Profile".

If the keys are lost, nothing is damaged, but a customer who had the accept or decline page open gets an error when sending it and must reload the page.
