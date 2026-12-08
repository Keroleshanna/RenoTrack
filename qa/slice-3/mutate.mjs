// QA-ONLY (Slice 3). Mutations verified against real SQL Server LocalDB.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const ROLES = 'tests/RenoTrack.AccountProvisioning.Tests|InitializeRolesTests';
const HOST = 'tests/RenoTrack.Api.Tests|ProductionHostTests';
const FACTORY = 'tests/RenoTrack.Infrastructure.Tests|RenoTrackDbContextFactoryTests';
const service = 'src/RenoTrack.Infrastructure/Identity/RoleProvisioningService.cs';
const hosting = 'src/RenoTrack.Api/Hosting/DashboardHosting.cs';
const program = 'src/RenoTrack.Api/Program.cs';
const lock = '        await dbContext.Database.ExecuteSqlRawAsync(AcquireLockSql, cancellationToken);\n';
const hsts = 'if (!app.Environment.IsDevelopment())\n{\n    app.UseHsts();\n}\n';

const mutations = [
  ['R1 history not checked before roles are written', service, ROLES, [['        await MigrationHistory.EnsureCompatibleAsync(dbContext, cancellationToken);\n', '']]],
  ['R2 no transaction around the two roles', service, ROLES, [['TransactionScopeOption.RequiresNew', 'TransactionScopeOption.Suppress'], [lock, '']]],
  // A race, so one kill proves little: three separate runs must each catch it.
  ...[1, 2, 3].map((n) => [`R3 no application lock (run ${n}/3)`, service, ROLES, [[lock, '']]]),
  ['R4 transaction never completed', service, ROLES, [['        transaction.Complete();\n', '']]],
  ['R5 a third role is created', 'src/RenoTrack.Infrastructure/Identity/IdentityRoleSeeder.cs', ROLES, [['[AdminRole, InspectorRole]', '[AdminRole, InspectorRole, "Manager"]']]],
  ['R6 a failed role run exits 0', 'tools/RenoTrack.AccountProvisioning/AccountProvisioningRunner.cs', ROLES, [['{exception.GetBaseException().Message}");\n            return ProvisioningExitCodes.DatabaseNotReady;', '{exception.GetBaseException().Message}");\n            return ProvisioningExitCodes.Success;']]],
  ['R7 a newer database is accepted', 'src/RenoTrack.Infrastructure/Persistence/MigrationHistory.cs', ROLES, [['applied.Except(known)', 'applied.Except(applied)']]],
  ['S1 startup seeds roles', 'src/RenoTrack.Infrastructure/Persistence/DatabaseInitializer.cs', HOST, [['        await VerifyAsync(cancellationToken);', '        await SeedRolesAsync();\n        await VerifyAsync(cancellationToken);']]],
  ['S2 the API registers the role service', 'src/RenoTrack.Infrastructure/DependencyInjection.cs', HOST, [['services.AddScoped<IdentityRoleSeeder>();', 'services.AddScoped<IdentityRoleSeeder>();\n        services.AddScoped<RoleProvisioningService>();']]],
  ['H1 /api not excluded', hosting, HOST, [['\n        && !context.Request.Path.StartsWithSegments("/api")', '']]],
  ['H2 file names not excluded', hosting, HOST, [['\n        && !Path.HasExtension(context.Request.Path.Value)', '']]],
  ['H3 index.html cacheable', hosting, HOST, [['response.Context.Response.Headers.CacheControl = "no-cache"', '_ = response']]],
  ['H4 headers set before the exception handler clears them', hosting, HOST, [['context.Response.OnStarting(() =>\n            {', '{'], ['                return Task.CompletedTask;\n            });', '            }']]],
  ['H5 HSTS before forwarded headers', program, HOST, [[hsts, ''], ['if (trustedForwarders.IsConfigured)', `${hsts}if (trustedForwarders.IsConfigured)`]]],
  ['H6 HSTS in Development', program, HOST, [[hsts, 'app.UseHsts();\n']]],
  ['B1 the bundle ignores the environment variable', 'src/RenoTrack.Infrastructure/Persistence/RenoTrackDbContextFactory.cs', FACTORY, [['string.IsNullOrWhiteSpace(configured) ? LocalDevelopmentConnectionString : configured', 'configured is null ? LocalDevelopmentConnectionString : LocalDevelopmentConnectionString']]],
  ['H7 GET/HEAD condition removed (EQUIVALENT: must survive)', hosting, HOST, [['(HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method))', 'true']], 'survives'],
];

const run = (...args) => {
  const result = spawnSync('dotnet', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
};
const build = (project) => run('build', project, '-c', 'Release', '-v', 'q', '--nologo');
const test = (project, filter) => run('test', project, '-c', 'Release', '--no-build', '--nologo', '--filter', filter);

for (const target of [ROLES, HOST, FACTORY]) {
  const [project, filter] = target.split('|');
  const built = build(project);
  if (!built.ok) throw new Error(`Baseline build failed\n${built.output}`);
  // A race test that passed once proves little, so the baseline runs three times.
  for (let i = 0; i < 3; i++) {
    const result = test(project, filter);
    if (!result.ok || !/Passed!/.test(result.output)) throw new Error(`Baseline red: ${filter}\n${result.output}`);
    console.log(`baseline ${i + 1}/3 green: ${filter} ${/Passed:\s+\d+/.exec(result.output)?.[0]}`);
  }
}

const rows = [];
for (const [name, file, target, edits, expected = 'killed'] of mutations) {
  const [project, filter] = target.split('|');
  const original = readFileSync(file);
  let outcome;
  let failed = [];
  try {
    let text = original.toString('utf8').replaceAll('\r\n', '\n');
    for (const [from, to] of edits) {
      if (text.split(from).length !== 2) throw new Error(`${name}: anchor found ${text.split(from).length - 1} times`);
      text = text.replace(from, () => to);
    }
    writeFileSync(file, text);
    const built = build(project);
    if (!built.ok) {
      outcome = 'BUILD FAILED';
      console.log(built.output.slice(-3000));
    } else {
      const result = test(project, filter);
      failed = [...new Set([...result.output.matchAll(/^\s+Failed \S*\.(\w+)/gm)].map((match) => match[1]))];
      outcome = result.ok ? 'survives' : failed.length > 0 ? 'killed' : 'NO TEST RESULT';
      if (outcome === 'NO TEST RESULT') console.log(result.output.slice(-3000));
    }
  } finally {
    writeFileSync(file, original);
  }
  const row = `| ${name} | ${expected} | ${outcome} | ${outcome === expected ? 'OK' : 'UNEXPECTED'} | ${failed.join(', ')} |`;
  rows.push(row);
  console.log(row);
}
const dirty = spawnSync('git', ['status', '--porcelain', 'src', 'tools', 'tests'], { encoding: 'utf8' }).stdout;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| Mutation | Expected | Actual | Result | Failing tests |', '|---|---|---|---|---|', ...rows, ''].join('\n'));
console.log(dirty ? `NOT RESTORED:\n${dirty}` : 'all files restored');
if (dirty || rows.some((row) => row.includes('UNEXPECTED'))) process.exit(1);
