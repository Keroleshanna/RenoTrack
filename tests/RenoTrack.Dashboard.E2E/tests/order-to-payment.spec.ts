import { expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { confirmInPlace, isoDay, photo, signIn, uniqueName } from '../support';

/** The company's whole business on one page: from a telephone call to a paid invoice. */
test('an enquiry becomes a visit, a quote, a project and a paid invoice', async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = uniqueName('Familie Probe');
  const office = await browser.newPage();
  const site = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await signIn(office, ADMIN);
  await signIn(site, INSPECTOR);

  await test.step('the office takes the call and plans the visit', async () => {
    await office.goto('/leads');
    await office.getByRole('button', { name: 'Neue Anfrage' }).click();
    const form = office.getByRole('dialog');
    await form.getByLabel('Name').fill(customer);
    await form.getByLabel('Telefon').fill('+49 000 200000');
    await form.getByLabel('E-Mail').fill('probe@example.test');
    await form.getByLabel('Adresse').fill('Probeweg 3, 10115 Berlin');
    await form.getByRole('button', { name: 'Anlegen' }).click();
    await expect(office.getByText('Anfrage wurde angelegt.')).toBeVisible();

    await office.getByRole('button', { name: /^Suchen/ }).click();
    await office.getByRole('dialog').getByRole('searchbox').fill(customer);
    await office.getByRole('dialog').getByRole('link', { name: customer }).click();
    await expect(office.getByRole('heading', { level: 1, name: customer })).toBeVisible();

    await office.getByRole('button', { name: 'Besichtigung planen' }).click();
    await office.getByRole('dialog').getByLabel('Termin').fill(`${isoDay(1)}T09:00`);
    await office.getByRole('dialog').getByRole('combobox').selectOption({ label: INSPECTOR.name });
    await office.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
    await expect(office.getByRole('dialog')).toBeHidden();
  });

  await test.step('on site, notes survive the photo upload', async () => {
    await site.goto('/besichtigungen?view=month');
    await site.getByRole('link', { name: customer }).first().click();
    await site.getByRole('textbox', { name: 'Notizen' }).fill('Bad: 12 m² Fliesen');
    await site.locator('input[type=file]').first().setInputFiles(await photo(site));
    await site.getByLabel('Bildunterschrift für Foto 1').fill('Bad vorher');
    await site.getByRole('button', { name: 'Foto hochladen' }).click();
    await expect(site.locator('app-photo-gallery img')).toHaveCount(1);
    await expect(site.getByRole('textbox', { name: 'Notizen' })).toHaveValue('Bad: 12 m² Fliesen');

    // Completing stores what is still in the field.
    await site.getByRole('button', { name: 'Besichtigung abschließen' }).click();
    await site.getByRole('dialog').getByRole('button', { name: 'Bestätigen' }).click();
    await expect(site.getByText('Bad: 12 m² Fliesen')).toBeVisible();
    await expect(site.getByRole('textbox', { name: 'Notizen' })).toBeHidden();
  });

  await test.step('the quote is written and its totals are exact', async () => {
    await site.getByRole('link', { name: 'Anfrage öffnen' }).click();
    await site.getByRole('button', { name: 'Angebot erstellen' }).click();
    await expect(site).toHaveURL(/\/angebote\/\d+$/);

    await site.getByRole('button', { name: 'Abschnitt hinzufügen' }).click();
    await site.getByLabel('Bezeichnung', { exact: true }).fill('Bad');
    await site.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
    await site.getByRole('button', { name: 'Eigene Leistung' }).click();
    const line = site.getByRole('dialog');
    await line.getByLabel('Leistung', { exact: true }).fill('Fliesen verlegen');
    await line.getByLabel('Menge').fill('10');
    await line.getByLabel('Einzelpreis').fill('19.99');
    await line.getByRole('button', { name: 'Speichern' }).click();
    await expect(site.getByRole('dialog')).toBeHidden();

    const totals = site.locator('.sums');
    await expect(totals).toContainText('199,90 €');
    await expect(totals).toContainText('37,98 €');
    await expect(totals).toContainText('237,88 €');

    await confirmInPlace(site, 'Zur Prüfung geben', 'Ja, 237,88 € zur Prüfung geben');
    await expect(site.getByText('Dieses Angebot liegt zur Prüfung')).toBeVisible();
  });

  await test.step('the office approves it, sends it itself and enters the answer', async () => {
    await office.goto(new URL(site.url()).pathname);
    for (const action of ['Freigeben', 'Als versendet markieren', 'Kunde hat zugesagt', 'In Projekt umwandeln']) {
      await office.getByRole('button', { name: action }).click();
      await office.getByRole('dialog').getByRole('button', { name: 'Bestätigen' }).click();
      await expect(office.getByRole('dialog')).toBeHidden();
    }
    await expect(office).toHaveURL(/\/projekte\/\d+$/);
    await expect(office.getByRole('heading', { level: 1, name: customer })).toBeVisible();
  });

  await test.step('the invoice is sent, downloaded and paid, and the balance follows', async () => {
    await office.getByRole('button', { name: 'Rechnung anlegen' }).click();
    const form = office.getByRole('dialog');
    await form.getByLabel('Betrag').fill('100.01');
    await form.getByLabel('Leistungsbeschreibung').fill('1. Abschlag Bad');
    // Without the date of the work the form stays: § 14 UStG wants it, or the word that it is an advance (D167).
    await form.getByRole('button', { name: 'Anlegen' }).click();
    await expect(form).toBeVisible();
    await form.getByLabel('Abschlag: Die Arbeiten sind noch nicht fertig').check();
    await form.getByRole('button', { name: 'Anlegen' }).click();
    await expect(office.getByRole('dialog')).toBeHidden();
    const row = office.locator('app-project-invoices tbody tr');
    await expect(row).toContainText('100,01 €');

    await row.getByRole('button', { name: 'Senden' }).click();
    await office.getByRole('dialog').getByRole('button', { name: 'Per E-Mail senden' }).click();
    const download = office.waitForEvent('download');
    await row.getByRole('button', { name: 'PDF herunterladen' }).click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

    await row.getByRole('button', { name: 'Als bezahlt buchen' }).click();
    await confirmInPlace(office, 'Zahlung ist da', 'Ja, 100,01 € ist da');
    await expect(row).toContainText('Bezahlt');
    // 237,88 − 100,01
    await expect(office.locator('app-project-detail-page')).toContainText('137,87 €');
  });

  await test.step('the enquiry tells the whole story', async () => {
    await office.getByRole('link', { name: 'Anfrage öffnen' }).click();
    const story = office.locator('app-lead-timeline');
    await story.getByRole('button', { name: /^Alle \d+ Einträge anzeigen$/ }).click();
    for (const event of ['Anfrage eingegangen', 'Besichtigung abgeschlossen', 'Angebot freigegeben', 'Projekt angelegt', 'Rechnung bezahlt']) {
      await expect(story).toContainText(event);
    }
  });
});
