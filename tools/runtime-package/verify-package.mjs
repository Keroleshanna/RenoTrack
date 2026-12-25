// Fails the build when the runtime package is incomplete or contains something that must never be in it
// (D119). Usage: node verify-package.mjs <package directory>
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('Usage: node verify-package.mjs <package directory>');

const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
const problems = [];

const topLevel = readdirSync(root).sort().join(' ');
if (topLevel !== 'RUNBOOK.md api configuration email-check migrations operations provisioning website') problems.push(`Unexpected top level: ${topLevel}`);

for (const required of [
  'RUNBOOK.md',
  'api/RenoTrack.Api.dll',
  'api/RenoTrack.Api.staticwebassets.endpoints.json',
  'api/appsettings.json',
  'api/wwwroot/index.html',
  'website/RenoTrack.Website.dll',
  'website/appsettings.json',
  'configuration/CONTENT_PACK.md',
  'configuration/DEPLOYMENT_CONFIGURATION.md',
  'configuration/api.template.json',
  'configuration/website.template.json',
  'provisioning/RenoTrack.AccountProvisioning.dll',
  'email-check/RenoTrack.EmailCheck.dll',
  'operations/Backup-RenoTrack.ps1',
  'operations/Register-RenoTrackBackup.ps1',
  'operations/Test-RenoTrackRestore.ps1',
  'operations/linux/backup.sh',
  'operations/linux/deploy-release.sh',
  'operations/linux/setup-server.sh',
  'operations/linux/test-restore.sh',
  'migrations/efbundle-linux-x64',
  'migrations/efbundle-win-x64.exe',
]) {
  if (!files.includes(required)) problems.push(`Missing: ${required}`);
}

// Development settings, user secrets, databases, keys and certificates, developer artifacts, and a
// company's content pack (D102). Only the two tracked appsettings.json files are configuration.
const forbidden = [
  /(^|\/)appsettings\..+\.json$/i,
  /(^|\/)(secrets|launchSettings|site|legal)\.json$/i,
  /(^|\/)\.env|\.env$/i,
  /\.(mdf|ldf|bak|db|db-shm|db-wal|pfx|p12|pem|key|user|cs|csproj|cshtml|ts|map)$/i,
  /(^|\/)(node_modules|storage|obj|bin|brand|media|\.angular|\.git|\.vs)\//i,
];
for (const file of files) {
  if (forbidden.some((pattern) => pattern.test(file))) problems.push(`Forbidden: ${file}`);
}

// The shipped settings may document a secret's key ("//WebsiteKey") but never hold its
// value, nor a deployment's own paths.
const secretKeys = /^(ConnectionStrings|SigningKey|WebsiteKey|Username|Password|.*Password|RootPath)$/i;
const check = (value, path, file) => {
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('//')) continue;
    if (secretKeys.test(key)) problems.push(`${file} sets ${[...path, key].join(':')}`);
    check(child, [...path, key], file);
  }
};
for (const file of files.filter((name) => name.endsWith('/appsettings.json'))) {
  const text = readFileSync(join(root, file), 'utf8');
  check(JSON.parse(text.slice(text.indexOf('{'))), [], file); // slice: a byte-order mark
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Package verified: ${files.length} files.`);
