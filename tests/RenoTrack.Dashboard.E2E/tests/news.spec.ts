import { expect, test } from '@playwright/test';

import { ADMIN } from '../accounts';
import { signIn, uniqueName } from '../support';

test('an enquiry from the website shows a number that goes once it was looked at', async ({ page, request }) => {
  const name = uniqueName('Familie Neu');
  const sent = await request.post('/api/v1/leads', {
    data: { name, phone: '+49 000 1', email: 'neu@example.test' },
  });
  expect(sent.ok()).toBe(true);

  // On the station the enquiry stands at and on the menu, right after signing in, at every width.
  await signIn(page, ADMIN);
  const station = page.getByRole('link', { name: /^Neue Anfragen über die Website: [1-9]/ });
  await expect(station).toBeVisible();
  const menu = page.getByRole('button', { name: /^Menü/ });
  await expect(menu.locator('.badge')).toHaveText(/^[1-9]/);
  await page.reload();
  await expect(station).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(menu.locator('.badge')).toBeVisible();

  await station.click();
  const entry = page.locator('app-news-panel a', { hasText: name });
  await expect(entry.getByText('Neu', { exact: true })).toBeVisible();
  await expect(page.locator('.badge')).toHaveCount(0);

  await entry.click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
});
