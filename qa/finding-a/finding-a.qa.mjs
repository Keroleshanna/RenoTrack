// TEMPORARY — Browser QA for Finding A (PR #39, D115). Runs only from .github/workflows/qa-finding-a.yml
// on the throwaway branch qa/finding-a-browser, against the real API and the real Dashboard.
//
// Playwright is NOT a project dependency. The workflow installs a pinned version into
// $RUNNER_TEMP/pw and sets NODE_PATH to its node_modules; this file resolves it through a CommonJS
// require (which honours NODE_PATH) and refuses to run if it resolves from anywhere else.
//
// Credentials arrive in environment variables, are typed into the login page BEFORE any trace starts,
// and are never printed. Every role logs in through the real login page.

import { createRequire } from 'node:module';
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
const TRACES = path.join(OUT, 'traces');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TRACES, { recursive: true });

const ACCOUNTS = {
  admin: { email: process.env.QA_ADMIN_EMAIL, pw: process.env.QA_ADMIN_PW, name: process.env.QA_ADMIN_NAME },
  ins1: { email: process.env.QA_INS1_EMAIL, pw: process.env.QA_INS1_PW, name: process.env.QA_INS1_NAME },
  ins2: { email: process.env.QA_INS2_EMAIL, pw: process.env.QA_INS2_PW, name: process.env.QA_INS2_NAME },
};

// The exact German strings the Dashboard renders (src/app/core/i18n/de.ts at fb8bfef).
const DE = {
  addSection: 'Abschnitt hinzufügen',
  removeSection: 'Abschnitt entfernen',
  addItem: 'Leistung hinzufügen',
  edit: 'Bearbeiten',
  remove: 'Entfernen',
  save: 'Speichern',
  confirm: 'Bestätigen',
  submit: 'Zur Prüfung einreichen',
  approve: 'Freigeben',
  requestChanges: 'Änderungen anfordern',
  returnForCorrection: 'Zur Korrektur zurückholen',
  duplicate: 'Als Vorlage verwenden',
  saveToCatalog: 'In Katalog übernehmen',
  fromCatalogAction: 'Aus Katalog wählen',
  createAngebot: 'Angebot erstellen',
  sectionAdded: 'Abschnitt hinzugefügt.',
  sectionRemoved: 'Abschnitt entfernt.',
  itemAdded: 'Leistung hinzugefügt.',
  itemRemoved: 'Leistung entfernt.',
  itemUpdated: 'Position wurde aktualisiert.',
  submitted: 'Angebot zur Prüfung eingereicht.',
  approved: 'Angebot freigegeben.',
  returnedForCorrection: 'Das Angebot ist wieder ein Entwurf.',
  conflictReloaded: 'Das Angebot wurde inzwischen geändert oder ist nicht mehr bearbeitbar.',
  submitByAdminNoMail: 'Es wird keine Benachrichtigung versendet.',
  submitByInspectorBody: 'Das Angebot geht zur Prüfung an die Verwaltung',
  inReviewHint: 'Dieses Angebot liegt zur Prüfung bei der Verwaltung.',
  submitTitle: 'Angebot einreichen?',
  returnTitle: 'Zur Korrektur zurückholen?',
  approveTitle: 'Angebot freigeben?',
  linkedToCatalog: 'Mit Katalogeintrag verknüpft',
};
const EN_RETURN = 'Take back for correction';
const REVIEW_MAIL_MARKER = 'SendAngebotSubmittedForReview';

// ---- small helpers ------------------------------------------------------------------------------

const results = [];
const ctx = {};
const pages = {};
let shotIndex = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function shot(page, name) {
  const file = `${String(++shotIndex).padStart(3, '0')}-${name}.png`;
  await page.screenshot({ path: path.join(SHOTS, file), fullPage: true });
  return `screenshots/${file}`;
}

function norm(text) {
  return String(text).replace(/[\s  ]+/g, '');
}

function eur(amount) {
  return norm(new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount));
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

async function login(account) {
  const r = await api(null, 'POST', '/api/v1/auth/login', { email: account.email, password: account.pw });
  assert(r.status === 200, `API login for ${account.email} returned ${r.status}`);
  return { token: r.json.accessToken, userId: r.json.userId };
}

const detail = (token, id) => apiOk(token, 'GET', `/api/v1/angebote/${id}`);

function items(d) {
  return d.sections.flatMap((s) => s.items);
}

function item(d, description) {
  return items(d).find((i) => i.description === description);
}

function reviewMailCount() {
  const log = process.env.QA_API_LOG;
  if (!log || !fs.existsSync(log)) return -1;
  return fs.readFileSync(log, 'utf8').split(REVIEW_MAIL_MARKER).length - 1;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function noticeCount(page, text) {
  return page.locator('.notice__text', { hasText: text }).count();
}

async function expectNewNotice(page, text, before, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if ((await noticeCount(page, text)) > before) return;
    await sleep(200);
  }
  throw new Error(`Expected a new notice "${text}" — none appeared within ${timeout} ms.`);
}

async function openAngebot(page, id) {
  await page.goto(`${BASE}/angebote/${id}`);
  await page.locator('h1.rt-display').waitFor({ state: 'visible', timeout: 20000 });
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

async function visibleCount(scope, name) {
  return button(scope, name).count();
}

function openDialog(page) {
  return page.locator('dialog[open]').last();
}

async function waitDialogClosed(page, timeout = 10000) {
  await page.locator('dialog[open]').first().waitFor({ state: 'detached', timeout }).catch(async () => {
    const still = await page.locator('dialog[open]').count();
    if (still > 0) throw new Error('A dialog stayed open.');
  });
}

function sectionArticle(page, title) {
  return page.locator('article.section', { has: page.locator('h3', { hasText: title }) });
}

function row(page, description) {
  return page.locator('tr', { has: page.locator('.rt-table__primary', { hasText: description }) });
}

async function clickAndNotice(page, locator, notice) {
  const before = await noticeCount(page, notice);
  await locator.click();
  await expectNewNotice(page, notice, before);
}

async function confirmDialog(page, expectedTitle) {
  const dialog = openDialog(page);
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  const text = await dialog.innerText();
  assert(text.includes(expectedTitle), `Confirmation dialog shows "${text.slice(0, 200)}", expected title "${expectedTitle}".`);
  return { dialog, text };
}

async function fillItemDialog(page, { description, quantity, unit, price, vat }) {
  const dialog = openDialog(page);
  if (description !== undefined) await dialog.locator('#item-description').fill(description);
  if (quantity !== undefined) await dialog.locator('#item-quantity').fill(String(quantity));
  if (unit !== undefined) await dialog.locator('#item-unit').selectOption(unit);
  if (price !== undefined) await dialog.locator('#item-price').fill(String(price));
  if (vat !== undefined) await dialog.locator('#item-vat').selectOption(vat);
  return dialog;
}

async function uiTotalsMatchApi(page, d) {
  const net = norm(await page.locator('.summary__row', { hasText: 'Nettosumme' }).first().locator('dd').innerText().catch(() => ''));
  const gross = norm(await page.locator('.summary__row--total dd').innerText());
  const lineSum = Math.round(items(d).reduce((s, i) => s + i.lineTotal, 0) * 100) / 100;
  assert(gross === eur(d.grossTotal), `UI gross ${gross} differs from the API's ${eur(d.grossTotal)}.`);
  assert(Math.abs(lineSum - d.netTotal) < 0.005, `Stored netTotal ${d.netTotal} differs from the sum of line totals ${lineSum}.`);
  return { gross, net, lineSum };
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
    results.push({ case: number, title, status: 'FAIL', tested, actual: String(error?.message ?? error), evidence, seconds: Math.round((Date.now() - started) / 1000) });
    console.log(`Case ${number}: FAIL — ${title}: ${error?.message ?? error}`);
  }
}

function writeResults() {
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
}

function markNotRun(reason) {
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]) {
    if (!results.some((r) => r.case === n)) {
      results.push({ case: n, title: '(not run)', status: 'NOT RUN', tested: '', actual: reason, evidence: [] });
    }
  }
}

// ---- run ----------------------------------------------------------------------------------------

const browser = await chromium.launch({ channel: 'chrome', headless: true });
console.log(`Browser: ${browser.version()} (installed Chrome via channel 'chrome').`);
const contexts = {};

try {
  // Gate 7: the login page loads in a real browser.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'de-DE' });
    const page = await context.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.locator('input[type=email]').waitFor({ state: 'visible', timeout: 30000 });
    await page.locator('input[type=password]').waitFor({ state: 'visible', timeout: 5000 });
    await shot(page, 'gate7-login-page');
    await context.close();
    console.log('GATE 7 PASSED: the login page loads in Chrome.');
  }

  // Seed through the real API (via the Dashboard's proxy), as earlier HTTP QA did.
  const admin = await login(ACCOUNTS.admin);
  const ins1 = await login(ACCOUNTS.ins1);
  const ins2 = await login(ACCOUNTS.ins2);
  const staff = await apiOk(admin.token, 'GET', '/api/v1/users?role=Inspector');
  const ins1Id = staff.find((s) => s.name === ACCOUNTS.ins1.name)?.id;
  const ins2Id = staff.find((s) => s.name === ACCOUNTS.ins2.name)?.id;
  assert(ins1Id === ins1.userId && ins2Id === ins2.userId, 'Inspector ids from /users do not match the logins.');
  ctx.adminId = admin.userId;
  ctx.ins1Id = ins1Id;
  ctx.ins2Id = ins2Id;

  const catalog = await apiOk(admin.token, 'POST', '/api/v1/catalog-items', {
    title: 'QA Katalog Fliesen', defaultUnitCode: 'm2', suggestedUnitPrice: 45.5, defaultSpecification: 'Feinsteinzeug 60x60',
  });
  ctx.catalogId = catalog.id;

  for (let k = 1; k <= 5; k++) {
    const owner = k === 4 ? { ...ins2, id: ins2Id } : { ...ins1, id: ins1Id };
    const lead = await apiOk(admin.token, 'POST', '/api/v1/leads/manual', {
      name: `QA Kunde ${k}`, phone: `+49 000 100${k}`, email: `qa-kunde-${k}@renotrack.test`,
      source: 'Phone', address: 'Teststraße 1, 00000 Teststadt', notes: null,
    });
    const inspection = await apiOk(admin.token, 'POST', `/api/v1/leads/${lead.id}/inspections`, {
      scheduledAt: new Date(Date.now() + 86400000).toISOString(), inspectorId: owner.id,
    });
    await apiOk(owner.token, 'POST', `/api/v1/inspections/${inspection.id}/complete`, {});
    ctx[`l${k}`] = lead.id;
    if (k <= 4) {
      const angebot = await apiOk(owner.token, 'POST', `/api/v1/leads/${lead.id}/angebote`, { inspectionId: inspection.id });
      let d = await detail(owner.token, angebot.id);
      const section = await apiOk(owner.token, 'POST', `/api/v1/angebote/${angebot.id}/sections`, {
        title: 'Badezimmer', sortOrder: 1, expectedVersion: d.version,
      });
      d = await detail(owner.token, angebot.id);
      await apiOk(owner.token, 'POST', `/api/v1/angebote/${angebot.id}/items`, {
        sectionId: section.id, catalogItemId: null, description: `QA Wandfliesen A${k}`, specification: null,
        unitCode: 'm2', quantity: 10, unitPrice: 50, vatRate: 'Standard', expectedVersion: d.version,
      });
      ctx[`a${k}`] = angebot.id;
    }
  }
  // A2 → ChangesRequested (Inspector submits, Admin requests changes).
  let d2 = await detail(ins1.token, ctx.a2);
  await apiOk(ins1.token, 'POST', `/api/v1/angebote/${ctx.a2}/submit-for-review`, { expectedVersion: d2.version });
  d2 = await detail(admin.token, ctx.a2);
  await apiOk(admin.token, 'POST', `/api/v1/angebote/${ctx.a2}/request-changes`, { comment: 'Bitte Menge prüfen.', expectedVersion: d2.version });
  assert((await detail(admin.token, ctx.a2)).status === 'ChangesRequested', 'A2 did not reach ChangesRequested.');
  fs.writeFileSync(path.join(OUT, 'context.json'), JSON.stringify(ctx, null, 2));
  console.log('Seed complete: 5 Leads, 4 Angebote (A1-A3 Inspector 1, A4 Inspector 2), A2 in ChangesRequested, 1 Catalog item.');

  // Log every role in through the real login page, THEN start tracing (no credential in any trace).
  for (const role of ['admin', 'ins1', 'ins2']) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'de-DE' });
    const page = await context.newPage();
    await page.goto(`${BASE}/anmelden`);
    await page.locator('input[type=email]').fill(ACCOUNTS[role].email);
    await page.locator('input[type=password]').fill(ACCOUNTS[role].pw);
    await page.locator('button[type=submit]').click();
    await page.waitForURL((u) => !u.pathname.startsWith('/anmelden'), { timeout: 30000 });
    await context.tracing.start({ screenshots: true, snapshots: true, title: `finding-a-${role}` });
    contexts[role] = context;
    pages[role] = page;
  }
  const A = pages.admin;
  const I1 = pages.ins1;
  const I2 = pages.ins2;

  // ---- Case 1 ---------------------------------------------------------------------------------
  await runCase(1, 'Admin edits an Inspector-owned Draft (sections, lines, Catalog picker, edit, remove); totals from the server',
    'A1 (Draft, Inspector 1): add section, add manual line, add Catalog line via picker, edit a line, remove a line, add+remove a section; compare UI totals with the API',
    async (ev) => {
      await openAngebot(A, ctx.a1);
      ev.push(await shot(A, 'case-01-a1-draft-admin-before'));
      assert(await visibleCount(A, DE.addSection) === 1, 'Admin is not offered "Abschnitt hinzufügen" on a Draft.');

      await button(A, DE.addSection).click();
      await openDialog(A).locator('#section-title').fill('QA Admin Abschnitt');
      await clickAndNotice(A, button(openDialog(A), DE.save), DE.sectionAdded);
      await sectionArticle(A, 'QA Admin Abschnitt').waitFor({ timeout: 10000 });

      await button(sectionArticle(A, 'QA Admin Abschnitt'), DE.addItem).click();
      const dialog = await fillItemDialog(A, { description: 'QA Admin Leistung', quantity: 2, unit: 'Stk', price: 100, vat: 'Standard' });
      await clickAndNotice(A, button(dialog, DE.save), DE.itemAdded);
      await row(A, 'QA Admin Leistung').waitFor({ timeout: 10000 });

      await button(sectionArticle(A, 'QA Admin Abschnitt'), DE.addItem).click();
      await button(openDialog(A), DE.fromCatalogAction).click();
      const picker = openDialog(A);
      await picker.locator('#catalog-search').fill('QA Katalog');
      await picker.locator('button.result', { hasText: 'QA Katalog Fliesen' }).click({ timeout: 15000 });
      const itemDialog = openDialog(A);
      await itemDialog.getByText(DE.linkedToCatalog).waitFor({ timeout: 10000 });
      await fillItemDialog(A, { quantity: 3 });
      ev.push(await shot(A, 'case-01-catalog-line-dialog'));
      await clickAndNotice(A, button(itemDialog, DE.save), DE.itemAdded);
      await row(A, 'QA Katalog Fliesen').waitFor({ timeout: 10000 });

      await button(row(A, 'QA Admin Leistung'), DE.edit).click();
      const editDialog = await fillItemDialog(A, { quantity: 4 });
      await clickAndNotice(A, button(editDialog, DE.save), DE.itemUpdated);

      await clickAndNotice(A, button(row(A, 'QA Katalog Fliesen'), DE.remove), DE.itemRemoved);
      await row(A, 'QA Katalog Fliesen').waitFor({ state: 'detached', timeout: 10000 });

      await button(A, DE.addSection).click();
      await openDialog(A).locator('#section-title').fill('QA Temporär');
      await clickAndNotice(A, button(openDialog(A), DE.save), DE.sectionAdded);
      await clickAndNotice(A, button(sectionArticle(A, 'QA Temporär'), DE.removeSection), DE.sectionRemoved);
      await sectionArticle(A, 'QA Temporär').waitFor({ state: 'detached', timeout: 10000 });

      const d = await detail(admin.token, ctx.a1);
      const manual = item(d, 'QA Admin Leistung');
      assert(manual && manual.quantity === 4 && manual.unitPrice === 100, `Manual line on the server: ${JSON.stringify(manual)}`);
      assert(!item(d, 'QA Katalog Fliesen'), 'The removed Catalog line is still on the server.');
      assert(d.sections.length === 2 && !d.sections.some((s) => s.title === 'QA Temporär'), `Sections on the server: ${d.sections.map((s) => s.title).join(', ')}`);
      assert(d.status === 'Draft', `Status is ${d.status}, expected Draft.`);
      assert(d.createdByInspectorId === ctx.ins1Id, 'Authorship moved away from Inspector 1.');
      const totals = await uiTotalsMatchApi(A, d);
      ev.push(await shot(A, 'case-01-a1-after-admin-edits'));
      return `Section added/removed, manual line added and edited to qty 4, Catalog line added via picker (linked) then removed. Server: ${d.sections.length} sections, status Draft, author unchanged. UI gross ${totals.gross} = API gross; stored net ${d.netTotal} = sum of lines ${totals.lineSum}.`;
    });

  // ---- Case 2 ---------------------------------------------------------------------------------
  await runCase(2, 'Admin edits an Angebot in ChangesRequested; it becomes Draft',
    'A2 (ChangesRequested): Admin corrects a line; read status and line back from the API',
    async (ev) => {
      assert((await detail(admin.token, ctx.a2)).status === 'ChangesRequested', 'A2 is not in ChangesRequested before the case.');
      await openAngebot(A, ctx.a2);
      ev.push(await shot(A, 'case-02-a2-changes-requested-admin'));
      assert(await visibleCount(A, DE.addSection) === 1, 'Admin is not offered editing on ChangesRequested.');
      await button(row(A, 'QA Wandfliesen A2'), DE.edit).click();
      const dialog = await fillItemDialog(A, { quantity: 12 });
      await clickAndNotice(A, button(dialog, DE.save), DE.itemUpdated);
      const d = await detail(admin.token, ctx.a2);
      assert(item(d, 'QA Wandfliesen A2')?.quantity === 12, 'The correction did not reach the server.');
      assert(d.status === 'Draft', `Status after the Admin edit is ${d.status}, expected Draft.`);
      await uiTotalsMatchApi(A, d);
      ev.push(await shot(A, 'case-02-a2-after-admin-edit'));
      return `Line corrected to qty 12; status ChangesRequested -> Draft; totals match.`;
    });

  // ---- Case 3 ---------------------------------------------------------------------------------
  await runCase(3, 'Admin submits; the confirmation names the author; no review email',
    'A1: click submit as Admin, read the dialog, confirm; count review-notification calls in the API log before/after',
    async (ev) => {
      await openAngebot(A, ctx.a1);
      const mailBefore = reviewMailCount();
      assert(mailBefore >= 1, `API log not readable or seed submission not logged (count ${mailBefore}).`);
      await button(A, DE.submit).click();
      const { dialog, text } = await confirmDialog(A, DE.submitTitle);
      assert(text.includes(ACCOUNTS.ins1.name), `Dialog does not name the author "${ACCOUNTS.ins1.name}": ${text}`);
      assert(text.includes(DE.submitByAdminNoMail), `Dialog does not say no notification is sent: ${text}`);
      ev.push(await shot(A, 'case-03-admin-submit-confirm'));
      await clickAndNotice(A, button(dialog, DE.confirm), DE.submitted);
      await sleep(3000);
      const mailAfter = reviewMailCount();
      const d = await detail(admin.token, ctx.a1);
      assert(d.status === 'InReview', `Status is ${d.status}, expected InReview.`);
      assert(mailAfter === mailBefore, `Review-notification calls went from ${mailBefore} to ${mailAfter}; an Admin submit must send none.`);
      ev.push(await shot(A, 'case-03-a1-in-review'));
      return `Dialog names "${ACCOUNTS.ins1.name}" and states no notification; status InReview; review-notification calls in API log ${mailBefore} -> ${mailAfter} (unchanged).`;
    });

  // ---- Case 4 ---------------------------------------------------------------------------------
  await runCase(4, 'InReview: no editing; Admin "Zur Korrektur zurückholen" returns it to Draft, then editable',
    'A1 in InReview as Admin: check no edit controls, use return for correction, then edit a line',
    async (ev) => {
      await openAngebot(A, ctx.a1);
      for (const name of [DE.addSection, DE.addItem, DE.edit, DE.remove, DE.removeSection]) {
        assert(await visibleCount(A, name) === 0, `"${name}" is offered while InReview.`);
      }
      assert(await visibleCount(A, DE.returnForCorrection) === 1, 'Admin is not offered "Zur Korrektur zurückholen".');
      ev.push(await shot(A, 'case-04-a1-in-review-admin-controls'));
      await button(A, DE.returnForCorrection).click();
      const { dialog, text } = await confirmDialog(A, DE.returnTitle);
      assert(text.includes(ACCOUNTS.ins1.name), `Return dialog does not name the author: ${text}`);
      ev.push(await shot(A, 'case-04-return-confirm'));
      await clickAndNotice(A, button(dialog, DE.confirm), DE.returnedForCorrection);
      let d = await detail(admin.token, ctx.a1);
      assert(d.status === 'Draft', `Status after return is ${d.status}, expected Draft.`);
      await button(A, DE.addSection).waitFor({ timeout: 10000 });
      await button(row(A, 'QA Admin Leistung'), DE.edit).click();
      const editDialog = await fillItemDialog(A, { price: 110 });
      await clickAndNotice(A, button(editDialog, DE.save), DE.itemUpdated);
      d = await detail(admin.token, ctx.a1);
      assert(item(d, 'QA Admin Leistung')?.unitPrice === 110, 'Edit after return did not reach the server.');
      ev.push(await shot(A, 'case-04-a1-corrected-after-return'));
      return 'InReview showed no edit controls; return for correction -> Draft; a line was then corrected to 110 EUR.';
    });

  // ---- Case 5 ---------------------------------------------------------------------------------
  await runCase(5, 'Re-approval: the correcting Admin submits and approves (self-approval allowed)',
    'A1: submit and approve as the same Admin through the UI',
    async (ev) => {
      await openAngebot(A, ctx.a1);
      await button(A, DE.submit).click();
      let c = await confirmDialog(A, DE.submitTitle);
      await clickAndNotice(A, button(c.dialog, DE.confirm), DE.submitted);
      await button(A, DE.approve).waitFor({ timeout: 10000 });
      await button(A, DE.approve).click();
      c = await confirmDialog(A, DE.approveTitle);
      ev.push(await shot(A, 'case-05-approve-confirm'));
      await clickAndNotice(A, button(c.dialog, DE.confirm), DE.approved);
      const d = await detail(admin.token, ctx.a1);
      assert(d.status === 'ApprovedInternally', `Status is ${d.status}, expected ApprovedInternally.`);
      if ('reviewedByAdminId' in d) assert(d.reviewedByAdminId === ctx.adminId, `reviewedByAdminId is ${d.reviewedByAdminId}.`);
      ev.push(await shot(A, 'case-05-a1-approved'));
      return `Submitted and approved by the same Admin; status ApprovedInternally${'reviewedByAdminId' in d ? `, reviewedByAdminId=${d.reviewedByAdminId}` : ''}.`;
    });

  // ---- Case 6 ---------------------------------------------------------------------------------
  await runCase(6, 'ApprovedInternally and later stay immutable for the Admin',
    'A1 (ApprovedInternally) as Admin: no edit, submit or return controls',
    async (ev) => {
      await openAngebot(A, ctx.a1);
      for (const name of [DE.addSection, DE.addItem, DE.edit, DE.remove, DE.removeSection, DE.submit, DE.returnForCorrection]) {
        assert(await visibleCount(A, name) === 0, `"${name}" is offered on an ApprovedInternally Angebot.`);
      }
      ev.push(await shot(A, 'case-06-a1-approved-no-edit'));
      return 'No add/edit/remove/submit/return control on ApprovedInternally.';
    });

  // ---- Case 7 ---------------------------------------------------------------------------------
  await runCase(7, 'Admin non-goals: no create, duplicate or save-as-Catalog (UI and API)',
    'A3 and Lead 5 as Admin (UI), with Inspector 1 as control; the three endpoints called as Admin',
    async (ev) => {
      await openAngebot(A, ctx.a3);
      assert(await visibleCount(A, DE.duplicate) === 0, 'Admin is offered "Als Vorlage verwenden".');
      assert(await visibleCount(A, DE.saveToCatalog) === 0, 'Admin is offered "In Katalog übernehmen".');
      ev.push(await shot(A, 'case-07-a3-admin-no-duplicate-no-save'));
      await A.goto(`${BASE}/leads/${ctx.l5}`);
      await A.getByText('QA Kunde 5').first().waitFor({ timeout: 20000 });
      await sleep(1000);
      assert(await visibleCount(A, DE.createAngebot) === 0, 'Admin is offered "Angebot erstellen".');
      ev.push(await shot(A, 'case-07-lead5-admin-no-create'));

      // Control: the same controls exist for the Inspector, so the absence above is meaningful.
      await openAngebot(I1, ctx.a3);
      assert(await visibleCount(I1, DE.duplicate) === 1, 'Control failed: Inspector 1 does not see "Als Vorlage verwenden".');
      assert(await visibleCount(I1, DE.saveToCatalog) >= 1, 'Control failed: Inspector 1 does not see "In Katalog übernehmen".');
      await I1.goto(`${BASE}/leads/${ctx.l5}`);
      await button(I1, DE.createAngebot).waitFor({ timeout: 20000 });
      ev.push(await shot(I1, 'case-07-lead5-inspector-control-create'));

      const d3 = await detail(admin.token, ctx.a3);
      const create = await api(admin.token, 'POST', `/api/v1/leads/${ctx.l5}/angebote`, { inspectionId: null });
      const dup = await api(admin.token, 'POST', `/api/v1/angebote/${ctx.a3}/duplicate`, { targetLeadId: ctx.l5 });
      const save = await api(admin.token, 'POST', `/api/v1/angebot-items/${items(d3)[0].id}/save-as-catalog-item`, {});
      assert(create.status === 403 && dup.status === 403 && save.status === 403, `Admin API calls returned create=${create.status}, duplicate=${dup.status}, save-as-catalog=${save.status}; expected 403 each.`);
      return 'UI: no duplicate/save-as-Catalog/create for Admin, all present for Inspector 1 (control). API as Admin: create 403, duplicate 403, save-as-Catalog 403.';
    });

  // ---- Case 8 ---------------------------------------------------------------------------------
  await runCase(8, 'Concurrency: a stale write is refused with one generic 409, the dialog closes and the page re-reads',
    'A3 open as Admin (tab 1) and Inspector 1 (tab 2); Admin saves a line; the stale Inspector tab saves the same line',
    async (ev) => {
      await openAngebot(A, ctx.a3);
      await openAngebot(I1, ctx.a3);
      const before = await detail(admin.token, ctx.a3);

      await button(row(A, 'QA Wandfliesen A3'), DE.edit).click();
      const adminDialog = await fillItemDialog(A, { quantity: 7 });
      await clickAndNotice(A, button(adminDialog, DE.save), DE.itemUpdated);

      await button(row(I1, 'QA Wandfliesen A3'), DE.edit).click();
      const staleDialog = await fillItemDialog(I1, { quantity: 9 });
      ev.push(await shot(I1, 'case-08-stale-tab-before-save'));
      const conflictBefore = await noticeCount(I1, DE.conflictReloaded);
      const responsePromise = I1.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes(`/api/v1/angebote/${ctx.a3}/items/`), { timeout: 15000 });
      await button(staleDialog, DE.save).click();
      const response = await responsePromise;
      const body = await response.text();
      await expectNewNotice(I1, DE.conflictReloaded, conflictBefore);
      await waitDialogClosed(I1);
      await I1.waitForTimeout(1500);
      const qtyCell = norm(await row(I1, 'QA Wandfliesen A3').locator('td').nth(1).innerText());
      ev.push(await shot(I1, 'case-08-stale-tab-after-409'));

      assert(response.status() === 409, `Stale write returned ${response.status()}, expected 409.`);
      const problem = JSON.parse(body);
      assert(!String(problem.instance ?? '').includes(`/${ctx.a3}/`), `ProblemDetails instance names the Angebot id: ${problem.instance}`);
      assert(!/\b(Draft|InReview|Version|version \d)/.test(String(problem.detail ?? '')), `ProblemDetails detail names state or version: ${problem.detail}`);
      assert(qtyCell === '7', `Stale tab shows quantity ${qtyCell} after the re-read, expected 7.`);
      const after = await detail(admin.token, ctx.a3);
      assert(item(after, 'QA Wandfliesen A3').quantity === 7, 'The stale write changed the server.');
      assert(after.version === before.version + 1, `Version moved ${before.version} -> ${after.version}; expected exactly one increment.`);
      await uiTotalsMatchApi(I1, after);
      return `Admin save 200; stale Inspector save 409 with detail "${problem.detail}" and instance "${problem.instance}" (no id); conflict notice shown, dialog closed, tab re-read (qty 7); server qty 7, version +1, totals consistent.`;
    });

  // ---- Case 9 ---------------------------------------------------------------------------------
  await runCase(9, 'Inspector edits and submits their own Angebot as before; the review email is sent',
    'A3 as Inspector 1: add a line, submit; count review-notification calls before/after (control for case 3)',
    async (ev) => {
      await openAngebot(I1, ctx.a3);
      await button(sectionArticle(I1, 'Badezimmer'), DE.addItem).click();
      const dialog = await fillItemDialog(I1, { description: 'QA Inspector Leistung', quantity: 1, unit: 'pauschal', price: 250, vat: 'Reduced' });
      await clickAndNotice(I1, button(dialog, DE.save), DE.itemAdded);
      const mailBefore = reviewMailCount();
      await button(I1, DE.submit).click();
      const c = await confirmDialog(I1, DE.submitTitle);
      assert(c.text.includes(DE.submitByInspectorBody), `Inspector submit dialog text: ${c.text}`);
      ev.push(await shot(I1, 'case-09-inspector-submit-confirm'));
      await clickAndNotice(I1, button(c.dialog, DE.confirm), DE.submitted);
      await sleep(3000);
      const mailAfter = reviewMailCount();
      const d = await detail(ins1.token, ctx.a3);
      assert(d.status === 'InReview', `Status is ${d.status}, expected InReview.`);
      assert(item(d, 'QA Inspector Leistung'), 'Inspector line missing on the server.');
      assert(mailAfter === mailBefore + 1, `Review-notification calls went from ${mailBefore} to ${mailAfter}; an Inspector submit must send exactly one.`);
      ev.push(await shot(I1, 'case-09-a3-in-review-inspector'));
      return `Inspector added a line and submitted (standard dialog); status InReview; review-notification calls ${mailBefore} -> ${mailAfter}.`;
    });

  // ---- Case 10 --------------------------------------------------------------------------------
  await runCase(10, 'Inspector is not offered "Zur Korrektur zurückholen" and the API refuses it',
    'A3 (InReview) as Inspector 1: UI controls, then POST return-for-correction as Inspector',
    async (ev) => {
      await openAngebot(I1, ctx.a3);
      for (const name of [DE.returnForCorrection, DE.approve, DE.requestChanges, DE.addSection, DE.edit]) {
        assert(await visibleCount(I1, name) === 0, `Inspector is offered "${name}" while InReview.`);
      }
      await I1.getByText(DE.inReviewHint).waitFor({ timeout: 5000 });
      ev.push(await shot(I1, 'case-10-a3-in-review-inspector-controls'));
      const d = await detail(ins1.token, ctx.a3);
      const r = await api(ins1.token, 'POST', `/api/v1/angebote/${ctx.a3}/return-for-correction`, { expectedVersion: d.version });
      assert(r.status === 403, `Inspector return-for-correction returned ${r.status}, expected 403.`);
      assert((await detail(admin.token, ctx.a3)).status === 'InReview', 'Status changed after a refused call.');
      return `No return/approve/request-changes/edit controls for the Inspector; review hint shown; API returned 403${r.text ? '' : ' with an empty body'}; status still InReview.`;
    });

  // ---- Case 11 --------------------------------------------------------------------------------
  await runCase(11, "Inspector cannot read or edit another Inspector's Angebot",
    'A4 (Draft, Inspector 2) opened by Inspector 1 in the UI; section add and line edit called as Inspector 1; Inspector 2 as control',
    async (ev) => {
      const responsePromise = I1.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/v1/angebote/${ctx.a4}`, { timeout: 15000 });
      await I1.goto(`${BASE}/angebote/${ctx.a4}`);
      const read = await responsePromise;
      await I1.locator('[role=alert]').first().waitFor({ timeout: 15000 });
      assert(await visibleCount(I1, DE.addSection) === 0, 'Inspector 1 is offered editing on Inspector 2\'s Angebot.');
      assert(await I1.locator('h1.rt-display').count() === 0, 'Inspector 1 sees the document of Inspector 2.');
      ev.push(await shot(I1, 'case-11-a4-inspector1-refused'));

      const d4 = await detail(ins2.token, ctx.a4);
      const addSection = await api(ins1.token, 'POST', `/api/v1/angebote/${ctx.a4}/sections`, { title: 'Fremd', sortOrder: 9, expectedVersion: d4.version });
      const firstItem = items(d4)[0];
      const updateItem = await api(ins1.token, 'PUT', `/api/v1/angebote/${ctx.a4}/items/${firstItem.id}`, {
        description: 'Fremd', specification: null, unitCode: 'm2', quantity: 1, unitPrice: 1, vatRate: 'Standard', expectedVersion: d4.version,
      });
      assert(read.status() === 403, `Inspector 1 GET A4 returned ${read.status()}, expected 403.`);
      assert(addSection.status === 403 && updateItem.status === 403, `Inspector 1 writes on A4: add section ${addSection.status}, update line ${updateItem.status}; expected 403.`);
      const after = await detail(ins2.token, ctx.a4);
      assert(after.version === d4.version, 'A4 changed after refused writes.');

      await openAngebot(I2, ctx.a4);
      assert(await visibleCount(I2, DE.addSection) === 1, 'Control failed: Inspector 2 cannot edit their own Angebot.');
      ev.push(await shot(I2, 'case-11-a4-inspector2-control'));
      return `UI: Inspector 1 gets the error state (GET ${read.status()}), no document, no edit control. API as Inspector 1: add section ${addSection.status}, update line ${updateItem.status}; A4 unchanged. Control: Inspector 2 can edit A4.`;
    });

  // ---- Case 13 --------------------------------------------------------------------------------
  await runCase(13, 'German/English, keyboard focus on the new button, 375 px without horizontal overflow',
    'A3 (InReview) as Admin: switch to EN and back, Tab to "Zur Korrektur zurückholen" with a visible focus ring, 375x812 viewport on A3 and A1',
    async (ev) => {
      await openAngebot(A, ctx.a3);
      await button(A, 'EN').click();
      await button(A, EN_RETURN).waitFor({ timeout: 10000 });
      ev.push(await shot(A, 'case-13-a3-english'));
      await button(A, 'DE').click();
      await button(A, DE.returnForCorrection).waitFor({ timeout: 10000 });

      await A.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
      let focused = '';
      for (let i = 0; i < 120 && focused !== DE.returnForCorrection; i++) {
        await A.keyboard.press('Tab');
        focused = await A.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
      }
      assert(focused === DE.returnForCorrection, 'Tab never reached "Zur Korrektur zurückholen".');
      const ring = await A.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { focusVisible: el.matches(':focus-visible'), outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, boxShadow: s.boxShadow };
      });
      ev.push(await shot(A, 'case-13-keyboard-focus-return-button'));
      assert(ring.focusVisible, 'The focused button does not match :focus-visible.');
      assert((ring.outlineStyle !== 'none' && ring.outlineWidth !== '0px') || ring.boxShadow !== 'none', `No visible focus indicator: ${JSON.stringify(ring)}`);

      await A.setViewportSize({ width: 375, height: 812 });
      const overflow = {};
      for (const [label, id] of [['A3', ctx.a3], ['A1', ctx.a1]]) {
        await openAngebot(A, id);
        overflow[label] = await A.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ev.push(await shot(A, `case-13-${label.toLowerCase()}-375px`));
      }
      await A.setViewportSize({ width: 1366, height: 900 });
      assert(overflow.A3 <= 0 && overflow.A1 <= 0, `Horizontal overflow at 375 px: ${JSON.stringify(overflow)}`);
      return `EN shows "${EN_RETURN}", DE restores "${DE.returnForCorrection}"; Tab reaches it with focus ring ${JSON.stringify(ring)}; 375 px overflow ${JSON.stringify(overflow)}.`;
    });
} catch (error) {
  console.error(`Run aborted: ${error?.stack ?? error}`);
  markNotRun(`Not run: ${error?.message ?? error}`);
} finally {
  for (const [role, context] of Object.entries(contexts)) {
    try { await context.tracing.stop({ path: path.join(TRACES, `trace-${role}.zip`) }); } catch { /* ignore */ }
  }
  await browser.close();
  results.sort((a, b) => a.case - b.case);
  writeResults();
}

const failed = results.filter((r) => r.status !== 'PASS');
console.log(`Browser cases recorded: ${results.length}; not passing: ${failed.length}.`);
process.exit(failed.length ? 1 : 0);
