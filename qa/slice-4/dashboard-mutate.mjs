// QA-ONLY (Slice 4, D120). Dashboard mutations; every one must make a unit test fail.
import fs from 'node:fs';
let bad = 0; import { spawnSync } from 'node:child_process';
const A = 'src/RenoTrack.Dashboard/src/app/features/';
const page = A + 'leads/lead-detail-page.ts', insp = A + 'besichtigungen/inspection-capabilities.ts';
const M = [
 ['baseline', page, 'x', 'x'],
 ['D1 Inspectors are offered it', A + 'leads/lead-capabilities.ts', "role === 'admin' && ", "role !== null && "],
 ['D2 offered once an Angebot exists', A + 'leads/lead-capabilities.ts', "'InspectionDone'];", "'InspectionDone', 'AngebotInProgress'];"],
 ['D3 a reason is preselected', page, "this.disqualifyForm.reset({ reason: null });", "this.disqualifyForm.reset({ reason: 'SpamOrInvalid' });"],
 ['D4 always expects New', page, "getRawValue().reason!, lead.status)", "getRawValue().reason!, 'New')"],
 ['D5 a 409 does not reload', page, "this.notifier.error(this.t().leadDetail.conflictReloaded);\n            this.load();", "this.notifier.error(this.t().leadDetail.conflictReloaded);"],
 ['D6 visit of a disqualified Lead editable', insp, "completedAt === null && pursued", "completedAt === null"],
 ['D7 its completed visit can be reopened', insp, "completedAt !== null && pursued", "completedAt !== null"],
 ['D8 success rate counts disqualified', A + 'cockpit/cockpit-model.ts', "counts.Won + counts.Lost;", "counts.Won + counts.Lost + counts.Disqualified;"],
 ['D9 no visit warning', A + 'leads/lead-detail-page.html', "@if (lead.status === 'InspectionScheduled')", "@if (lead.status === 'Won')"],
];
for (const [n, f, a, b] of M) {
  const o = fs.readFileSync(f); const t = o.toString().replaceAll('\r\n', '\n');
  if (n !== 'baseline' && t.split(a).length !== 2) throw new Error(`anchor: ${n}`);
  try {
    if (n !== 'baseline') fs.writeFileSync(f, t.replace(a, () => b));
    const r = spawnSync('npx', ['ng', 'test', '--watch=false', '--browsers=ChromeHeadless'], { cwd: 'src/RenoTrack.Dashboard', shell: true, encoding: 'utf8', maxBuffer: 1e9 });
    const tot = /TOTAL: .*|Executed \d+ of \d+[^\n]*FAILED[^\n]*$/m.exec(r.stdout)?.[0];
    const failed = [...new Set([...r.stdout.matchAll(/\) (.+?) (?:\x1b\[31m)?FAILED/g)].map(x => x[1]))].filter(x => !x.includes('Executed'));
    const compile = /TS\d+:|NG\d+:/.test(r.stdout + r.stderr);
    if (n === 'baseline' ? r.status !== 0 : r.status === 0 || compile || failed.length === 0) bad++;
    console.log(n, '| exit', r.status, '|', tot, '|', failed.join('; ').slice(0, 260), /TS\d+:|NG\d+:/.test(r.stdout + r.stderr) ? 'COMPILE ERROR' : '');
  } finally { fs.writeFileSync(f, o); }
}
console.log(bad ? `UNEXPECTED: ${bad}` : 'Dashboard baseline green, all mutations killed');
process.exit(bad ? 1 : 0);
