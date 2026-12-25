// Rehearses a Production installation from the published runtime package (D119), in the runbook's order.
//
// Runs in CI on Windows with SQL Server LocalDB, administrator rights and Chrome. It has no source tree:
// everything it starts comes from the package. It proves the deployment steps and the refusals, not the
// business workflow.
//
// Usage: node rehearsal.mjs <package directory> <file listing the expected migration ids, one per line>
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const root = resolve(process.argv[2]);
const expectedMigrations = readFileSync(process.argv[3], 'utf8').split(/\r?\n/).filter(Boolean).sort();
const work = mkdtempSync(join(tmpdir(), 'renotrack-rehearsal-'));

// Generated for this run only. Masked in the job log, and every process's output is searched for them.
const secrets = {
  adminPassword: `Rehearsal#1a${randomBytes(12).toString('hex')}`,
  signingKey: randomBytes(48).toString('hex'),
  certificatePassword: randomBytes(16).toString('hex'),
};
for (const secret of Object.values(secrets)) console.log(`::add-mask::${secret}`);

// A .test name, because HSTS is never sent to localhost.
const APP_HOST = 'app.renotrack.test';
const API_PORT = 7443;
const WEBSITE_PORT = 7444;
const ADMIN_EMAIL = 'rehearsal-admin@renotrack.test';

const main = `RenoTrackRehearsal${process.pid}`;
const behind = `${main}Behind`;
const connectionString = (database) =>
  `Server=(localdb)\\MSSQLLocalDB;Database=${database};Trusted_Connection=True;TrustServerCertificate=True`;

let transcript = '';
const running = [];

// ---- Helpers ----------------------------------------------------------------------------------------

function check(condition, label, detail = '') {
  if (!condition) throw new Error(`FAILED: ${label}${detail ? `\n${detail}` : ''}`);
  console.log(`ok  ${label}`);
}

function environment(extra) {
  const env = { ...process.env, ...extra };
  // Set by the PowerShell 7 parent; with it, Windows PowerShell 5.1 loads the wrong modules.
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
  return env;
}

function run(file, args, { cwd, env = {}, input = '' } = {}) {
  const result = spawnSync(file, args, { cwd, env: environment(env), input, encoding: 'utf8', timeout: 180_000 });
  if (result.error) throw result.error;
  const output = `${result.stdout}${result.stderr}`;
  transcript += output;
  return { code: result.status, output };
}

function powershell(script, env = {}) {
  const { code, output } = run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`],
    { env },
  );
  if (code !== 0) throw new Error(`PowerShell failed:\n${output}`);
  return output.split(/\r?\n/).filter(Boolean);
}

/** The first column of every row. */
function sql(database, query) {
  return powershell(
    `$c = New-Object System.Data.SqlClient.SqlConnection $env:SQL_CONNECTION; $c.Open();
     $q = $c.CreateCommand(); $q.CommandText = $env:SQL_QUERY; $r = $q.ExecuteReader();
     while ($r.Read()) { [string]$r.GetValue(0) }; $c.Close()`,
    { SQL_CONNECTION: connectionString(database), SQL_QUERY: query },
  );
}

const count = (database, table) => Number(sql(database, `SELECT COUNT(*) FROM ${table}`)[0]);
const roles = (database) => sql(database, 'SELECT Name FROM AspNetRoles ORDER BY Name').join(',');
const history = (database) => sql(database, 'SELECT MigrationId FROM __EFMigrationsHistory ORDER BY MigrationId');

const bundle = (database, ...args) =>
  run(join(root, 'migrations', 'efbundle-win-x64.exe'), args, {
    cwd: work,
    env: { ConnectionStrings__RenoTrackDb: connectionString(database) },
  });

const tool = (database, args, input = '') =>
  run('dotnet', [join(root, 'provisioning', 'RenoTrack.AccountProvisioning.dll'), ...args], {
    cwd: work,
    env: { ConnectionStrings__RenoTrackDb: connectionString(database) },
    input,
  });

const certificatePath = join(work, 'rehearsal.pfx');
const hosting = (port) => ({
  ASPNETCORE_ENVIRONMENT: 'Production',
  DOTNET_ENVIRONMENT: 'Production',
  ASPNETCORE_URLS: `https://127.0.0.1:${port}`,
  Kestrel__Certificates__Default__Path: certificatePath,
  Kestrel__Certificates__Default__Password: secrets.certificatePassword,
});

const apiEnvironment = (database, extra = {}) => ({
  ...hosting(API_PORT),
  ConnectionStrings__RenoTrackDb: connectionString(database),
  Jwt__Issuer: 'RenoTrack.Rehearsal',
  Jwt__Audience: 'RenoTrack.Rehearsal',
  Jwt__SigningKey: secrets.signingKey,
  FileStorage__RootPath: join(work, 'storage'),
  Email__Enabled: 'true',
  Email__Host: 'smtp.renotrack.test',
  Email__Port: '587',
  Email__SecurityMode: 'StartTls',
  Email__FromAddress: 'noreply@renotrack.test',
  Email__FromDisplayName: 'Rehearsal',
  Email__AdminRecipients__0: 'admin@renotrack.test',
  TokenLink__PublicBaseUrl: 'https://kunde.renotrack.test',
  ...extra,
});

/** Starts the published API and expects it to stop by itself, saying why. */
function apiRefuses(label, database, expected, extra) {
  const { code, output } = run('dotnet', ['RenoTrack.Api.dll'], {
    cwd: join(root, 'api'),
    env: apiEnvironment(database, extra),
  });
  check(code !== 0 && code !== null && output.includes(expected), `API refuses to start: ${label}`, `exit ${code}\n${output}`);
}

function start(folder, assembly, env) {
  const child = spawn('dotnet', [assembly], { cwd: join(root, folder), env: environment(env) });
  const app = { child, log: '' };
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', (data) => {
      app.log += data;
      transcript += data;
    });
  }
  running.push(app);
  return app;
}

async function stop(app) {
  if (app.child.exitCode !== null || app.child.signalCode !== null) return;
  const exited = new Promise((done) => app.child.once('exit', done));
  app.child.kill();
  await exited;
}

/**
 * One HTTPS request to 127.0.0.1 under the given host name. The certificate is not verified here; the
 * Website's call to the API and Chrome both verify it for real.
 */
function http(port, method, path, { host = APP_HOST, headers = {}, body } = {}) {
  return new Promise((done, failed) => {
    const call = request(
      { host: '127.0.0.1', port, method, path, servername: host, rejectUnauthorized: false, agent: false, headers: { Host: host, ...headers } },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (data) => (text += data));
        response.on('end', () => done({ status: response.statusCode, headers: response.headers, text }));
      },
    );
    call.on('error', failed);
    call.end(body);
  });
}

async function untilAnswering(app, port, name) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (app.child.exitCode !== null) break;
    try {
      await http(port, 'GET', '/');
      console.log(`ok  ${name} starts in Production`);
      return;
    } catch {
      await sleep(1000);
    }
  }
  throw new Error(`FAILED: ${name} does not answer\n${app.log}`);
}

// ---- Chrome, over its DevTools protocol -------------------------------------------------------------

async function openBrowser() {
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
  if (!chrome) throw new Error('FAILED: Chrome is not installed on this machine');

  const profile = join(work, 'chrome');
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', `--host-resolver-rules=MAP ${APP_HOST} 127.0.0.1`, 'about:blank',
  ], { stdio: 'ignore' });
  running.push({ child, log: '' });

  const portFile = join(profile, 'DevToolsActivePort');
  for (let attempt = 0; attempt < 60 && !existsSync(portFile); attempt++) await sleep(500);
  await sleep(500);
  const port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    socket.onopen = done;
    socket.onerror = () => failed(new Error('FAILED: no DevTools connection'));
  });

  const pending = new Map();
  let lastId = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  const send = (method, params = {}) =>
    new Promise((done, failed) => {
      const id = ++lastId;
      pending.set(id, (message) => (message.error ? failed(new Error(message.error.message)) : done(message.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'script error');
    return result.result.value;
  };
  const until = async (expression, label) => {
    for (let attempt = 0; attempt < 60; attempt++) {
      // A navigation in progress destroys the script context; that is "not yet", not a failure.
      if (await evaluate(expression).catch(() => false)) {
        console.log(`ok  ${label}`);
        return;
      }
      await sleep(500);
    }
    const state = await evaluate('location.href + " | " + document.body.innerText.slice(0, 500)').catch(String);
    throw new Error(`FAILED: ${label}\n${state}`);
  };
  return { send, evaluate, until };
}

// ---- The rehearsal ----------------------------------------------------------------------------------

try {
  // The certificate is trusted machine-wide because the Website must verify the API's for real.
  powershell(
    `$c = New-SelfSignedCertificate -DnsName 'localhost','${APP_HOST}' -CertStoreLocation Cert:\\LocalMachine\\My;
     Export-PfxCertificate -Cert $c -FilePath $env:CERT_PATH -Password (ConvertTo-SecureString $env:CERT_PASSWORD -AsPlainText -Force) | Out-Null;
     $s = New-Object System.Security.Cryptography.X509Certificates.X509Store 'Root','LocalMachine';
     $s.Open('ReadWrite'); $s.Add((New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 (,$c.RawData))); $s.Close()`,
    { CERT_PATH: certificatePath, CERT_PASSWORD: secrets.certificatePassword },
  );

  // 1. An empty database, and the migration bundle.
  sql('master', `CREATE DATABASE [${main}]`);
  const migrated = bundle(main);
  check(migrated.code === 0, 'the migration bundle succeeds on an empty database', migrated.output);
  check(history(main).join() === expectedMigrations.join(), `exactly the ${expectedMigrations.length} migrations in the source are applied`, history(main).join('\n'));
  check(bundle(main).code === 0, 'the migration bundle is safe to run again');
  check(count(main, 'AspNetRoles') === 0 && count(main, 'AspNetUsers') === 0, 'migrating creates no role and no user');

  // 2. Configuration Production refuses.
  apiRefuses('Database:Mode=Migrate', main, "'Migrate', which is refused in the Production environment", { Database__Mode: 'Migrate' });
  apiRefuses('email delivery not configured', main, "'Email:Enabled' must be true", { Email__Enabled: 'false' });

  // 3. A database one migration behind: the API and the role operation both refuse it, untouched.
  sql('master', `CREATE DATABASE [${behind}]`);
  const partial = bundle(behind, expectedMigrations.at(-2));
  check(partial.code === 0 && history(behind).length === expectedMigrations.length - 1, 'a database one migration behind is prepared', partial.output);
  apiRefuses('database behind this version', behind, 'missing 1 migration(s)');
  const refusedRoles = tool(behind, ['initialize-roles']);
  check(refusedRoles.code === 2 && count(behind, 'AspNetRoles') === 0, 'initialize-roles refuses that database and writes nothing', refusedRoles.output);

  // 4. Roles: required, created only by the explicit operation, repeatable, and never a user.
  apiRefuses('roles missing', main, 'Required Identity role(s) missing from the database: Admin, Inspector');
  check(count(main, 'AspNetRoles') === 0, 'starting the API created no role');
  const early = tool(main, ['provision-admin', '--email', ADMIN_EMAIL, '--name', 'Rehearsal'], `${secrets.adminPassword}\n`);
  check(early.code === 2 && count(main, 'AspNetUsers') === 0, 'provision-admin refuses a database without roles', early.output);
  for (const attempt of ['first', 'second']) {
    const result = tool(main, ['initialize-roles']);
    check(result.code === 0 && roles(main) === 'Admin,Inspector', `initialize-roles, ${attempt} run: exactly Admin and Inspector`, result.output);
  }
  check(count(main, 'AspNetUsers') === 0, 'initialize-roles created no user');

  // Development bootstrap is checked after the database, so this needs a ready one.
  apiRefuses('Development bootstrap enabled', main, "'DevelopmentBootstrap:Enabled' is true", { DevelopmentBootstrap__Enabled: 'true' });
  check(count(main, 'AspNetUsers') === 0, 'the refused Development bootstrap created no user');

  // 5. The first Admin.
  const admin = tool(main, ['provision-admin', '--email', ADMIN_EMAIL, '--name', 'Rehearsal'], `${secrets.adminPassword}\n`);
  check(admin.code === 0 && count(main, 'AspNetUsers') === 1, 'the provisioning tool creates the first Admin', admin.output);
  const second = tool(main, ['provision-admin', '--email', 'second@renotrack.test', '--name', 'Second'], `${secrets.adminPassword}\n`);
  check(second.code === 3 && count(main, 'AspNetUsers') === 1, 'a second Admin is refused unless asked for', second.output);

  // 6. A database newer than this version, as after a package rollback without a restore.
  sql(main, "INSERT INTO __EFMigrationsHistory (MigrationId, ProductVersion) VALUES ('29990101000000_FromANewerVersion', '10.0.0')");
  apiRefuses('database newer than this version', main, 'its schema is newer than this build');
  sql(main, "DELETE FROM __EFMigrationsHistory WHERE MigrationId = '29990101000000_FromANewerVersion'");

  // 7. Production start.
  const api = start('api', 'RenoTrack.Api.dll', apiEnvironment(main));
  await untilAnswering(api, API_PORT, 'the API');
  const website = start('website', 'RenoTrack.Website.dll', { ...hosting(WEBSITE_PORT), PublicApi__BaseUrl: `https://localhost:${API_PORT}` });
  await untilAnswering(website, WEBSITE_PORT, 'the Website');

  const index = readFileSync(join(root, 'api', 'wwwroot', 'index.html'), 'utf8');
  for (const path of ['/', '/leads/5', '/angebote/7', '/benutzer', '/konto/passwort']) {
    const page = await http(API_PORT, 'GET', path);
    check(page.status === 200 && page.text === index && page.headers['cache-control'] === 'no-cache', `GET ${path} answers with the Dashboard`, `${page.status} ${page.headers['cache-control']}`);
  }
  const deepLink = await http(API_PORT, 'GET', '/leads/5');
  check(deepLink.headers['strict-transport-security'] === 'max-age=2592000', 'HSTS is sent: 30 days, no subdomains, no preload', deepLink.headers['strict-transport-security']);
  check(deepLink.headers['x-frame-options'] === 'DENY' && deepLink.headers['x-content-type-options'] === 'nosniff', 'the Dashboard cannot be framed or sniffed');

  const script = /src="(main-[^"]+\.js)"/.exec(index)[1];
  const asset = await http(API_PORT, 'GET', `/${script}`);
  check(asset.status === 200 && asset.headers['content-type'].startsWith('text/javascript') && asset.text.length > 1000, 'a real script file is served as itself');
  check((await http(API_PORT, 'GET', '/main-REMOVED.js')).status === 404, 'a missing script file is 404, not the Dashboard');

  for (const [method, path] of [['GET', '/api/v1/unknown'], ['GET', '/api'], ['GET', '/API/v1/unknown'], ['POST', '/api/v1/unknown']]) {
    const answer = await http(API_PORT, method, path);
    check(answer.status === 404 && !answer.text.includes('<html'), `${method} ${path} stays an API 404`, `${answer.status}`);
  }
  const wrongMethod = await http(API_PORT, 'GET', '/api/v1/auth/login');
  check(wrongMethod.status === 405 && wrongMethod.headers.allow === 'POST', 'a wrong method on an API route stays 405', `${wrongMethod.status}`);
  check((await http(API_PORT, 'GET', '/api/v1/leads')).status === 401, 'a protected API route still requires sign-in');

  // 8. The customer surface: the 404 is the API's answer, as the 503 once the API is gone shows.
  const tokenPath = `/angebot/${randomBytes(32).toString('hex')}`;
  check((await http(WEBSITE_PORT, 'GET', tokenPath)).status === 404, 'the Website asks the API about a customer link (unknown: 404)');

  // 9. A person signs in, opens a deep link and reloads it, in a browser that verifies the certificate.
  const browser = await openBrowser();
  await browser.send('Page.navigate', { url: `https://${APP_HOST}:${API_PORT}/benutzer` });
  await browser.until("location.pathname === '/anmelden' && !!document.querySelector('input[type=email]')", 'browser: a signed-out visitor gets the sign-in screen');
  await browser.evaluate(`(() => {
    const fill = (selector, value) => {
      const input = document.querySelector(selector);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    fill('input[type=email]', ${JSON.stringify(ADMIN_EMAIL)});
    fill('input[type=password]', ${JSON.stringify(secrets.adminPassword)});
    document.querySelector('button[type=submit]').click();
  })()`);
  await browser.until("location.pathname !== '/anmelden'", 'browser: the first Admin signs in');
  await browser.send('Page.navigate', { url: `https://${APP_HOST}:${API_PORT}/benutzer` });
  const staffList = `location.pathname === '/benutzer' && !window.beforeReload && document.body.innerText.includes(${JSON.stringify(ADMIN_EMAIL)})`;
  await browser.until(staffList, 'browser: the deep link /benutzer opens');
  await browser.evaluate('window.beforeReload = true');
  await browser.send('Page.reload');
  await browser.until(staffList, 'browser: reloading /benutzer keeps the page and the session');

  await stop(api);
  check((await http(WEBSITE_PORT, 'GET', tokenPath)).status === 503, 'without the API the same customer link is 503');

  // 10. The scheduled backup and the restore test, as the runbook runs them (D147).
  const folder = (name) => {
    const path = join(work, name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  const [files, staging, backups] = [folder('storage'), folder('staging'), folder('backups')];
  writeFileSync(join(files, 'rehearsal.txt'), 'a file');
  const operate = (name, args) =>
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'operations', name), ...args], {
      env: { RENOTRACK_BACKUP_CONNECTION: connectionString('master') },
    });
  const backup = operate('Backup-RenoTrack.ps1', ['-Database', main, '-FilesPath', files, '-StagingPath', staging, '-TargetPath', backups]);
  check(backup.code === 0 && readdirSync(backups).length === 2, 'the backup script saves the database and the files', backup.output);
  const restore = operate('Test-RenoTrackRestore.ps1', ['-Database', main, '-BackupPath', backups, '-StagingPath', staging, '-RehearsalDatabase', `${main}Restored`]);
  check(restore.code === 0 && restore.output.includes('The backup can be restored'), 'the restore test restores that backup under another name', restore.output);
  check(sql('master', `SELECT COUNT(*) FROM sys.databases WHERE name = '${main}Restored'`)[0] === '0' && count(main, 'AspNetUsers') === 1, 'the copy is removed and the original is untouched');

  const registered = operate('Register-RenoTrackBackup.ps1', ['-Account', 'SYSTEM', '-TaskName', main, '-FilesPath', files, '-StagingPath', staging, '-TargetPath', `${backups}\\`]);
  const task = powershell(`$t = Get-ScheduledTask -TaskName '${main}'; $t.Actions[0].Execute; $t.Actions[0].Arguments; $t.Triggers.Count; Unregister-ScheduledTask -TaskName '${main}' -Confirm:$false`);
  check(registered.code === 0 && task[0] === 'powershell.exe' && task[1].includes(`-TargetPath "${backups}\\\\" -Keep 14`) && task[2] === '1', 'the daily task is registered', `${registered.output}\n${task.join('\n')}`);

  // 11. The email check: what is configured is shown, and nobody outside the company can be written to.
  const emailCheck = (...args) =>
    run('dotnet', [join(root, 'email-check', 'RenoTrack.EmailCheck.dll'), ...args], { cwd: work, env: apiEnvironment(main) });
  const settings = emailCheck();
  check(settings.code === 0 && settings.output.includes('Nothing was sent'), 'the email check shows the settings and sends nothing', settings.output);
  const customer = emailCheck('--to', 'kunde@example.com');
  check(customer.code === 1 && customer.output.includes('never to a customer'), 'the email check refuses an address that is not the company\'s', customer.output);

  check(!Object.values(secrets).some((secret) => transcript.includes(secret)), 'no secret appears in any process output');
  console.log('\nProduction rehearsal passed.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  for (const app of running) await stop(app);
  process.exit();
}
