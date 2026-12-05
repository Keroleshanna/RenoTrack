// TEMPORARY — Browser QA for Slice 1, Production User Management (D117). Runs only from
// .github/workflows/qa-slice-1.yml on the throwaway branch qa/slice-1-user-management, against the
// real API, the real Dashboard and a real LocalDB database whose only Admin was created by the
// provisioning tool (never by DevelopmentBootstrap, which is disabled for this run).
//
// Playwright is NOT a project dependency: the workflow installs a pinned version into
// $RUNNER_TEMP/pw and sets NODE_PATH; this file refuses to run if it resolves from anywhere else.
//
// Secrets: the Admin password arrives in an environment variable. Temporary passwords are generated
// by the Dashboard itself and read from the dialog; the Inspector's own passwords are generated here.
// None is printed. Each is appended to $QA_RUNTIME_SECRETS (outside the uploaded folder) so the
// workflow's scan step can refuse to publish any output that contains one. Password inputs are
// masked in every screenshot. No Playwright traces are recorded, because a DOM snapshot would carry
// input values.

import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pwDir = process.env.QA_PW_DIR;
const resolved = require.resolve('playwright');
if (!pwDir || !path.resolve(resolved).toLowerCase().startsWith(path.resolve(pwDir).toLowerCase())) {
  console.error(`Playwright resolved from an unexpected location: ${resolved}`);
  process.exit(2);
}
const { chromium } = require('playwright');
console.log(`Playwright resolved from ${resolved} (outside the repository).`);

const BASE = 'http://localhost:4200';
const OUT = process.env.QA_OUT;
const SHOTS = path.join(OUT, 'screenshots');
const SECRETS_FILE = process.env.QA_RUNTIME_SECRETS;
fs.mkdirSync(SHOTS, { recursive: true });

const ADMIN = { email: process.env.QA_ADMIN_EMAIL, pw: process.env.QA_ADMIN_PW, name: process.env.QA_ADMIN_NAME };
const INSPECTOR = { email: 'qa-bauleitung@renotrack.test', name: 'QA Bauleitung Neu' };
const CASE_COUNT = 13;

// The exact strings the Dashboard renders (src/app/core/i18n/de.ts and en.ts on this branch).
const DE = {
  navUsers: 'Benutzer',
  navChangePassword: 'Passwort ändern',
  newInspector: 'Bauleitung anlegen',
  createTitle: 'Konto für die Bauleitung anlegen',
  create: 'Anlegen',
  generate: 'Neu erzeugen',
  toolManaged: 'Nur über das Werkzeug',
  mustChange: 'Passwortänderung ausstehend',
  active: 'Aktiv',
  inactive: 'Gesperrt',
  deactivate: 'Sperren',
  reactivate: 'Entsperren',
  resetPassword: 'Passwort zurücksetzen',
  deactivateTitle: 'Konto sperren?',
  reactivateTitle: 'Konto entsperren?',
  resetTitle: 'Passwort zurücksetzen?',
  openLeads: 'Offene Leads',
  created: 'Das Konto wurde angelegt.',
  deactivated: 'Das Konto wurde gesperrt.',
  reactivated: 'Das Konto wurde entsperrt.',
  resetDone: 'Das Passwort wurde zurückgesetzt.',
  duplicate: 'Es gibt bereits ein Konto mit dieser E-Mail-Adresse.',
  policy: 'Das Passwort erfüllt die Anforderungen nicht.',
  forcedTitle: 'Bitte vergeben Sie ein neues Passwort',
  changeSubmit: 'Passwort ändern',
  wrongCurrent: 'Das aktuelle Passwort ist nicht korrekt.',
  mismatch: 'Die beiden Eingaben stimmen nicht überein.',
  changed: 'Ihr Passwort wurde geändert. Andere Sitzungen wurden beendet.',
  loginSubmit: 'Anmelden',
};
const EN = { navUsers: 'Users', newInspector: 'New site-management account', changePasswordTitle: 'Change password' };

// ---- helpers ----------------------------------------------------------------------------------

const results = [];
const ctx = {};
const pages = {};
const runtimeSecrets = [];
let shotIndex = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function remember(secret) {
  runtimeSecrets.push(secret);
  if (SECRETS_FILE) fs.appendFileSync(SECRETS_FILE, `${secret}\n`);
}

function newPassword() {
  const value = `Qa#${crypto.randomBytes(9).toString('hex')}Kp7`;
  remember(value);
  return value;
}

async function shot(page, name) {
  const file = `${String(++shotIndex).padStart(3, '0')}-${name}.png`;
  // Every password input is masked, wherever it is on the page.
  const mask = [page.locator('input[type=password]'), page.locator('#user-password'), page.locator('#reset-password')];
  await page.screenshot({ path: path.join(SHOTS, file), fullPage: true, mask });
  return `screenshots/${file}`;
}

async function api(token, method, url, body) {
  const response = await fetch(`${BASE}${url}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: response.status, json, text };
}

async function apiOk(token, method, url, body, expected = [200, 201]) {
  const r = await api(token, method, url, body);
  assert(expected.includes(r.status), `${method} ${url} returned ${r.status}: ${r.text.slice(0, 300)}`);
  return r.json;
}

const apiLogin = (email, password) => api(null, 'POST', '/api/v1/auth/login', { email, password });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const openDialog = (page) => page.locator('dialog[open]').last();

async function expectNotice(page, text, timeout = 15000) {
  await page.locator('.notice__text', { hasText: text }).last().waitFor({ state: 'visible', timeout });
}

async function waitNoDialog(page, timeout = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if ((await page.locator('dialog[open]').count()) === 0) return;
    await sleep(150);
  }
  throw new Error('A dialog stayed open.');
}

function accountRow(page, email) {
  return page.locator('tbody tr', { hasText: email });
}

async function rowButtons(page, email) {
  return (await accountRow(page, email).locator('button').allInnerTexts()).map((t) => t.trim());
}

async function openUsers(page) {
  await page.goto(`${BASE}/benutzer`);
  await page.locator('tbody tr').first().waitFor({ state: 'visible', timeout: 20000 });
}

async function uiLogin(page, email, password) {
  await page.goto(`${BASE}/anmelden`);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await button(page, DE.loginSubmit).click();
}

async function fillChange(page, current, next, confirm = next) {
  await page.locator('#current-password').fill(current);
  await page.locator('#new-password').fill(next);
  await page.locator('#confirm-password').fill(confirm);
}

async function accounts(token) {
  return apiOk(token, 'GET', '/api/v1/users/accounts');
}

function apiLogContains(secret) {
  const log = process.env.QA_API_LOG;
  if (!log || !fs.existsSync(log)) return null;
  return fs.readFileSync(log, 'utf8').includes(secret);
}

async function runCase(number, title, tested, fn) {
  const evidence = [];
  const started = Date.now();
  try {
    const actual = await fn(evidence);
    results.push({ case: number, title, status: 'PASS', tested, actual, evidence, seconds: Math.round((Date.now() - started) / 1000) });
    console.log(`Case ${number}: PASS — ${title}`);
  } catch (error) {
    for (const [role, page] of Object.entries(pages)) {
      try { evidence.push(await shot(page, `case-${String(number).padStart(2, '0')}-FAILED-${role}`)); } catch { /* page may be gone */ }
    }
    let message = String(error?.message ?? error);
    // Where each browser actually was. No route in this run carries a credential, so URLs are safe to record.
    for (const [role, page] of Object.entries(pages)) {
      try {
        const where = await page.evaluate(() => ({
          url: location.pathname + location.search,
          h1: document.querySelector('h1')?.textContent?.trim() ?? '',
          notices: [...document.querySelectorAll('.notice__text, [role=alert]')].map((n) => n.textContent.trim()).filter(Boolean),
        }));
        message += ` [${role}: ${JSON.stringify(where)}]`;
      } catch { /* page may be gone */ }
    }
    for (const s of runtimeSecrets.concat([ADMIN.pw])) if (s) message = message.split(s).join('***');
    results.push({ case: number, title, status: 'FAIL', tested, actual: message, evidence, seconds: Math.round((Date.now() - started) / 1000) });
    console.log(`Case ${number}: FAIL — ${title}: ${message}`);
  }
}

function writeResults() {
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  fs.writeFileSync(path.join(OUT, 'context.json'), JSON.stringify(ctx, null, 2));
}

// ---- run --------------------------------------------------------------------------------------

const browser = await chromium.launch({ channel: 'chrome', headless: true });
console.log(`Browser: ${browser.version()} (installed Chrome via channel 'chrome').`);
const newContext = () => browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'de-DE' });

try {
  const adminContext = await newContext();
  const A = await adminContext.newPage();
  pages.admin = A;
  const inspectorContext = await newContext();
  const I = await inspectorContext.newPage();
  pages.inspector = I;

  // ---- Case 1 --------------------------------------------------------------------------------
  await runCase(1, 'The tool-provisioned Admin signs in; user management lists accounts and offers nothing on Admin rows',
    'Login page as the Admin the tool created; /benutzer; own row; API account list fields',
    async (ev) => {
      await uiLogin(A, ADMIN.email, ADMIN.pw);
      await A.waitForURL(`${BASE}/cockpit`, { timeout: 20000 });
      const nav = await A.locator('nav.bar__nav a').allInnerTexts();
      assert(nav.map((t) => t.trim()).includes(DE.navUsers), `Admin navigation lacks "${DE.navUsers}": ${nav.join(', ')}`);

      await openUsers(A);
      ev.push(await shot(A, 'case-01-users-admin-only'));
      const own = await rowButtons(A, ADMIN.email);
      assert(own.length === 0, `The Admin's own row offers controls: ${own.join(', ')}`);
      assert((await accountRow(A, ADMIN.email).innerText()).includes(DE.toolManaged), 'Admin row does not say it is tool-managed.');

      const login = await apiLogin(ADMIN.email, ADMIN.pw);
      assert(login.status === 200 && login.json.mustChangePassword === false && login.json.role === 'Admin', `Admin login: ${login.status} ${JSON.stringify({ role: login.json?.role, mustChangePassword: login.json?.mustChangePassword })}`);
      ctx.adminToken = login.json.accessToken;
      ctx.adminId = login.json.userId;
      const list = await accounts(ctx.adminToken);
      assert(list.length === 1, `Expected exactly the one provisioned account, found ${list.length}.`);
      const keys = Object.keys(list[0]).sort().join(',');
      assert(keys === 'createdAt,email,id,isActive,mustChangePassword,name,role', `Account DTO carries unexpected fields: ${keys}`);
      return `Admin signed in (role Admin, mustChangePassword false); navigation has "${DE.navUsers}"; own row has no controls and reads "${DE.toolManaged}"; account DTO fields: ${keys}.`;
    });

  // ---- Case 2 --------------------------------------------------------------------------------
  await runCase(2, 'Admin creates an Inspector with a generated temporary password; the role cannot be chosen',
    '/benutzer → "Bauleitung anlegen"; generated password read from the dialog; account list afterwards',
    async (ev) => {
      await openUsers(A);
      await button(A, DE.newInspector).click();
      const dialog = openDialog(A);
      await dialog.waitFor({ state: 'visible' });
      assert((await dialog.locator('select').count()) === 0, 'The create dialog offers a role selector.');
      const generated = await dialog.locator('#user-password').inputValue();
      remember(generated);
      assert(generated.length >= 12 && /[A-Z]/.test(generated) && /[a-z]/.test(generated) && /\d/.test(generated) && /[^A-Za-z0-9]/.test(generated), 'Generated temporary password does not satisfy the policy.');
      await dialog.locator('#user-name').fill(INSPECTOR.name);
      await dialog.locator('#user-email').fill(INSPECTOR.email);
      ev.push(await shot(A, 'case-02-create-dialog-password-masked'));
      await button(dialog, DE.create).click();
      await expectNotice(A, DE.created);
      await waitNoDialog(A);
      await accountRow(A, INSPECTOR.email).waitFor({ state: 'visible' });
      ev.push(await shot(A, 'case-02-inspector-created'));

      const rowText = await accountRow(A, INSPECTOR.email).innerText();
      assert(rowText.includes('Bauleitung') && rowText.includes(DE.mustChange), `New row reads: ${rowText}`);
      const created = (await accounts(ctx.adminToken)).find((a) => a.email === INSPECTOR.email);
      assert(created && created.role === 'Inspector' && created.mustChangePassword === true && created.isActive === true, `API account: ${JSON.stringify(created)}`);
      ctx.inspectorId = created.id;
      ctx.inspectorTemp = generated;
      return `Created ${INSPECTOR.email} (id ${created.id}): role Inspector, active, mustChangePassword true; no role control in the dialog; password ${generated.length} chars, all classes.`;
    });

  // ---- Case 3 --------------------------------------------------------------------------------
  await runCase(3, 'Duplicate email (different case) and a policy-refused password are reported and create nothing',
    'Create dialog with QA-BAULEITUNG@… → 409 message; create dialog with "kurz" → 400 policy message; account count unchanged',
    async (ev) => {
      const before = (await accounts(ctx.adminToken)).length;
      await openUsers(A);
      await button(A, DE.newInspector).click();
      let dialog = openDialog(A);
      await dialog.locator('#user-name').fill('Doppelt');
      await dialog.locator('#user-email').fill(INSPECTOR.email.toUpperCase());
      await button(dialog, DE.create).click();
      await dialog.locator('.dialog-error', { hasText: DE.duplicate }).waitFor({ timeout: 10000 });
      assert(await dialog.isVisible(), 'Dialog closed on a duplicate address.');
      ev.push(await shot(A, 'case-03-duplicate'));

      await dialog.locator('#user-email').fill('qa-weak@renotrack.test');
      await dialog.locator('#user-password').fill('kurz');
      await button(dialog, DE.create).click();
      await dialog.locator('.dialog-error', { hasText: DE.policy }).waitFor({ timeout: 10000 });
      ev.push(await shot(A, 'case-03-policy'));
      await A.keyboard.press('Escape');
      await waitNoDialog(A);

      const after = (await accounts(ctx.adminToken)).length;
      assert(after === before, `Account count changed from ${before} to ${after}.`);
      const direct = await api(ctx.adminToken, 'POST', '/api/v1/users/inspectors', { name: 'X', email: INSPECTOR.email.toUpperCase(), temporaryPassword: newPassword() });
      assert(direct.status === 409, `API duplicate returned ${direct.status}.`);
      return `UI shows "${DE.duplicate}" and "${DE.policy}" and keeps the dialog open; API duplicate (upper case) → 409; accounts ${before} → ${after}.`;
    });

  // ---- Case 4 --------------------------------------------------------------------------------
  await runCase(4, 'First Inspector sign-in is forced to /konto/passwort; business endpoints refuse, refresh and the public form do not',
    'Inspector logs in with the temporary password; navigation; deep link to /leads; API with that token',
    async (ev) => {
      await uiLogin(I, INSPECTOR.email, ctx.inspectorTemp);
      await I.waitForURL(`${BASE}/konto/passwort`, { timeout: 20000 });
      await I.locator('h1', { hasText: DE.forcedTitle }).waitFor();
      const nav = await I.locator('nav.bar__nav a').count();
      assert(nav === 0, `Forced account sees ${nav} navigation entries.`);
      await I.goto(`${BASE}/leads`);
      await I.waitForURL(`${BASE}/konto/passwort`, { timeout: 15000 });
      ev.push(await shot(I, 'case-04-forced-change-screen'));

      const login = await apiLogin(INSPECTOR.email, ctx.inspectorTemp);
      assert(login.status === 200 && login.json.mustChangePassword === true, `Temporary login: ${login.status}, mustChangePassword ${login.json?.mustChangePassword}`);
      const token = login.json.accessToken;
      const statuses = {};
      for (const url of ['/api/v1/leads', '/api/v1/angebote', '/api/v1/inspections', '/api/v1/users']) {
        statuses[url] = (await api(token, 'GET', url)).status;
      }
      assert(Object.values(statuses).every((s) => s === 403), `Business endpoints with the forced token: ${JSON.stringify(statuses)}`);
      const refreshed = await api(null, 'POST', '/api/v1/auth/refresh', { refreshToken: login.json.refreshToken });
      assert(refreshed.status === 200 && refreshed.json.mustChangePassword === true, `Refresh: ${refreshed.status}, flag ${refreshed.json?.mustChangePassword}`);
      const lead = await api(null, 'POST', '/api/v1/leads', { name: 'QA Website Anfrage', phone: '+49 000 2000', email: 'qa-web@renotrack.test', address: null, notes: 'Slice 1 QA' });
      assert(lead.status === 201, `Anonymous contact form returned ${lead.status}.`);
      return `UI lands on "${DE.forcedTitle}" with an empty navigation and /leads redirects back; API with the forced token: ${JSON.stringify(statuses)}; refresh 200 (flag kept); anonymous POST /leads 201.`;
    });

  // ---- Case 5 --------------------------------------------------------------------------------
  await runCase(5, 'The Inspector changes the password: wrong current and mismatch are refused, then success releases the account',
    '/konto/passwort: wrong current password, mismatched confirmation, valid change; logins afterwards',
    async (ev) => {
      const chosen = newPassword();
      await fillChange(I, 'Falsch#Passwort-1', chosen);
      await button(I, DE.changeSubmit).click();
      await I.locator('[role=alert]', { hasText: DE.wrongCurrent }).waitFor({ timeout: 10000 });
      const cleared = await I.locator('input[type=password]').evaluateAll((els) => els.every((e) => e.value === ''));
      assert(cleared, 'Password fields were not cleared after a refusal.');
      ev.push(await shot(I, 'case-05-wrong-current'));

      await fillChange(I, ctx.inspectorTemp, chosen, `${chosen}x`);
      await button(I, DE.changeSubmit).click();
      await I.getByText(DE.mismatch).waitFor({ timeout: 5000 });

      await fillChange(I, ctx.inspectorTemp, chosen);
      await button(I, DE.changeSubmit).click();
      await I.waitForURL(`${BASE}/cockpit`, { timeout: 20000 });
      await expectNotice(I, DE.changed);
      const nav = (await I.locator('nav.bar__nav a').allInnerTexts()).map((t) => t.trim());
      assert(nav.length > 0 && !nav.includes(DE.navUsers), `Inspector navigation after change: ${nav.join(', ')}`);
      ev.push(await shot(I, 'case-05-changed-cockpit'));

      const old = await apiLogin(INSPECTOR.email, ctx.inspectorTemp);
      const fresh = await apiLogin(INSPECTOR.email, chosen);
      assert(old.status === 401, `Old temporary password login returned ${old.status}.`);
      assert(fresh.status === 200 && fresh.json.mustChangePassword === false, `New password login: ${fresh.status}, flag ${fresh.json?.mustChangePassword}`);
      assert((await api(fresh.json.accessToken, 'GET', '/api/v1/leads')).status === 200, 'Business endpoint still refused after the change.');
      ctx.inspectorPw = chosen;
      return `Wrong current → "${DE.wrongCurrent}" (fields cleared); mismatch → "${DE.mismatch}" without a request; change → Cockpit, navigation without "${DE.navUsers}"; old password 401, new 200 with mustChangePassword false.`;
    });

  // ---- Case 6 --------------------------------------------------------------------------------
  await runCase(6, 'Deactivation shows the open work, refuses sign-in, revokes refresh tokens and leaves the access-token tail',
    'Admin assigns a Lead + Inspection; deactivate confirmation; API with the Inspector\'s pre-existing tokens',
    async (ev) => {
      const lead = await apiOk(ctx.adminToken, 'POST', '/api/v1/leads/manual', {
        name: 'QA Kunde Slice 1', phone: '+49 000 3001', email: 'qa-kunde-s1@renotrack.test', source: 'Phone', address: 'Teststraße 1, 00000 Teststadt', notes: null,
      });
      await apiOk(ctx.adminToken, 'POST', `/api/v1/leads/${lead.id}/inspections`, { scheduledAt: new Date(Date.now() + 86400000).toISOString(), inspectorId: ctx.inspectorId });
      const held = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      assert(held.status === 200, `Inspector login before deactivation: ${held.status}`);

      await openUsers(A);
      await accountRow(A, INSPECTOR.email).getByRole('button', { name: DE.deactivate, exact: true }).click();
      const dialog = openDialog(A);
      await dialog.locator('dd').first().waitFor({ timeout: 10000 });
      const counts = await dialog.locator('dd').allInnerTexts();
      assert(counts[0].trim() === '1' && counts[1].trim() === '1', `Open work shown: ${counts.join(', ')}`);
      ev.push(await shot(A, 'case-06-deactivate-open-work'));
      await button(dialog, DE.deactivate).click();
      await expectNotice(A, DE.deactivated);
      await waitNoDialog(A);
      const rowText = await accountRow(A, INSPECTOR.email).innerText();
      assert(rowText.includes(DE.inactive), `Row after deactivation: ${rowText}`);
      const buttons = await rowButtons(A, INSPECTOR.email);
      assert(buttons.join('|') === DE.reactivate, `Inactive row offers: ${buttons.join(', ')}`);
      ev.push(await shot(A, 'case-06-deactivated'));

      const tail = await api(held.json.accessToken, 'GET', '/api/v1/leads');
      const refresh = await api(null, 'POST', '/api/v1/auth/refresh', { refreshToken: held.json.refreshToken });
      const relogin = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      assert(tail.status === 200, `Pre-existing access token after deactivation returned ${tail.status} (the accepted tail expects 200).`);
      assert(refresh.status === 401, `Pre-existing refresh token after deactivation returned ${refresh.status}.`);
      assert(relogin.status === 401, `Login after deactivation returned ${relogin.status}.`);
      return `Confirmation showed open work [${counts.join(', ')}]; row reads "${DE.inactive}" and offers only "${DE.reactivate}"; old access token ${tail.status} (accepted tail), old refresh ${refresh.status}, login ${relogin.status}.`;
    });

  // ---- Case 7 --------------------------------------------------------------------------------
  await runCase(7, 'The 404/409 contract on account actions',
    'API as Admin: deactivate inactive, reset inactive, own account, unknown id; the refusal details',
    async () => {
      const results7 = {};
      const check = async (label, method, url, body, status, detail) => {
        const r = await api(ctx.adminToken, method, url, body);
        results7[label] = r.status;
        assert(r.status === status, `${label}: ${r.status} (expected ${status}) ${r.text.slice(0, 200)}`);
        if (detail) assert(r.json?.detail === detail, `${label}: detail "${r.json?.detail}", expected "${detail}"`);
        return r;
      };
      await check('deactivate inactive', 'POST', `/api/v1/users/${ctx.inspectorId}/deactivate`, {}, 409, 'The account is already inactive.');
      await check('reset inactive', 'POST', `/api/v1/users/${ctx.inspectorId}/password-reset`, { temporaryPassword: newPassword() }, 409, 'Reactivate the account first.');
      await check('deactivate own Admin account', 'POST', `/api/v1/users/${ctx.adminId}/deactivate`, {}, 409, 'Only Inspector accounts can be managed here.');
      await check('reset own Admin account', 'POST', `/api/v1/users/${ctx.adminId}/password-reset`, { temporaryPassword: newPassword() }, 409, 'Only Inspector accounts can be managed here.');
      const missing = await check('unknown id', 'POST', '/api/v1/users/987654/deactivate', {}, 404, 'The user account was not found.');
      // `instance` echoes the caller's own request path on every non-token route (CLAUDE.md §22); the
      // contract is that the message — `detail` — names no id.
      assert(!String(missing.json?.detail).includes('987654'), 'The 404 detail names the requested id.');
      assert(missing.json?.instance === '/api/v1/users/987654/deactivate', `404 instance: ${missing.json?.instance}`);
      await check('open work of the Admin', 'GET', `/api/v1/users/${ctx.adminId}/open-work`, undefined, 409);
      return JSON.stringify(results7);
    });

  // ---- Case 8 --------------------------------------------------------------------------------
  await runCase(8, 'Reactivation restores sign-in with the previous password; reactivating again is a 409',
    '/benutzer → "Entsperren"; Inspector login; API reactivate again',
    async (ev) => {
      await openUsers(A);
      await accountRow(A, INSPECTOR.email).getByRole('button', { name: DE.reactivate, exact: true }).click();
      await button(openDialog(A), DE.reactivate).click();
      await expectNotice(A, DE.reactivated);
      await waitNoDialog(A);
      const rowText = await accountRow(A, INSPECTOR.email).innerText();
      assert(rowText.includes(DE.active), `Row after reactivation: ${rowText}`);
      ev.push(await shot(A, 'case-08-reactivated'));
      const login = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      assert(login.status === 200 && login.json.mustChangePassword === false, `Login after reactivation: ${login.status}`);
      const again = await api(ctx.adminToken, 'POST', `/api/v1/users/${ctx.inspectorId}/reactivate`, {});
      assert(again.status === 409 && again.json?.detail === 'The account is already active.', `Reactivate again: ${again.status} ${again.json?.detail}`);
      return `Row reads "${DE.active}"; Inspector signs in with the previous password (200, no forced change); reactivate again → 409 "The account is already active."`;
    });

  // ---- Case 9 --------------------------------------------------------------------------------
  await runCase(9, 'Admin password reset forces a change, revokes refresh tokens, keeps the access-token tail',
    '/benutzer → "Passwort zurücksetzen" with the generated password; API with pre-existing tokens; the Inspector\'s browser session',
    async (ev) => {
      const held = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      assert(held.status === 200, 'Inspector login before reset failed.');

      await openUsers(A);
      await accountRow(A, INSPECTOR.email).getByRole('button', { name: DE.resetPassword, exact: true }).click();
      const dialog = openDialog(A);
      await dialog.waitFor({ state: 'visible' });
      const temp = await dialog.locator('#reset-password').inputValue();
      remember(temp);
      ev.push(await shot(A, 'case-09-reset-dialog-password-masked'));
      await button(dialog, DE.resetPassword).click();
      await expectNotice(A, DE.resetDone);
      await waitNoDialog(A);
      const rowText = await accountRow(A, INSPECTOR.email).innerText();
      assert(rowText.includes(DE.mustChange), `Row after reset: ${rowText}`);

      const tail = await api(held.json.accessToken, 'GET', '/api/v1/leads');
      const refresh = await api(null, 'POST', '/api/v1/auth/refresh', { refreshToken: held.json.refreshToken });
      const oldPw = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      const tempLogin = await apiLogin(INSPECTOR.email, temp);
      assert(tail.status === 200, `Pre-existing access token after reset returned ${tail.status} (accepted tail expects 200).`);
      assert(refresh.status === 401, `Pre-existing refresh token after reset returned ${refresh.status}.`);
      assert(oldPw.status === 401, `Previous password after reset returned ${oldPw.status}.`);
      assert(tempLogin.status === 200 && tempLogin.json.mustChangePassword === true, `Temporary password login: ${tempLogin.status}, flag ${tempLogin.json?.mustChangePassword}`);

      // The Inspector's browser session held a refresh token that is now revoked: a reload must end
      // at sign-in once the in-memory access token is gone.
      await I.reload();
      await I.waitForURL(/\/anmelden/, { timeout: 20000 });
      ev.push(await shot(I, 'case-09-session-ended'));

      await uiLogin(I, INSPECTOR.email, temp);
      await I.waitForURL(`${BASE}/konto/passwort`, { timeout: 20000 });
      const chosen = newPassword();
      await fillChange(I, temp, chosen);
      await button(I, DE.changeSubmit).click();
      await I.waitForURL(`${BASE}/cockpit`, { timeout: 20000 });
      ctx.inspectorPw = chosen;
      return `Row reads "${DE.mustChange}"; old access token ${tail.status} (tail), old refresh ${refresh.status}, previous password ${oldPw.status}, temporary password 200 with forced change; the browser session ended at sign-in; the forced change then succeeded.`;
    });

  // ---- Case 10 -------------------------------------------------------------------------------
  await runCase(10, 'Role gates: the Inspector never reaches user management; empty-body 403 and 401',
    'Inspector browser to /benutzer; API as Inspector and anonymous on every Admin account endpoint',
    async (ev) => {
      await I.goto(`${BASE}/benutzer`);
      await I.waitForURL(`${BASE}/cockpit`, { timeout: 15000 });
      ev.push(await shot(I, 'case-10-inspector-redirected'));
      const login = await apiLogin(INSPECTOR.email, ctx.inspectorPw);
      const token = login.json.accessToken;
      const endpoints = [
        ['GET', '/api/v1/users/accounts', undefined],
        ['GET', `/api/v1/users/${ctx.inspectorId}/open-work`, undefined],
        ['POST', '/api/v1/users/inspectors', { name: 'X', email: 'x@renotrack.test', temporaryPassword: 'Xx#123456789012' }],
        ['POST', `/api/v1/users/${ctx.inspectorId}/deactivate`, {}],
        ['POST', `/api/v1/users/${ctx.inspectorId}/reactivate`, {}],
        ['POST', `/api/v1/users/${ctx.inspectorId}/password-reset`, { temporaryPassword: 'Xx#123456789012' }],
      ];
      const seen = [];
      for (const [method, url, body] of endpoints) {
        const asInspector = await api(token, method, url, body);
        const anonymous = await api(null, method, url, body);
        seen.push(`${method} ${url}: ${asInspector.status}/${anonymous.status}`);
        assert(asInspector.status === 403 && asInspector.text === '', `${method} ${url} as Inspector: ${asInspector.status} body "${asInspector.text.slice(0, 80)}"`);
        assert(anonymous.status === 401, `${method} ${url} anonymous: ${anonymous.status}`);
      }
      const own = await api(token, 'PUT', '/api/v1/account/password', { currentPassword: 'Falsch#Passwort-2', newPassword: 'Egal#Passwort-123' });
      assert(own.status === 400 && JSON.stringify(own.json?.errors ?? {}).includes('PasswordMismatch'), `Own change with a wrong current password: ${own.status}`);
      return `Inspector redirected to Cockpit; Inspector/anonymous: ${seen.join('; ')}; own change with wrong current → 400 PasswordMismatch.`;
    });

  // ---- Case 11 is the audit SQL step in the workflow. ----------------------------------------

  // ---- Case 12 -------------------------------------------------------------------------------
  await runCase(12, 'No password in the API log, the account list or any response the browser received',
    'API log scanned for every password of this run; account list JSON',
    async () => {
      const all = runtimeSecrets.concat([ADMIN.pw]);
      const inLog = all.map((s) => apiLogContains(s));
      assert(!inLog.includes(null), 'The API log could not be read.');
      assert(!inLog.includes(true), `A password appears in the API log (${inLog.filter(Boolean).length} of ${all.length}).`);
      const listText = JSON.stringify(await accounts(ctx.adminToken));
      assert(!all.some((s) => listText.includes(s)), 'A password appears in the account list.');
      assert(!/hash|stamp|token/i.test(listText), 'The account list mentions a hash, stamp or token.');
      return `${all.length} passwords checked: none in the API log or the account list.`;
    });

  // ---- Case 13 -------------------------------------------------------------------------------
  await runCase(13, 'English labels, keyboard focus and 375 px without horizontal overflow',
    '/benutzer in EN and DE; Tab to "Bauleitung anlegen" with a visible focus ring; 375x812 on /benutzer and /konto/passwort',
    async (ev) => {
      await openUsers(A);
      await button(A, 'EN').click();
      await button(A, EN.newInspector).waitFor({ timeout: 10000 });
      const navEn = (await A.locator('nav.bar__nav a').allInnerTexts()).map((t) => t.trim());
      assert(navEn.includes(EN.navUsers), `EN navigation lacks "${EN.navUsers}".`);
      ev.push(await shot(A, 'case-13-users-english'));
      await button(A, 'DE').click();
      await button(A, DE.newInspector).waitFor({ timeout: 10000 });

      await A.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
      let focused = '';
      for (let i = 0; i < 60 && focused !== DE.newInspector; i++) {
        await A.keyboard.press('Tab');
        focused = await A.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
      }
      assert(focused === DE.newInspector, `Tab never reached "${DE.newInspector}".`);
      const ring = await A.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { focusVisible: el.matches(':focus-visible'), outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, boxShadow: s.boxShadow };
      });
      assert(ring.focusVisible && ((ring.outlineStyle !== 'none' && ring.outlineWidth !== '0px') || ring.boxShadow !== 'none'), `No visible focus: ${JSON.stringify(ring)}`);
      ev.push(await shot(A, 'case-13-keyboard-focus'));

      await A.setViewportSize({ width: 375, height: 812 });
      const overflow = {};
      for (const [label, url] of [['benutzer', '/benutzer'], ['konto-passwort', '/konto/passwort']]) {
        await A.goto(`${BASE}${url}`);
        await A.locator('h1').first().waitFor({ timeout: 15000 });
        await sleep(500);
        overflow[label] = await A.evaluate(() => {
          const excess = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          if (excess <= 0) return excess;
          const vw = document.documentElement.clientWidth;
          const wide = [...document.querySelectorAll('body *')]
            .filter((el) => el.getBoundingClientRect().right > vw + 1)
            .slice(0, 6)
            .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}@${Math.round(el.getBoundingClientRect().right)}`);
          return `${excess} (${wide.join(', ')})`;
        });
        ev.push(await shot(A, `case-13-${label}-375px`));
      }
      await A.setViewportSize({ width: 1366, height: 900 });
      assert(Object.values(overflow).every((v) => typeof v === "number" && v <= 0), `Horizontal overflow at 375 px: ${JSON.stringify(overflow)}`);
      return `EN shows "${EN.newInspector}" and "${EN.navUsers}"; Tab focus ring ${JSON.stringify(ring)}; 375 px overflow ${JSON.stringify(overflow)}.`;
    });
} catch (error) {
  console.error(`Run aborted: ${error?.message ?? error}`);
} finally {
  await browser.close();
  for (let n = 1; n <= CASE_COUNT; n++) {
    if (n !== 11 && !results.some((r) => r.case === n)) {
      results.push({ case: n, title: '(not run)', status: 'NOT RUN', tested: '', actual: 'The run stopped before this case.', evidence: [] });
    }
  }
  results.sort((a, b) => a.case - b.case);
  // The tokens are run-scoped, but they are credentials: they never reach an uploaded file.
  delete ctx.adminToken;
  delete ctx.inspectorTemp;
  delete ctx.inspectorPw;
  writeResults();
}

const failed = results.filter((r) => r.status !== 'PASS');
console.log(`Browser cases recorded: ${results.length}; not passing: ${failed.length}.`);
process.exit(failed.length ? 1 : 0);
