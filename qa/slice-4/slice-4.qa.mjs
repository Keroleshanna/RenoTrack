// QA-ONLY (Slice 4, D120). Browser QA of disqualifying a Lead: real API, real Dashboard, real LocalDB.
// Playwright is installed outside the repository by the workflow. Passwords arrive in environment
// variables and are never printed or screenshotted.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = 'http://localhost:4200';
const SHOTS = path.join(process.env.QA_OUT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const ADMIN = [process.env.QA_ADMIN_EMAIL, process.env.QA_ADMIN_PW];
const INSPECTOR = [process.env.QA_INSPECTOR_EMAIL, process.env.QA_INSPECTOR_PW];
const CASES = 9;

// The exact strings of src/app/core/i18n/de.ts.
const T = {
  action: 'Anfrage nicht weiterverfolgen',
  irreversible: 'Das kann nicht rückgängig gemacht werden.',
  visitWarning: 'Für diese Anfrage ist eine Besichtigung geplant.',
  done: 'Die Anfrage wird nicht weiterverfolgt.',
  banner: 'Diese Anfrage wird nicht weiterverfolgt.',
  conflict: 'Die Anfrage wurde inzwischen geändert.',
  choose: 'Bitte auswählen',
  confirm: 'Bestätigen',
  label: 'Nicht weiterverfolgt',
  allLeads: 'Alle außer nicht weiterverfolgte',
  visitHint: 'Die zugehörige Anfrage wird nicht weiterverfolgt.',
  reasons: ['Spam oder ungültig', 'Doppelte Anfrage', 'Kunde nicht erreichbar', 'Kunde hat abgesagt', 'Von uns abgelehnt'],
};
const confirmLabel = /confirm: '([^']+)'/.exec(fs.readFileSync('src/RenoTrack.Dashboard/src/app/core/i18n/de.ts', 'utf8'))?.[1];
if (confirmLabel) T.confirm = confirmLabel;

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const dialog = (page) => page.locator('dialog[open]');
const tokens = {};

async function api(role, method, url, body) {
  const response = await fetch(`${BASE}${url}`, {
    method,
    headers: { Authorization: `Bearer ${tokens[role] ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, text, json: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null };
}
async function ok(...args) {
  const result = await api(...args);
  assert(result.status < 300, `${args[1]} ${args[2]} returned ${result.status}: ${result.text.slice(0, 200)}`);
  return result.json;
}

let sequence = 0;
/** A Lead in the given state, moved there through the real endpoints. The visit is this afternoon. */
async function seed(state) {
  const name = `QA Anfrage ${++sequence}`;
  const lead = await ok('admin', 'POST', '/api/v1/leads/manual', { name, phone: '+49 000 1', email: 'qa@example.test', source: 'Phone', address: null, notes: null });
  if (state === 'New') return { ...lead, name };
  const visit = await ok('admin', 'POST', `/api/v1/leads/${lead.id}/inspections`, { scheduledAt: `${today()}T16:00:00`, inspectorId: tokens.inspectorId });
  if (state === 'InspectionDone') await ok('inspector', 'POST', `/api/v1/inspections/${visit.id}/complete`);
  return { ...lead, name, visitId: visit.id };
}
const today = () => new Date().toISOString().slice(0, 10);

async function login(page, [email, password]) {
  await page.goto(`${BASE}/anmelden`);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await button(page, 'Anmelden').click();
  await page.waitForURL(`${BASE}/cockpit`, { timeout: 30000 });
}
async function open(page, url) {
  await page.goto(`${BASE}${url}`);
  await page.locator('h1').first().waitFor({ timeout: 20000 });
  await page.locator('app-skeleton').first().waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
}
const notice = (page, text) => page.locator('.notice__text', { hasText: text }).last().waitFor({ timeout: 15000 });
async function disqualifyInUi(page, reason) {
  await button(page, T.action).click();
  await dialog(page).locator('select').selectOption({ label: reason });
  await button(dialog(page), T.confirm).click();
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

let shots = 0;
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${String(++shots).padStart(2, '0')}-${name}.png`), fullPage: true });

const results = [];
async function run(number, title, body) {
  try {
    const detail = await body();
    results.push({ number, title, status: 'PASS', detail });
  } catch (error) {
    results.push({ number, title, status: 'FAIL', detail: String(error?.message ?? error).slice(0, 900) });
    for (const [name, page] of Object.entries(pages)) await shot(page, `case-${number}-FAILED-${name}`).catch(() => {});
  }
  const last = results.at(-1);
  console.log(`Case ${number}: ${last.status} — ${title}: ${last.detail}`);
}

const pages = {};
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (const [name, credentials] of [['admin', ADMIN], ['admin2', ADMIN], ['inspector', INSPECTOR]]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'de-DE' });
    pages[name] = await context.newPage();
    await login(pages[name], credentials);
  }
  for (const [role, [email, password]] of [['admin', ADMIN], ['inspector', INSPECTOR]]) {
    const response = await ok(role, 'POST', '/api/v1/auth/login', { email, password });
    tokens[role] = response.accessToken;
    tokens[`${role}Id`] = response.userId;
  }
  const { admin: A, admin2: B, inspector: I } = pages;

  for (const [number, state, reason] of [[1, 'New', T.reasons[0]], [2, 'InspectionScheduled', T.reasons[3]], [3, 'InspectionDone', T.reasons[4]]]) {
    await run(number, `Admin ends a Lead in ${state}`, async () => {
      const lead = await seed(state);
      await open(A, `/leads/${lead.id}`);
      await button(A, T.action).click();
      const text = await dialog(A).innerText();
      assert(text.includes(T.irreversible), 'The dialog does not say it is final.');
      assert(text.includes(T.visitWarning) === (state === 'InspectionScheduled'), 'The visit warning is wrong for this state.');
      const options = (await dialog(A).locator('option').allInnerTexts()).map((o) => o.trim());
      assert(JSON.stringify(options) === JSON.stringify([T.choose, ...T.reasons]), `Options: ${options}`);
      assert((await dialog(A).locator('select option:checked').innerText()).trim() === T.choose, 'A reason is preselected.');
      await shot(A, `case-${number}-dialog`);

      let posts = 0;
      const count = (request) => { if (request.url().endsWith('/disqualify')) posts++; };
      A.on('request', count);
      await button(dialog(A), T.confirm).click();
      await sleep(400);
      assert(posts === 0 && (await dialog(A).count()) === 1, 'Confirming without a reason did something.');
      A.off('request', count);

      await dialog(A).locator('select').selectOption({ label: reason });
      await button(dialog(A), T.confirm).click();
      await notice(A, T.done);
      await A.getByText(T.banner).waitFor();
      assert((await A.locator('.disqualified').innerText()).includes(reason), 'The reason is not shown.');
      assert((await button(A, T.action).count()) === 0, 'The action is still offered.');
      assert((await button(A, 'Besichtigung planen').count()) === 0, 'Scheduling is still offered.');
      await shot(A, `case-${number}-done`);
      return `no request without a reason; "${reason}" recorded and shown`;
    });
  }

  await run(4, 'Outdated screen: a colleague schedules a visit first', async () => {
    const lead = await seed('New');
    await open(A, `/leads/${lead.id}`);
    await ok('admin', 'POST', `/api/v1/leads/${lead.id}/inspections`, { scheduledAt: `${today()}T17:00:00`, inspectorId: tokens.inspectorId });
    await disqualifyInUi(A, T.reasons[1]);
    await notice(A, T.conflict);
    await A.getByText('Besichtigung geplant').first().waitFor();
    assert((await dialog(A).count()) === 0, 'The dialog stayed open.');
    assert((await ok('admin', 'GET', `/api/v1/leads/${lead.id}`)).status === 'InspectionScheduled', 'The visit was discarded.');
    await shot(A, 'case-4-conflict');
    return 'refused, message shown, current state reloaded, visit kept';
  });

  await run(5, 'Two Admin sessions: the second one is refused', async () => {
    const lead = await seed('New');
    await open(A, `/leads/${lead.id}`);
    await open(B, `/leads/${lead.id}`);
    await disqualifyInUi(A, T.reasons[1]);
    await notice(A, T.done);
    await disqualifyInUi(B, T.reasons[0]);
    await notice(B, T.conflict);
    await B.getByText(T.banner).waitFor();
    assert((await B.locator('.disqualified').innerText()).includes(T.reasons[1]), 'The second session does not show the first reason.');
    const raw = await api('admin', 'POST', `/api/v1/leads/${lead.id}/disqualify`, { reason: 'SpamOrInvalid', expectedStatus: 'New' });
    assert(raw.status === 409 && raw.json.instance === '/api/v1/Leads/{id:int}/disqualify' && !/Disqualified|Duplicate|Spam/.test(raw.text), `409 body: ${raw.text}`);
    return `first reason kept; raw 409 detail: "${raw.json.detail}"`;
  });

  await run(6, 'The Inspector: no action, visit gone from the schedule, page read-only', async () => {
    const lead = await seed('InspectionScheduled');
    const other = await seed('InspectionScheduled');
    await open(I, `/leads/${lead.id}`);
    assert((await button(I, T.action).count()) === 0, 'An Inspector is offered the action.');
    assert((await api('inspector', 'POST', `/api/v1/leads/${lead.id}/disqualify`, { reason: 'Duplicate', expectedStatus: 'InspectionScheduled' })).status === 403, 'Not 403.');
    await ok('admin', 'POST', `/api/v1/leads/${lead.id}/disqualify`, { reason: 'CustomerWithdrew', expectedStatus: 'InspectionScheduled' });

    await open(I, '/besichtigungen');
    await I.getByText(other.name, { exact: true }).first().waitFor();
    assert((await I.getByText(lead.name, { exact: true }).count()) === 0, 'The visit is still on the schedule.');
    await open(I, '/cockpit');
    await I.getByText(other.name, { exact: true }).first().waitFor();
    assert((await I.getByText(lead.name, { exact: true }).count()) === 0, 'The visit is still on the Cockpit.');

    await open(I, `/besichtigungen/${lead.visitId}`);
    await I.getByText(T.visitHint).waitFor();
    assert((await I.locator('input[type=file], textarea').count()) === 0, 'Photo or note controls are offered.');
    assert((await button(I, 'Besichtigung abschließen').count()) === 0, 'Completion is offered.');
    await shot(I, 'case-6-visit');
    await open(A, `/besichtigungen/${lead.visitId}`);
    await A.getByText(T.visitHint).waitFor();
    assert((await button(A, 'Bauleitung ändern').count()) === 0, 'Reassignment is offered.');
    return 'control visit present everywhere, disqualified one nowhere; page explains itself';
  });

  await run(7, 'A completed visit stays readable but cannot be reopened', async () => {
    const lead = await seed('InspectionDone');
    await ok('admin', 'POST', `/api/v1/leads/${lead.id}/disqualify`, { reason: 'DeclinedByCompany', expectedStatus: 'InspectionDone' });
    await open(I, `/besichtigungen/${lead.visitId}`);
    await I.getByText(T.visitHint).waitFor();
    assert((await button(I, 'Besichtigung wieder öffnen').count()) === 0, 'Reopening is offered.');
    return 'readable, no reopen';
  });

  await run(8, 'Lead list: left out by default, found by its filter; Cockpit counts ignore it', async () => {
    const before = (await ok('admin', 'GET', '/api/v1/leads?status=New&page=1&pageSize=1')).totalCount;
    const lead = await seed('New');
    const visible = await seed('New');
    await ok('admin', 'POST', `/api/v1/leads/${lead.id}/disqualify`, { reason: 'Duplicate', expectedStatus: 'New' });
    await open(A, '/leads');
    await A.getByText(visible.name, { exact: true }).first().waitFor();
    assert((await button(A, T.allLeads).getAttribute('aria-pressed')) === 'true', 'The default filter is not the labelled one.');
    assert((await A.getByText(lead.name, { exact: true }).count()) === 0, 'Listed by default.');
    await button(A, T.label).click();
    await A.getByText(lead.name, { exact: true }).first().waitFor();
    assert((await A.getByText(visible.name, { exact: true }).count()) === 0, 'The filter shows other Leads.');
    await shot(A, 'case-8-filter');
    const after = (await ok('admin', 'GET', '/api/v1/leads?status=New&page=1&pageSize=1')).totalCount;
    assert(after === before + 1, `New Leads: ${before} -> ${after}`);
    await open(A, '/cockpit');
    assert(!(await A.locator('body').innerText()).includes(T.label), 'The Cockpit shows the status.');
    return `New Leads ${before} -> ${after} after adding two and ending one`;
  });

  await run(9, '375 px and keyboard', async () => {
    const lead = await seed('InspectionScheduled');
    await A.setViewportSize({ width: 375, height: 812 });
    await open(A, `/leads/${lead.id}`);
    assert(await A.evaluate(() => innerWidth) === 375, 'The viewport is not 375 px.');
    const widths = { page: await overflow(A) };
    await button(A, T.action).focus();
    await A.keyboard.press('Enter');
    await dialog(A).waitFor();
    const box = await dialog(A).boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 375, `Dialog at ${box.x}..${box.x + box.width}`);
    await shot(A, 'case-9-dialog-375');
    await A.keyboard.press('Escape');
    await sleep(300);
    assert((await dialog(A).count()) === 0, 'Escape does not close the dialog.');
    await disqualifyInUi(A, T.reasons[2]);
    await A.getByText(T.banner).waitFor();
    widths.done = await overflow(A);
    await open(A, '/leads?status=Disqualified');
    widths.list = await overflow(A);
    await shot(A, 'case-9-list-375');
    assert(Object.values(widths).every((w) => w <= 0), `Overflow: ${JSON.stringify(widths)}`);
    return `overflow ${JSON.stringify(widths)}; Enter opens, Escape closes`;
  });
} catch (error) {
  console.error(`Run aborted: ${error?.message ?? error}`);
} finally {
  await browser.close();
  fs.writeFileSync(path.join(process.env.QA_OUT, 'results.json'), JSON.stringify(results, null, 2));
}
const passed = results.filter((r) => r.status === 'PASS').length;
console.log(`Browser cases passed: ${passed}/${CASES}`);
process.exit(passed === CASES ? 0 : 1);
