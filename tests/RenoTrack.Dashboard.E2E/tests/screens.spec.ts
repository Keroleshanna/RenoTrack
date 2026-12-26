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
      if (address === '/leads') {
        await page.getByRole('button', { name: 'Liste', exact: true }).click();
        await expect(page.locator('.rt-table')).toBeVisible();
        await expectNothingWiderThanTheScreen(page, 'the list of enquiries');
      }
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
      const link = page.getByRole('link', { name, exact: true });
      if (!(await link.isVisible())) {
        await page.getByRole('button', { name: 'Mehr' }).click();
      }
      await link.click();
      await expect(page).toHaveURL(new RegExp(`${address}$`));
      // The sheet has closed, so it does not cover the page it led to.
      await expect(page.locator('.bar__more--open')).toHaveCount(0);
    }
  });
}

test('on a phone the navigation takes one row and covers no action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, INSPECTOR);
  await page.goto(`/angebote/${quote.angebotId}`);

  await expect(page.getByText('Wände streichen')).toBeVisible();

  const bar = await page.locator('.bar__nav').first().boundingBox();
  expect(bar!.height).toBeLessThanOrEqual(70);

  // The last thing on the page can be scrolled clear of the bar.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const last = await page.locator('.workspace').boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual(bar!.y);
});

test('a dialog fits a small phone and its buttons can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signIn(page, INSPECTOR);
  await page.goto(`/angebote/${quote.angebotId}`);
  await page.getByRole('button', { name: 'Leistung hinzufügen' }).click();

  const save = page.getByRole('dialog').getByRole('button', { name: 'Speichern' });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  await expectNothingWiderThanTheScreen(page, 'dialog');
});

test('a long column scrolls by itself, and the board stays about one screen high', async ({ page, request }) => {
  const admin = await Api.as(request, ADMIN);
  for (let i = 0; i < 12; i++) {
    await createLead(admin, uniqueName('Board'));
  }

  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, ADMIN);
  await page.goto('/leads');

  const column = page.locator('.board__column').first();
  await expect(column.locator('.card').nth(11)).toBeAttached();
  const { content, box } = await column.evaluate((e) => ({ content: e.scrollHeight, box: e.clientHeight }));
  expect(content, 'the column has more than it shows').toBeGreaterThan(box);
  expect(box).toBeLessThanOrEqual(768);
});

/** Wide content scrolls inside its own box. The page itself never moves sideways. */
async function expectNothingWiderThanTheScreen(page: Page, where: string): Promise<void> {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content, `${where} scrolls sideways`).toBeLessThanOrEqual(screen);
}
