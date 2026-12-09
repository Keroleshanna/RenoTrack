// QA-ONLY (Slice 5, D121). Mutations verified against real SQL Server LocalDB.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const RACES = 'tests/RenoTrack.Infrastructure.Tests|LeadConcurrencyTests';
const API = 'tests/RenoTrack.Api.Tests|RescheduleInspectionEndpointTests';
const HANDLER = 'tests/RenoTrack.Application.Tests|RescheduleInspectionCommandHandlerTests';
const GUARDS = 'tests/RenoTrack.Application.Tests|DisqualifiedLeadInspectionTests';
const DOMAIN = 'tests/RenoTrack.Domain.Tests|FullyQualifiedName~LeadTests|FullyQualifiedName~InspectionTests';
const dir = 'src/RenoTrack.Application/Inspections/Commands/RescheduleInspection/RescheduleInspectionCommand';
const handler = dir + 'Handler.cs';
const controller = 'src/RenoTrack.Api/Controllers/InspectionsController.cs';
const model = 'src/RenoTrack.Infrastructure/Persistence/Configurations/InspectionConfiguration.cs';
const stale = [['previous != command.ExpectedScheduledAt', 'command.InspectionId < 0']];
const leadGuard = [['        lead.EnsureAppointmentCanBeMoved(); // D121\n', '']];
const commit = [['        leadRepository.RefuseCommitIfStatusChanged(lead); // both, until the commit\n', '']];
const route = '[HttpPut("{id:int}/appointment")]\n    [Authorize(Roles = Roles.Admin)]\n    [GenericConflictResponse]\n    [IdFreeNotFoundResponse]\n';
const routeWithout = (attribute) => [[route, route.replace(`    [${attribute}]\n`, '')]];

const mutations = [
  // A race, so one kill proves little: three separate runs must each catch it.
  ...[1, 2, 3].map((n) => [`T no concurrency token on ScheduledAt (run ${n}/3)`, model, RACES, [['.IsConcurrencyToken()', '']]]),
  ['F1 expectedScheduledAt not checked, handler', handler, HANDLER, stale],
  ['F2 expectedScheduledAt not checked, LocalDB', handler, RACES, stale],
  ['F3 expectedScheduledAt not checked, HTTP', handler, API, stale],
  ['L1 no Lead guard, handler', handler, HANDLER, leadGuard],
  ['L2 no Lead guard, HTTP', handler, API, leadGuard],
  ...[1, 2, 3].map((n) => [`L3 no Lead commit protection, LocalDB (run ${n}/3)`, handler, RACES, commit]),
  ['L4 no Lead commit protection, HTTP', handler, API, commit],
  ['L5 no BR-16 guard', handler, GUARDS, [['        lead.EnsureInspectionWorkAllowed(); // BR-16\n', '']]],
  ['D1 a completed visit can be moved', 'src/RenoTrack.Domain/Entities/Inspection.cs', DOMAIN, [['        EnsureNotCompleted(nameof(Reschedule));\n', '']]],
  ['D2 the Lead guard accepts another status', 'src/RenoTrack.Domain/Entities/Lead.cs', DOMAIN, [['EnsureStatus(LeadStatus.InspectionScheduled, nameof(EnsureAppointmentCanBeMoved))', 'EnsureStatus(LeadStatus.InspectionDone, nameof(EnsureAppointmentCanBeMoved))']]],
  ['A1 Inspectors may move', controller, API, routeWithout('Authorize(Roles = Roles.Admin)')],
  ['A2 the 409 is not sanitised', controller, API, routeWithout('GenericConflictResponse')],
  ['A3 the 404 names the id', controller, API, routeWithout('IdFreeNotFoundResponse')],
  ['V1 an unchanged time is accepted', dir + 'Validator.cs', HANDLER, [['.When(c => c.ScheduledAt != default)', '.When(c => c.InspectionId < 0)']]],
  ['Z1 the time is converted to UTC', handler, API, [['inspection.Reschedule(command.ScheduledAt)', 'inspection.Reschedule(command.ScheduledAt.ToUniversalTime())']]],
  ['U1 the audit entry loses the old time', handler, HANDLER, [['From={previous:s}; ', '']]],
];

const run = (...args) => {
  const result = spawnSync('dotnet', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
};
const build = (project) => run('build', project, '-c', 'Release', '-v', 'q', '--nologo');
const test = (project, filter) => run('test', project, '-c', 'Release', '--no-build', '--nologo', '--filter', filter);

const dirtyBefore = spawnSync('git', ['status', '--porcelain', 'src', 'tests'], { encoding: 'utf8' }).stdout;

for (const target of [RACES, API, HANDLER, GUARDS, DOMAIN]) {
  const [project, ...rest] = target.split('|'); const filter = rest.join('|');
  const built = build(project);
  if (!built.ok) throw new Error(`Baseline build failed\n${built.output}`);
  // A race test that passed once proves little, so the baseline runs five times there.
  const rounds = target === RACES ? 5 : 1;
  for (let i = 0; i < rounds; i++) {
    const result = test(project, filter);
    if (!result.ok || !/Passed!/.test(result.output)) throw new Error(`Baseline red: ${filter}\n${result.output.slice(-6000)}`);
    console.log(`baseline ${i + 1}/${rounds} green: ${filter} ${/Passed:\s+\d+/.exec(result.output)?.[0]}`);
  }
}

const rows = [];
for (const [name, file, target, edits] of mutations) {
  const [project, ...rest] = target.split('|'); const filter = rest.join('|');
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
  const row = `| ${name} | ${outcome} | ${outcome === 'killed' ? 'OK' : 'UNEXPECTED'} | ${failed.join(', ')} |`;
  rows.push(row);
  console.log(row);
}
const dirty = spawnSync('git', ['status', '--porcelain', 'src', 'tests'], { encoding: 'utf8' }).stdout;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| Mutation | Actual | Result | Failing tests |', '|---|---|---|---|', ...rows, ''].join('\n'));
console.log(dirty === dirtyBefore ? 'all files restored' : `NOT RESTORED:\n${dirty}`);
if (dirty !== dirtyBefore || rows.some((row) => row.includes('UNEXPECTED'))) process.exit(1);
