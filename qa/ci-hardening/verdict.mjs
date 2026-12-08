// QA only. Reads the real conclusions of this run's jobs.
const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100`, { headers: { authorization: `Bearer ${process.env.GH_TOKEN}` } });
const { jobs } = await r.json();
const expected = { 'gate-clean': ['success'], 'new-infrastructure': ['failure', 'Test (Infrastructure)'], 'new-api': ['failure', 'Test (Api)'], 'new-accountprovisioning': ['failure', 'Test (AccountProvisioning)'], 'old-infrastructure': ['success'], 'old-api': ['success'] };
let bad = 0;
for (const [name, [conclusion, step]] of Object.entries(expected)) {
  const job = jobs.find(j => j.name === name);
  const failing = job?.steps.filter(s => s.conclusion === 'failure').map(s => s.name) ?? [];
  const ok = job?.conclusion === conclusion && (step ? failing.length === 1 && failing[0] === step : failing.length === 0);
  if (!ok) bad++;
  console.log(`QA-VERDICT ${ok ? 'ok ' : 'BAD'} ${name}: ${job?.conclusion}, failing steps: ${failing.join(', ') || 'none'}`);
}
process.exit(bad ? 1 : 0);
