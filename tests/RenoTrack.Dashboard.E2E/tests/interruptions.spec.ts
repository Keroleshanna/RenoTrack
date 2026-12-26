import { expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { Api, createLead, draftQuote, photo, scheduleVisit, signIn, uniqueName } from '../support';

/** A cellar has no reception. Nothing typed there may be lost, and nobody may be signed out by it. */
test.describe('when the connection drops', () => {
  test('a form keeps its input and can be sent again', async ({ page, context, request }) => {
    const { angebotId } = await draftQuote(await Api.as(request, ADMIN), await Api.as(request, INSPECTOR), uniqueName('Funkloch'));
    await signIn(page, INSPECTOR);
    await page.goto(`/angebote/${angebotId}`);
    await page.getByRole('button', { name: 'Eigene Leistung' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Leistung', { exact: true }).fill('Decke streichen');
    await dialog.getByLabel('Einzelpreis').fill('5');

    await context.setOffline(true);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(page.getByText('Keine Verbindung zum Server')).toBeVisible();
    await expect(dialog.getByLabel('Leistung', { exact: true })).toHaveValue('Decke streichen');

    await context.setOffline(false);
    await dialog.getByRole('button', { name: 'Speichern' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Decke streichen')).toBeVisible();
  });

  test('a number typed into a quote waits for the connection and is then saved', async ({ page, context, request }) => {
    const inspector = await Api.as(request, INSPECTOR);
    const { angebotId } = await draftQuote(await Api.as(request, ADMIN), inspector, uniqueName('Kellerraum'));
    await signIn(page, INSPECTOR);
    await page.goto(`/angebote/${angebotId}`);
    const quantity = page.getByRole('textbox', { name: 'Menge: Wände streichen' });
    await expect(quantity).toHaveValue('10');

    await context.setOffline(true);
    await quantity.fill('12,5');
    await quantity.press('Enter');
    await expect(page.getByText('Nicht gespeichert').first()).toBeVisible();
    await expect(quantity).toHaveValue('12,5');

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    // 12,5 × 19,99 €, rounded by the server.
    await expect(page.locator('.sums')).toContainText('249,88 €');
    const quote = await inspector.call<{ sections: { items: { quantity: number }[] }[] }>('GET', `/angebote/${angebotId}`);
    expect(quote.sections[0].items[0].quantity).toBe(12.5);
  });

  test('a reload without a server keeps the session', async ({ page, context }) => {
    await signIn(page, INSPECTOR);
    await page.goto('/angebote');
    // Only the API is gone, as when the server restarts: the page itself is still delivered.
    await context.route('**/api/**', (route) => route.abort());
    await page.reload();
    await expect(page).toHaveURL(/\/angebote$/);
    await expect(page.getByRole('heading', { name: 'Keine Verbindung' })).toBeVisible();

    await context.unroute('**/api/**');
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Angebote' })).toBeVisible();
  });

  test('photos that did not arrive wait, and arrive once', async ({ page, context, request }) => {
    const admin = await Api.as(request, ADMIN);
    const inspector = await Api.as(request, INSPECTOR);
    const visitId = await scheduleVisit(admin, await createLead(admin, uniqueName('Keller')), inspector.userId);
    await signIn(page, INSPECTOR);
    await page.goto(`/besichtigungen/${visitId}`);
    await page.locator('input[type=file]').first().setInputFiles([await photo(page, 'a.jpg'), await photo(page, 'b.jpg')]);

    let sent = 0;
    await context.route('**/photos', (route) =>
      route.request().method() === 'POST' && ++sent === 2 ? route.abort() : route.continue(),
    );
    const upload = page.locator('app-photo-upload .rt-button--primary');
    await upload.click();
    await expect(page.locator('app-photo-gallery img')).toHaveCount(1);
    await expect(page.locator('.pending__item')).toHaveCount(1);

    await upload.click();
    await expect(page.locator('app-photo-gallery img')).toHaveCount(2);
    await expect(page.locator('.pending__item')).toHaveCount(0);
  });
});

test('unsaved notes are asked about on leaving and are there again after a reload', async ({ page, request }) => {
  const admin = await Api.as(request, ADMIN);
  const inspector = await Api.as(request, INSPECTOR);
  const visitId = await scheduleVisit(admin, await createLead(admin, uniqueName('Notiz')), inspector.userId);
  await signIn(page, INSPECTOR);
  await page.goto(`/besichtigungen/${visitId}`);
  const notes = page.getByRole('textbox', { name: 'Notizen' });
  await notes.fill('Estrich feucht');

  await page.getByRole('link', { name: 'Anfrage öffnen' }).click();
  await page.getByRole('dialog').locator('.rt-button--primary').click();
  await expect(page).toHaveURL(new RegExp(`/besichtigungen/${visitId}$`));
  await expect(notes).toHaveValue('Estrich feucht');

  page.on('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(notes).toHaveValue('Estrich feucht');
});

test('removing a section says what would be lost', async ({ page, request }) => {
  const { angebotId } = await draftQuote(await Api.as(request, ADMIN), await Api.as(request, INSPECTOR), uniqueName('Versehen'));
  await signIn(page, INSPECTOR);
  await page.goto(`/angebote/${angebotId}`);
  await page.getByRole('button', { name: 'Abschnitt „Malerarbeiten“ bearbeiten' }).click();
  await page.getByRole('button', { name: 'Abschnitt entfernen' }).click();

  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('199,90');
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByText('Wände streichen')).toBeVisible();
});
