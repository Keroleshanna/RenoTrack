import { Page, expect, test } from '@playwright/test';

import { ADMIN, INSPECTOR } from '../accounts';
import { Api, QuoteInProgress, createLead, draftQuote, signIn, uniqueName } from '../support';

const SCREENS = [
  { name: 'small phone', width: 320, height: 640 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'desktop', width: 1920, height: 1080 },
];

let quote: QuoteInProgress;
test.beforeAll(async ({ request }) => {
  // A long name without a place to break it, because real ones exist.
  quote = await draftQuote(
    await Api.as(request, ADMIN),
    await Api.as(request, INSPECTOR),
    uniqueName('Grundstücksverwaltungsgesellschaft Schwarzenberg-Hohenstein'),
  );
});

for (const screen of SCREENS) {
  test(`every page fits a ${screen.name} (${screen.width} px)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(screen);
    await signIn(page, ADMIN);

    for (const address of [
      '/cockpit',
      '/leads',
      `/leads/${quote.leadId}`,
      `/leads/${quote.leadId}/notizen`,
      '/besichtigungen',
      '/angebote',
      `/angebote/${quote.angebotId}`,
      `/cockpit?kunde=angebot-${quote.angebotId}`,
      '/rechnungen',
      '/projekte',
      '/katalog',
      '/benachrichtigungen',
      '/benutzer',
      '/sicherung',
      '/konto/passwort',
    ]) {
      await page.goto(address);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('app-skeleton')).toHaveCount(0);
      await expectNothingWiderThanTheScreen(page, address);
    }
  });

  test(`every workspace can be reached on a ${screen.name} (${screen.width} px)`, async ({ page }) => {
    await page.setViewportSize(screen);
    await signIn(page, ADMIN);

    for (const [name, address] of [
      ['Angebote', '/angebote'],
      ['Rechnungen', '/rechnungen'],
      ['Datensicherung', '/sicherung'],
    ]) {
      const menu = page.locator('#menu');
      await page.getByRole('button', { name: /^Menü/ }).click();
      await menu.getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${address}$`));
      // It has closed, so it does not cover the page it led to.
      await expect(menu).toBeHidden();
    }
  });
}

test('on a phone the header takes one row and leaves with the page, so it covers no action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, INSPECTOR);
  await page.goto(`/angebote/${quote.angebotId}`);
  await expect(page.getByRole('button', { name: 'Wände streichen', exact: true })).toBeVisible();

  const header = page.locator('app-header .header');
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(90);

  // The one step forward is the last thing on the page. Nothing lies on top of it.
  const submit = page.getByRole('button', { name: 'Zur Prüfung geben' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.click({ trial: true });
});

test('a dialog fits a small phone and its buttons can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signIn(page, INSPECTOR);
  await page.goto(`/angebote/${quote.angebotId}`);
  await page.getByRole('button', { name: 'Eigene Leistung' }).click();

  const save = page.getByRole('dialog').getByRole('button', { name: 'Speichern' });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  await expectNothingWiderThanTheScreen(page, 'dialog');
});

test('a station with many customers stays short, and its list shows every one of them', async ({ page, request }) => {
  const admin = await Api.as(request, ADMIN);
  const names = Array.from({ length: 12 }, () => uniqueName('Schlange'));
  for (const name of names) {
    await createLead(admin, name);
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, ADMIN);

  const station = page.locator('app-board-station').first();
  await expect(station.locator('app-board-mark').first()).toBeVisible();
  expect(await station.locator('app-board-mark').count()).toBeLessThanOrEqual(10);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height, 'the board stays about one screen high').toBeLessThanOrEqual(768 * 1.5);

  await station.getByRole('button', { name: /^Neu: alle \d+ ansehen$/ }).click();
  const list = page.getByRole('dialog');
  await expect(list.getByText(names[0], { exact: true })).toBeVisible();
  await expect(list.getByText(names[11], { exact: true })).toBeAttached();
});

/** Wide content scrolls inside its own box. The page itself never moves sideways. */
async function expectNothingWiderThanTheScreen(page: Page, where: string): Promise<void> {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content, `${where} scrolls sideways`).toBeLessThanOrEqual(screen);
}
