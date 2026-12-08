// QA only. Builds the temporary workflow from the real job text in ci.yml (working tree = new, main = old).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const lf = s => s.replaceAll('\r\n', '\n');
const now = lf(fs.readFileSync('.github/workflows/ci.yml', 'utf8'));
const old = lf(execFileSync('git', ['show', '80b7ea40c9f496fdb24547ded39ebbaee1022b9b:.github/workflows/ci.yml'], { encoding: 'utf8' }));
const job = (yml, name) => { const m = new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm').exec(yml); return m[1].trimEnd() + '\n'; };
const gate = (yml, name, suite) => {
  let body = job(yml, 'database-backed-tests').replace('    needs: build-and-test\n', '');
  if (suite) body = body.replace('      - name: Restore\n', `      - name: QA - inject one failing test into ${suite}
        shell: bash
        run: printf 'namespace Qa;\\npublic class InjectedFailure { [Xunit.Fact] public void Fails() => Xunit.Assert.Fail("QA injected failure"); }\\n' > tests/RenoTrack.${suite}.Tests/QaInjectedFailure.cs

      - name: Restore\n`);
  return `  ${name}:\n${body}\n`;
};
const setup = `      - uses: actions/checkout@v4
      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: "10.0.x"
      - run: sqllocaldb start MSSQLLocalDB
`;
fs.writeFileSync('.github/workflows/qa-ci-hardening.yml', `# TEMPORARY - lives only on the throwaway branch qa/ci-hardening and is never merged.
# The new-* jobs are red BY DESIGN: each has one injected failing test. Read the verdict job.
name: QA CI hardening (temporary)

on:
  push:
    branches: [qa/ci-hardening]

permissions:
  contents: read
  actions: read

jobs:
  linux-suites:
${job(now, 'build-and-test')}
${gate(now, 'gate-clean')}${['Infrastructure', 'Api', 'AccountProvisioning'].map(s => gate(now, `new-${s.toLowerCase()}`, s)).join('')}${['Infrastructure', 'Api'].map(s => gate(old, `old-${s.toLowerCase()}`, s)).join('')}  verdict:
    needs: [gate-clean, new-infrastructure, new-api, new-accountprovisioning, old-infrastructure, old-api]
    if: always()
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: node qa/ci-hardening/verdict.mjs
        env:
          GH_TOKEN: \${{ github.token }}

  probe:
    runs-on: windows-latest
    timeout-minutes: 20
    steps:
${setup}      - shell: bash
        run: |
          cp qa/ci-hardening/PoolClearProbe.cs.txt tests/RenoTrack.AccountProvisioning.Tests/PoolClearProbe.cs
          dotnet test tests/RenoTrack.AccountProvisioning.Tests --configuration Release --filter PoolClearProbe --logger "console;verbosity=detailed"

  stress:
    strategy:
      fail-fast: false
      matrix:
        arm: [before, after]
        shard: [1, 2, 3, 4]
    runs-on: windows-latest
    timeout-minutes: 60
    steps:
${setup}      - run: node qa/ci-hardening/stress.mjs \${{ matrix.arm }} 40
`);
