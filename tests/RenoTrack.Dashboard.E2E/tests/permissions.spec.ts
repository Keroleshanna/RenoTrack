import { expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { Api, createLead, draftQuote, signIn, uniqueName } from '../support';

test('Bauleitung is offered no money and cannot reach it by address or by request', async ({ page, request }) => {
  await signIn(page, INSPECTOR);
  await page.getByRole('button', { name: /^Menü/ }).click();
  await expect(page.getByRole('link', { name: 'Projekte' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Rechnungen' })).toHaveCount(0);
  // Neither the last station nor the bar with the company's money is drawn for them (§5).
  await expect(page.getByRole('button', { name: /^Baustelle|^Kunde überlegt/ }).or(page.getByRole('heading', { name: 'Baustelle' })).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rechnung' })).toHaveCount(0);
  await expect(page.locator('app-money-bar')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Benutzer' })).toHaveCount(0);

  for (const address of ['/rechnungen', '/benutzer', '/sicherung', '/benachrichtigungen']) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/cockpit$/);
  }

  const inspector = await Api.as(request, INSPECTOR);
  for (const path of ['/invoices', '/invoices/receivables', '/invoices/export?issuedFrom=2026-01-01&issuedTo=2026-12-31', '/users/accounts', '/notification-deliveries']) {
    expect(await inspector.status('GET', path), path).toBe(403);
  }
  expect(await inspector.status('POST', '/leads/manual', { name: 'x', source: 'Phone' })).toBe(403);
});

test('a colleague finds nothing of what is assigned to somebody else', async ({ request }) => {
  const admin = await Api.as(request, ADMIN);
  const owner = await Api.as(request, INSPECTOR);
  const name = uniqueName('Fremder Kunde');
  const { leadId, angebotId } = await draftQuote(admin, owner, name);

  const other = { email: `${uniqueName('kollege').replace(' ', '')}@example.test`, password: 'E2e-First-Pass-1!' };
  await admin.call('POST', '/users/inspectors', { name: 'Clara Kollegin', email: other.email, temporaryPassword: other.password });
  // The account has to choose its own password first (D117); until then everything is refused.
  const fresh = await Api.as(request, other);
  expect(await fresh.status('GET', '/leads')).toBe(403);
  await fresh.call('PUT', '/account/password', { currentPassword: other.password, newPassword: 'E2e-Second-Pass-2!' });
  const colleague = await Api.as(request, { email: other.email, password: 'E2e-Second-Pass-2!' });

  expect(await colleague.status('GET', `/leads/${leadId}`)).toBe(403);
  expect(await colleague.status('GET', `/leads/${leadId}/timeline`)).toBe(403);
  expect(await colleague.status('GET', `/angebote/${angebotId}`)).toBe(403);
  const found = await colleague.call<{ leads: { totalCount: number }; angebote: { totalCount: number }; invoices: unknown }>(
    'GET',
    `/search?searchTerm=${encodeURIComponent(name)}`,
  );
  expect([found.leads.totalCount, found.angebote.totalCount, found.invoices]).toEqual([0, 0, null]);
});

test('two people on one quote: the second is told, sees the new state, and overwrites nothing', async ({ browser, request }) => {
  const admin = await Api.as(request, ADMIN);
  const inspector = await Api.as(request, INSPECTOR);
  const { angebotId } = await draftQuote(admin, inspector, uniqueName('Zu zweit'));

  const office = await browser.newPage();
  const site = await browser.newPage();
  await signIn(office, ADMIN);
  await signIn(site, INSPECTOR);
  await office.goto(`/angebote/${angebotId}`);
  await site.goto(`/angebote/${angebotId}`);

  const rename = async (page: typeof office, title: string) => {
    await page.getByRole('button', { name: /^Abschnitt „.*“ bearbeiten$/ }).click();
    await page.getByRole('button', { name: 'Umbenennen' }).click();
    await page.getByLabel('Bezeichnung', { exact: true }).fill(title);
    await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  };
  await rename(office, 'Büro');
  await rename(site, 'Baustelle');

  await expect(site.getByText('Das Angebot wurde inzwischen geändert')).toBeVisible();
  await expect(site.getByRole('heading', { name: 'Büro' })).toBeVisible();
  await expect(site.getByRole('heading', { name: 'Baustelle' })).toHaveCount(0);
});

test('signing out ends the session in every tab and on the server', async ({ context, page }) => {
  await signIn(page, ADMIN);
  const second = await context.newPage();
  await second.goto('/leads');
  // A new tab takes the session over instead of asking for the password again.
  await expect(second).toHaveURL(/\/leads$/);

  await page.getByRole('button', { name: /^Menü/ }).click();
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/anmelden/);
  await expect(second).toHaveURL(/\/anmelden/);
  await second.goto('/leads');
  await expect(second).toHaveURL(/\/anmelden/);
});

test('an Admin sees every enquiry, and a filter survives the way back', async ({ page, request }) => {
  const admin = await Api.as(request, ADMIN);
  const name = uniqueName('Zurück');
  await createLead(admin, name);
  await signIn(page, ADMIN);

  await page.goto(`/leads?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name }).first().click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('searchbox')).toHaveValue(name);
  await expect(page.getByRole('link', { name }).first()).toBeVisible();
});
