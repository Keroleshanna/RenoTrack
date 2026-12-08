// QA only. Runs the AccountProvisioning suite N times; `before` = without the shared collection.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const [arm, runs] = [process.argv[2], Number(process.argv[3])];
const project = 'tests/RenoTrack.AccountProvisioning.Tests';
if (arm === 'before') {
  const file = `${project}/InitializeRolesTests.cs`;
  const source = fs.readFileSync(file, 'utf8');
  const line = /\[Collection\("Provisioning Database"\)\]\r?\n/g;
  if ((source.match(line) ?? []).length !== 1) throw new Error('Collection attribute not found exactly once.');
  fs.writeFileSync(file, source.replace(line, ''));
}
if (spawnSync('dotnet', ['build', project, '--configuration', 'Release', '-v', 'q'], { stdio: 'inherit' }).status !== 0) process.exit(2);
let failed = 0;
for (let run = 1; run <= runs; run++) {
  const result = spawnSync('dotnet', ['test', project, '--no-build', '--configuration', 'Release'], { encoding: 'utf8' });
  const total = /Passed:\s+(\d+).*Total:\s+(\d+).*Duration: (.*?) - /.exec(result.stdout);
  if (!total || total[2] !== '36') { console.log(result.stdout, result.stderr); console.log(`QA-ERROR ${arm} run ${run}: not 36 tests`); process.exit(2); }
  console.log(`QA-RUN ${arm} ${run}: ${total[1]}/${total[2]} in ${total[3]}, exit ${result.status}`);
  if (result.status !== 0) { failed++; console.log(result.stdout); }
}
console.log(`QA-SUMMARY ${arm}: ${runs} runs, ${failed} failed`);
process.exit(arm === 'after' && failed ? 1 : 0);
