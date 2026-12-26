import { expect, test } from '@playwright/test';

import { ADMIN } from '../accounts';
import { signIn, uniqueName } from '../support';

test('an enquiry from the website shows a number that goes once it was looked at', async ({ page, request }) => {
  const name = uniqueName('Familie Neu');
  const sent = await request.post('/api/v1/leads', {
    data: { name, phone: '+49 000 1', email: 'neu@example.test' },
  });
  expect(sent.ok()).toBe(true);

  // Beside the rail on a computer, and on the bell on a phone, right after signing in.
  await signIn(page, ADMIN);
  const banner = page.locator('app-news-banner a');
  await expect(banner).toBeVisible();
  await expect(page.locator('nav .badge:visible')).toHaveText(/^[1-9]/);
  await page.reload();
  await expect(banner).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.bar__bell .badge')).toBeVisible();

  await banner.click();
  const entry = page.locator('app-news-panel a', { hasText: name });
  await expect(entry.getByText('Neu', { exact: true })).toBeVisible();
  await expect(page.locator('.badge')).toHaveCount(0);

  await entry.click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
});
