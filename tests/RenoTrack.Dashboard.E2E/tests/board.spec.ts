import { expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { Api, confirmInPlace, createLead, draftQuote, isoDay, signIn, uniqueName, version } from '../support';

test('the office takes one customer along the whole road without leaving the board', async ({ page, request }) => {
  test.setTimeout(120_000);
  const admin = await Api.as(request, ADMIN);
  const inspector = await Api.as(request, INSPECTOR);
  const name = uniqueName('Familie Weg');
  const { angebotId } = await draftQuote(admin, inspector, name);
  await inspector.call('POST', `/angebote/${angebotId}/submit-for-review`, { expectedVersion: await version(inspector, angebotId) });

  await signIn(page, ADMIN);
  const sheet = page.getByRole('dialog');
  // The list of a station holds everybody, however many other tests have put there.
  const open = async (station: string) => {
    await page.getByRole('button', { name: new RegExp(`^${station}: alle \\d+ ansehen$`) }).click();
    await sheet.getByRole('button', { name }).click();
    await expect(sheet.getByRole('heading', { name })).toBeVisible();
  };
  const leaves = () => expect(sheet).toBeHidden();

  await open('Angebot');
  await confirmInPlace(page, 'Per E-Mail senden', `Ja, 237,88 € per E-Mail an ${name}`);
  await leaves();

  await open('Kunde überlegt');
  await confirmInPlace(page, 'Kunde sagt Ja', 'Ja, Kunde nimmt 237,88 € an');
  await leaves();

  await open('Baustelle');
  await confirmInPlace(page, 'Baustelle anlegen', 'Ja, Baustelle über 237,88 € anlegen');
  await leaves();

  await open('Baustelle');
  await sheet.getByRole('button', { name: 'Rest' }).click();
  await sheet.getByLabel('Text auf der Rechnung').fill('Malerarbeiten');
  await sheet.getByLabel('Von').fill('2026-10-01');
  await confirmInPlace(page, 'Per E-Mail senden', `Ja, 237,88 € per E-Mail an ${name}`);
  await leaves();

  await open('Rechnung');
  await confirmInPlace(page, 'Zahlung ist da', 'Ja, 237,88 € ist da');
  await leaves();

  await open('Baustelle');
  await confirmInPlace(page, 'Baustelle ist fertig', 'Ja, Baustelle endgültig abschließen');
  await leaves();
  await expect(page.locator('app-board-mark', { hasText: name })).toHaveCount(0);
  // Paid and finished: the customer is on no station any more, whether drawn or only counted.
  const board = await admin.call<{ stations: { items: { customerName: string }[] }[] }>('GET', '/dashboard/board');
  expect(board.stations.flatMap(({ items }) => items).filter(({ customerName }) => customerName === name)).toEqual([]);
});

test('a visit is arranged on the board, and the way back closes the sheet', async ({ page, request }) => {
  const admin = await Api.as(request, ADMIN);
  const name = uniqueName('Familie Termin');
  const leadId = await createLead(admin, name);
  await signIn(page, ADMIN);
  await page.goto('/cockpit');

  const sheet = page.getByRole('dialog');
  await page.getByRole('button', { name: /^Neu: alle \d+ ansehen$/ }).click();
  await sheet.getByRole('button', { name }).click();
  await expect(sheet.getByRole('heading', { name })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`kunde=lead-${leadId}$`));
  await page.goBack();
  await expect(sheet).toBeHidden();

  // The address alone opens it too, so that it can be sent to a colleague.
  await page.goto(`/cockpit?kunde=lead-${leadId}`);
  await sheet.getByRole('button', { name: INSPECTOR.name }).click();
  await sheet.getByLabel('Anderer Tag').fill(isoDay(8));
  await sheet.getByLabel('Andere Uhrzeit').fill('09:45');
  await sheet.getByRole('button', { name: new RegExp(`^${INSPECTOR.name}, .*09:45$`) }).click();
  await expect(sheet).toBeHidden();

  const visits = await admin.call<{ scheduledAt: string }[]>('GET', `/leads/${leadId}/inspections`);
  expect(visits.map(({ scheduledAt }) => scheduledAt)).toEqual([`${isoDay(8)}T09:45:00`]);
});
