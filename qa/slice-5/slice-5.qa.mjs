// QA-ONLY (Slice 5, D121). Browser QA of moving an appointment: real API, real Dashboard, real LocalDB.
// Passwords arrive in environment variables and are never printed or screenshotted.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = 'http://localhost:4200';
const SHOTS = path.join(process.env.QA_OUT, 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const ADMIN = [process.env.QA_ADMIN_EMAIL, process.env.QA_ADMIN_PW];
const INSPECTOR = [process.env.QA_INSPECTOR_EMAIL, process.env.QA_INSPECTOR_PW];
const CASES = 8;

const dictionary = (file) => fs.readFileSync(`src/RenoTrack.Dashboard/src/app/core/i18n/${file}.ts`, 'utf8');
const word = (file, key) => new RegExp(`    ${key}:\\s+'([^']+)'`).exec(dictionary(file).split('inspectionDetail: {')[1])[1];
const texts = (file) => Object.fromEntries(['reschedule', 'rescheduleHint', 'rescheduleUnchanged', 'rescheduled', 'conflictReloaded'].map((k) => [k, word(file, k)]));
const T = texts('de');
const EN = texts('en');
const SAVE = { de: 'Speichern', en: 'Save' };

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
const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return iso(d); };
const german = (value) => { const [date, time] = value.split('T'); return `${date.split('-').reverse().join('.')} · ${time.slice(0, 5)}`; };
/** A Lead with a visit, created through the real endpoints. */
async function seed(scheduledAt) {
  const name = `QA Termin ${++sequence}`;
  const lead = await ok('admin', 'POST', '/api/v1/leads/manual', { name, phone: '+49 000 1', email: 'qa@example.test', source: 'Phone', address: null, notes: null });
  const visit = await ok('admin', 'POST', `/api/v1/leads/${lead.id}/inspections`, { scheduledAt, inspectorId: tokens.inspectorId });
  return { leadId: lead.id, name, id: visit.id, url: `/besichtigungen/${visit.id}` };
}
const read = (visit) => ok('admin', 'GET', `/api/v1/inspections/${visit.id}`);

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
async function moveInUi(page, value, t = T, save = SAVE.de) {
  await button(page, t.reschedule).click();
  await dialog(page).locator('input').fill(value);
  await button(dialog(page), save).click();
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
  // admin2 sits in another time zone on purpose: an appointment must not depend on it.
  for (const [name, credentials, timezoneId] of [['admin', ADMIN, 'Europe/Berlin'], ['admin2', ADMIN, 'America/New_York'], ['inspector', INSPECTOR, 'Europe/Berlin']]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'de-DE', timezoneId });
    pages[name] = await context.newPage();
    await login(pages[name], credentials);
  }
  for (const [role, [email, password]] of [['admin', ADMIN], ['inspector', INSPECTOR]]) {
    const response = await ok(role, 'POST', '/api/v1/auth/login', { email, password });
    tokens[role] = response.accessToken;
    tokens[`${role}Id`] = response.userId;
  }
  const { admin: A, admin2: B, inspector: I } = pages;

  await run(1, 'A future visit is moved, and nothing else changes', async () => {
    const visit = await seed(`${day(1)}T09:00`);
    await ok('inspector', 'PATCH', `/api/v1/inspections/${visit.id}`, { notes: 'Schlüssel beim Nachbarn' });
    const before = await read(visit);
    await open(A, visit.url);
    let puts = 0;
    const count = (request) => { if (request.url().endsWith('/appointment')) puts++; };
    A.on('request', count);
    await button(A, T.reschedule).click();
    assert((await dialog(A).locator('input').inputValue()) === `${day(1)}T09:00`, 'Not prefilled with the current appointment.');
    assert((await dialog(A).innerText()).includes(T.rescheduleHint), 'The dialog does not say that nobody is notified.');
    await shot(A, 'case-1-dialog');
    await button(dialog(A), SAVE.de).click();
    await dialog(A).getByText(T.rescheduleUnchanged).waitFor();
    assert(puts === 0, 'An unchanged time was sent.');
    await dialog(A).locator('input').fill(`${day(2)}T14:30`);
    await button(dialog(A), SAVE.de).click();
    await notice(A, T.rescheduled);
    await A.getByText(german(`${day(2)}T14:30`)).waitFor();
    assert(puts === 1 && (await dialog(A).count()) === 0, `${puts} requests, or the dialog stayed open.`);
    A.off('request', count);
    const after = await read(visit);
    assert(JSON.stringify(after) === JSON.stringify({ ...before, scheduledAt: `${day(2)}T14:30:00` }), `Changed: ${JSON.stringify(after)}`);
    await shot(A, 'case-1-moved');
    return 'prefilled, unchanged time refused without a request, one PUT, only scheduledAt differs';
  });

  await run(2, 'A visit missed three weeks ago is reachable from the Leads list and moved', async () => {
    const visit = await seed(`${day(-21)}T10:00`);
    await open(A, '/besichtigungen');
    for (const chip of await A.locator('.filters__chip').all()) {
      await chip.click();
      await sleep(700);
      assert((await A.getByText(visit.name, { exact: true }).count()) === 0, 'Besichtigungen shows it, so the premise is wrong.');
    }
    await open(A, '/leads');
    const row = A.locator('tr', { hasText: visit.name }).first();
    await row.locator(`a[href="${visit.url}"]`).waitFor();
    await shot(A, 'case-2-leads');
    await row.locator(`a[href="${visit.url}"]`).click();
    await A.waitForURL(`${BASE}${visit.url}`);
    await button(A, T.reschedule).waitFor();
    await moveInUi(A, `${day(3)}T08:00`);
    await notice(A, T.rescheduled);
    assert((await read(visit)).scheduledAt === `${day(3)}T08:00:00`, 'Not moved.');
    return 'absent from every Besichtigungen range, opened through the link, moved';
  });

  await run(3, 'Two Admin sessions: the outdated one is refused and reloads', async () => {
    const visit = await seed(`${day(1)}T11:00`);
    await open(A, visit.url);
    await open(B, visit.url);
    await moveInUi(A, `${day(4)}T09:00`);
    await notice(A, T.rescheduled);
    await moveInUi(B, `${day(5)}T09:00`);
    await notice(B, T.conflictReloaded);
    await B.getByText(german(`${day(4)}T09:00`)).waitFor();
    assert((await dialog(B).count()) === 0, 'The dialog stayed open.');
    assert((await read(visit)).scheduledAt === `${day(4)}T09:00:00`, 'The first move was overwritten.');
    await shot(B, 'case-3-conflict');
    await moveInUi(B, `${day(5)}T09:00`);
    await notice(B, T.rescheduled);
    assert((await read(visit)).scheduledAt === `${day(5)}T09:00:00`, 'The retry did not work.');
    const raw = await api('admin', 'PUT', `/api/v1/inspections/${visit.id}/appointment`, { scheduledAt: `${day(6)}T09:00`, expectedScheduledAt: `${day(1)}T11:00:00` });
    assert(raw.status === 409 && raw.json.instance === '/api/v1/Inspections/{id:int}/appointment' && !/Scheduled|Entity/.test(raw.text), `409 body: ${raw.text}`);
    return `first move kept, reload, retry works; raw 409 detail: "${raw.json.detail}"`;
  });

  await run(4, 'The Inspector cannot move a visit but sees the new time', async () => {
    const visit = await seed(`${day(1)}T12:00`);
    await open(I, visit.url);
    await button(I, 'Besichtigung abschließen').waitFor();
    assert((await button(I, T.reschedule).count()) === 0, 'An Inspector is offered the action.');
    const body = { scheduledAt: `${day(2)}T12:15`, expectedScheduledAt: `${day(1)}T12:00:00` };
    assert((await api('inspector', 'PUT', `/api/v1/inspections/${visit.id}/appointment`, body)).status === 403, 'Not 403.');
    await ok('admin', 'PUT', `/api/v1/inspections/${visit.id}/appointment`, body);
    await open(I, visit.url);
    await I.getByText(german(`${day(2)}T12:15`)).waitFor();
    assert((await I.locator('textarea').count()) === 1 && (await I.locator('input[type=file]').count()) === 2, 'The on-site controls changed.');
    return 'no button, 403, new time shown, on-site controls unchanged';
  });

  await run(5, 'Completed, reopened and disqualified visits cannot be moved', async () => {
    for (const state of ['completed', 'reopened', 'disqualified']) {
      const visit = await seed(`${day(1)}T13:00`);
      if (state === 'disqualified') await ok('admin', 'POST', `/api/v1/leads/${visit.leadId}/disqualify`, { reason: 'Duplicate', expectedStatus: 'InspectionScheduled' });
      else await ok('inspector', 'POST', `/api/v1/inspections/${visit.id}/complete`);
      if (state === 'reopened') await ok('inspector', 'POST', `/api/v1/inspections/${visit.id}/reopen`);
      await open(A, visit.url);
      assert((await button(A, 'Bauleitung ändern').count()) === (state === 'reopened' ? 1 : 0), `${state}: the page is not in the expected state.`);
      assert((await button(A, T.reschedule).count()) === 0, `${state}: the action is offered.`);
      const { status } = await api('admin', 'PUT', `/api/v1/inspections/${visit.id}/appointment`, { scheduledAt: `${day(2)}T13:00`, expectedScheduledAt: `${day(1)}T13:00:00` });
      assert(status === 409, `${state}: ${status}`);
    }
    return 'not offered and 409 in all three; reassigning a reopened visit still works';
  });

  await run(6, 'English', async () => {
    const visit = await seed(`${day(1)}T15:00`);
    await open(B, visit.url);
    await B.getByRole('button', { name: 'EN', exact: true }).or(B.getByText('EN', { exact: true })).first().click();
    await button(B, EN.reschedule).waitFor();
    await button(B, EN.reschedule).click();
    assert((await dialog(B).innerText()).includes(EN.rescheduleHint), 'The English hint is missing.');
    await shot(B, 'case-6-english');
    await dialog(B).locator('input').fill(`${day(2)}T15:45`);
    await button(dialog(B), SAVE.en).click();
    await notice(B, EN.rescheduled);
    assert((await read(visit)).scheduledAt === `${day(2)}T15:45:00`, 'Not moved.');
    return 'button, hint, confirmation';
  });

  await run(7, 'Across the clock change: 09:00 stays 09:00 in Berlin and in New York', async () => {
    const visit = await seed('2027-03-26T09:00');
    await open(A, visit.url);
    await moveInUi(A, '2027-03-29T09:00');
    await notice(A, T.rescheduled);
    await A.getByText('29.03.2027 · 09:00').waitFor();
    assert((await read(visit)).scheduledAt === '2027-03-29T09:00:00', 'Stored differently.');
    await open(B, visit.url);
    assert(await B.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) === 'America/New_York', 'The time zone was not emulated.');
    // A fresh page load is German again (the language is runtime state only); case 6 covers English.
    await B.getByText('29.03.2027 · 09:00').waitFor();
    assert((await read(visit)).scheduledAt === '2027-03-29T09:00:00', 'Stored differently after the second read.');
    return 'stored without a zone, shown as 09:00 in Berlin and in New York';
  });

  await run(8, '375 px and keyboard', async () => {
    const visit = await seed(`${day(1)}T16:00`);
    await A.setViewportSize({ width: 375, height: 812 });
    await open(A, visit.url);
    assert(await A.evaluate(() => innerWidth) === 375, 'The viewport is not 375 px.');
    const widths = { page: await overflow(A) };
    const buttons = await Promise.all(['Bauleitung ändern', T.reschedule].map((name) => button(A, name).boundingBox()));
    assert(buttons[1].y >= buttons[0].y + buttons[0].height + 4 && buttons[1].height >= 44, `Buttons: ${JSON.stringify(buttons)}`);
    await shot(A, 'case-8-page-375');
    await button(A, T.reschedule).focus();
    await A.keyboard.press('Enter');
    await dialog(A).waitFor();
    const box = await dialog(A).boundingBox();
    assert(box.x >= 0 && box.x + box.width <= 375, `Dialog at ${box.x}..${box.x + box.width}`);
    const field = await dialog(A).locator('input').boundingBox();
    assert(field.x >= box.x && field.x + field.width <= box.x + box.width, 'The field leaves the dialog.');
    await shot(A, 'case-8-dialog-375');
    await A.keyboard.press('Escape');
    await sleep(300);
    assert((await dialog(A).count()) === 0, 'Escape does not close the dialog.');
    await moveInUi(A, `${day(2)}T16:30`);
    await notice(A, T.rescheduled);
    await open(A, '/leads');
    widths.list = await overflow(A);
    await shot(A, 'case-8-list-375');
    assert(Object.values(widths).every((w) => w <= 0), `Overflow: ${JSON.stringify(widths)}`);
    return `overflow ${JSON.stringify(widths)}; buttons stacked; Enter opens, Escape closes`;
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
