// QA-ONLY (Slice 4, D120). Mutations verified against real SQL Server LocalDB.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const RACES = 'tests/RenoTrack.Infrastructure.Tests|LeadConcurrencyTests';
const SCHEDULE = 'tests/RenoTrack.Infrastructure.Tests|InspectionQueriesTests';
const STAFF = 'tests/RenoTrack.Infrastructure.Tests|StaffAccountServiceTests';
const API = 'tests/RenoTrack.Api.Tests|DisqualifyLeadEndpointTests';
const HANDLER = 'tests/RenoTrack.Application.Tests|DisqualifyLeadCommandHandlerTests';
const GUARDS = 'tests/RenoTrack.Application.Tests|DisqualifiedLeadInspectionTests';
const DOMAIN = 'tests/RenoTrack.Domain.Tests|LeadTests';
const controller = 'src/RenoTrack.Api/Controllers/LeadsController.cs';
const request = 'src/RenoTrack.Api/Leads/Dtos/LeadRequests.cs';
const lead = 'src/RenoTrack.Domain/Entities/Lead.cs';
const handler = 'src/RenoTrack.Application/Leads/Commands/DisqualifyLead/DisqualifyLeadCommandHandler.cs';
const leadModel = 'src/RenoTrack.Infrastructure/Persistence/Configurations/LeadConfiguration.cs';
const leadQueries = 'src/RenoTrack.Infrastructure/Persistence/Queries/LeadQueries.cs';
const schedule = 'src/RenoTrack.Infrastructure/Persistence/Queries/InspectionQueries.cs';
const staff = 'src/RenoTrack.Infrastructure/Identity/StaffAccountService.cs';
const inspection = (name) => `src/RenoTrack.Application/Inspections/Commands/${name}/${name}CommandHandler.cs`;
const leadRepository = 'src/RenoTrack.Infrastructure/Persistence/Repositories/LeadRepository.cs';
const statusCheck = 'dbContext.Entry(lead).Property(l => l.Status).IsModified = true;';
const tie = '        leadRepository.RefuseCommitIfStatusChanged(lead); // BR-16, until the commit';
const guard = '        lead.EnsureInspectionWorkAllowed(); // BR-16';
const route = '[HttpPost("{id:int}/disqualify")]\n    [Authorize(Roles = Roles.Admin)]\n    [GenericConflictResponse]\n    [IdFreeNotFoundResponse]\n';
const routeWithout = (attribute) => [[route, route.replace(`    [${attribute}]\n`, '')]];

const mutations = [
  // The model as it was before D120, so this also reproduces the old two-Angebote race.
  // A race, so one kill proves little: three separate runs must each catch it.
  ...[1, 2, 3].map((n) => [`C1 no concurrency token on Lead.Status (run ${n}/3)`, leadModel, RACES, [['.IsConcurrencyToken()', '']]]),
  ['C4 no concurrency token, two Angebot requests over HTTP', leadModel, 'tests/RenoTrack.Api.Tests|Two_simultaneous_angebot_requests', [['.IsConcurrencyToken()', '']]],
  // "Before": the handlers still ask, but the commit no longer compares the status.
  ...[1, 2, 3].map((n) => [`V1 a visit's commit ignores the Lead's status (run ${n}/3)`, leadRepository, RACES, [[statusCheck, '_ = lead;']]]),
  ['V2 the same, over HTTP', leadRepository, 'tests/RenoTrack.Api.Tests|Work_on_its_visit', [[statusCheck, '_ = lead;']]],
  ...['UpdateInspectionNotes', 'UploadInspectionPhoto', 'CompleteInspection', 'ReopenInspection', 'ReassignInspection'].flatMap((name) => [
    [`V3 ${name} does not tie its commit, on LocalDB`, inspection(name), RACES, [[tie, '        // removed']]],
    [`V4 ${name} does not tie its commit, handler test`, inspection(name), GUARDS, [[tie, '        // removed']]],
  ]),
  ['C2 expectedStatus not checked', handler, HANDLER, [['previousStatus != command.ExpectedStatus', 'command.LeadId < 0']]],
  ['C3 expectedStatus not checked, over HTTP', handler, API, [['previousStatus != command.ExpectedStatus', 'command.LeadId < 0']]],
  ['A1 Inspectors may disqualify', controller, API, routeWithout('Authorize(Roles = Roles.Admin)')],
  ['A2 the 409 is not sanitised', controller, API, routeWithout('GenericConflictResponse')],
  ['A3 the 404 names the id', controller, API, routeWithout('IdFreeNotFoundResponse')],
  ['A4 a missing reason becomes the first one', request, API, [['[property: JsonRequired] LeadDisqualificationReason', 'LeadDisqualificationReason']]],
  ['A5 a missing expectedStatus becomes New', request, API, [['[property: JsonRequired] LeadStatus', 'LeadStatus']]],
  ['S1 a Lead with an Angebot can be disqualified', lead, DOMAIN, [['or LeadStatus.InspectionDone))', 'or LeadStatus.InspectionDone or LeadStatus.AngebotInProgress))']]],
  ['S2 an undefined reason is accepted', lead, DOMAIN, [['!Enum.IsDefined(reason)', 'reason < 0']]],
  ...['UpdateInspectionNotes', 'UploadInspectionPhoto', 'CompleteInspection', 'ReopenInspection', 'ReassignInspection'].map(
    (name) => [`G ${name} ignores BR-16`, inspection(name), GUARDS, [[guard, '        // BR-16']]]),
  ['Q1 the default Lead list includes them', leadQueries, API, [['lead => lead.Status != LeadStatus.Disqualified', 'lead => lead.Id > 0']]],
  ['Q2 the schedule includes their open visits', schedule, SCHEDULE, [['i.CompletedAt != null\n', 'i.Id > 0\n']]],
  ['Q3 the schedule drops their history too', schedule, SCHEDULE, [['i.CompletedAt != null\n', 'i.Id < 0\n']]],
  ['Q4 open work counts them', staff, STAFF, [['\n                && lead.Status != LeadStatus.Disqualified,', ',']]],
  ['Q5 open work counts their visits', staff, STAFF, [['\n                && !dbContext.Leads.Any(lead => lead.Id == inspection.LeadId && lead.Status == LeadStatus.Disqualified),', ',']]],
  ['L1 the audit entry loses the reason', handler, HANDLER, [['; Reason={command.Reason}', '']]],
];

const run = (...args) => {
  const result = spawnSync('dotnet', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
};
const build = (project) => run('build', project, '-c', 'Release', '-v', 'q', '--nologo');
const test = (project, filter) => run('test', project, '-c', 'Release', '--no-build', '--nologo', '--filter', filter);

const dirtyBefore = spawnSync('git', ['status', '--porcelain', 'src', 'tests'], { encoding: 'utf8' }).stdout;

for (const target of [RACES, SCHEDULE, STAFF, API, HANDLER, GUARDS, DOMAIN]) {
  const [project, filter] = target.split('|');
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
      // What the old race actually did, in the test's own words.
      if (/^V[12]/.test(name)) console.log([...result.output.matchAll(/^\s+Failed (\S*\.\w+\(.*)|^\s*('.*' was not refused.*)|^\s*(Expected: .*|Actual: .*)/gm)].map((m) => m[0].trim()).join('\n'));
      if (/^C[14]/.test(name)) console.log(result.output.match(/Two_simultaneous[\s\S]{0,700}/)?.[0] ?? 'no two-Angebote failure text');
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
