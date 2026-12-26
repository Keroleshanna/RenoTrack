import { expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { Api, createLead, photo, scheduleVisit, signIn, uniqueName } from '../support';

/** What is scribbled on site is still there at home, and the visit is written from it (D157). */
test('notes and photos taken on site become the record of the visit', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const inspector = await Api.as(request, INSPECTOR);
  const admin = await Api.as(request, ADMIN);
  const leadId = await createLead(admin, uniqueName('Familie Notiz'));
  const visitId = await scheduleVisit(admin, leadId, inspector.userId);

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await signIn(phone, INSPECTOR);

  await test.step('on site, everything is kept without a save button', async () => {
    await phone.goto(`/leads/${leadId}`);
    await phone.getByRole('link', { name: 'Notizbuch öffnen' }).click();
    const notes = phone.getByRole('textbox', { name: 'Notizen' });
    await notes.fill('Bad 2,40 x 3,10');
    await expect(phone.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible();

    // A cellar without reception: the text waits on the phone and is sent once there is a connection.
    await phone.context().setOffline(true);
    await notes.fill('Bad 2,40 x 3,10\nDecke feucht');
    await expect(phone.getByText('Keine Verbindung.')).toBeVisible();
    await phone.context().setOffline(false);
    await expect(phone.getByRole('status').filter({ hasText: 'Gespeichert' })).toBeVisible({ timeout: 20_000 });

    await phone.locator('input[type=file]').first().setInputFiles([await photo(phone, 'a.jpg'), await photo(phone, 'b.jpg')]);
    await expect(phone.locator('app-photo-gallery img')).toHaveCount(2);
    await expect(notes).toHaveValue('Bad 2,40 x 3,10\nDecke feucht');
  });

  await test.step('at home, the visit is written from it', async () => {
    const desk = await browser.newPage();
    await signIn(desk, INSPECTOR);
    await desk.goto(`/besichtigungen/${visitId}`);
    await desk.getByRole('button', { name: 'Aus dem Notizbuch übernehmen' }).click();
    const notebook = desk.getByRole('dialog');
    await notebook.getByRole('button', { name: 'Alle Fotos auswählen' }).click();
    await notebook.getByRole('button', { name: 'Fotos übernehmen (2)' }).click();
    await expect(notebook).toBeHidden();
    await expect(desk.locator('app-photo-gallery img')).toHaveCount(2);

    await desk.getByRole('button', { name: 'Aus dem Notizbuch übernehmen' }).click();
    await notebook.getByRole('button', { name: 'Text in die Notizen übernehmen' }).click();
    await expect(desk.getByRole('textbox', { name: 'Notizen' })).toHaveValue(/Decke feucht/);
  });
});
