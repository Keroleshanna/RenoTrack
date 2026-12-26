import { APIRequestContext, Page, expect } from '@playwright/test';

import { Account } from './accounts';

export async function signIn(page: Page, account: Account): Promise<void> {
  await page.goto('/anmelden');
  await page.getByLabel('E-Mail').fill(account.email);
  await page.getByLabel('Passwort').fill(account.password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page).toHaveURL(/\/cockpit$/);
}

type Json = Record<string, unknown>;

/** The API as one account, for setting up what a test is not about. */
export class Api {
  private constructor(
    private readonly request: APIRequestContext,
    private readonly token: string,
    readonly userId: number,
  ) {}

  static async as(request: APIRequestContext, account: Pick<Account, 'email' | 'password'>): Promise<Api> {
    const response = await request.post('/api/v1/auth/login', {
      data: { email: account.email, password: account.password },
    });
    expect(response.status(), 'sign in').toBe(200);
    const session = await response.json();
    return new Api(request, session.accessToken, session.userId);
  }

  /** The bare status, for asking whether something is refused. */
  async status(method: string, path: string, data?: Json): Promise<number> {
    return (await this.send(method, path, data)).status();
  }

  async call<T = Json & { id: number }>(method: string, path: string, data?: Json): Promise<T> {
    const response = await this.send(method, path, data);
    const text = await response.text();
    expect(response.ok(), `${method} ${path}: ${response.status()} ${text.slice(0, 300)}`).toBe(true);
    return (text ? JSON.parse(text) : undefined) as T;
  }

  private send(method: string, path: string, data?: Json) {
    return this.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { authorization: `Bearer ${this.token}` },
    });
  }
}

export interface QuoteInProgress {
  readonly leadId: number;
  readonly angebotId: number;
}

let count = 0;
/** A name no other test uses, so that a search or a list finds exactly one. */
export function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}${count++}`;
}

export async function createLead(admin: Api, name: string): Promise<number> {
  const lead = await admin.call('POST', '/leads/manual', {
    name,
    phone: '+49 000 100000',
    email: 'kunde@example.test',
    address: 'Teststraße 5, 10115 Berlin',
    source: 'Phone',
    notes: null,
  });
  return lead.id;
}

export async function scheduleVisit(admin: Api, leadId: number, inspectorId: number): Promise<number> {
  const visit = await admin.call('POST', `/leads/${leadId}/inspections`, {
    scheduledAt: `${isoDay(1)}T09:00:00`,
    inspectorId,
  });
  return visit.id;
}

/** An enquiry with a finished visit and a draft quote of one line: 10 × 19,99 € at 19 %. */
export async function draftQuote(admin: Api, inspector: Api, name: string): Promise<QuoteInProgress> {
  const leadId = await createLead(admin, name);
  const visitId = await scheduleVisit(admin, leadId, inspector.userId);
  await inspector.call('POST', `/inspections/${visitId}/complete`);
  const angebot = await inspector.call('POST', `/leads/${leadId}/angebote`, { inspectionId: visitId });
  const section = await inspector.call('POST', `/angebote/${angebot.id}/sections`, {
    title: 'Malerarbeiten',
    sortOrder: 1,
    expectedVersion: await version(inspector, angebot.id),
  });
  await inspector.call('POST', `/angebote/${angebot.id}/items`, {
    sectionId: section.id,
    catalogItemId: null,
    description: 'Wände streichen',
    specification: null,
    unitCode: 'm2',
    quantity: 10,
    unitPrice: 19.99,
    vatRate: 'Standard',
    expectedVersion: await version(inspector, angebot.id),
  });
  return { leadId, angebotId: angebot.id };
}

export async function version(api: Api, angebotId: number): Promise<number> {
  return (await api.call<{ version: number }>('GET', `/angebote/${angebotId}`)).version;
}

/** Today plus `days` in the company's time zone, as `yyyy-MM-dd`. */
export function isoDay(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

/** A real JPEG, drawn by the browser: the server looks at the bytes, not at the name. */
export async function photo(page: Page, name = 'bad.jpg') {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#7799bb';
    pen.fillRect(0, 0, 320, 240);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

/** Presses a button that asks in place, reads its question and presses it again (D162). */
export async function confirmInPlace(page: Page, label: string, question: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  const armed = page.getByRole('button', { name: question, exact: true });
  await expect(armed).toBeVisible();
  // It does not take a double click for an answer.
  await page.waitForTimeout(450);
  await armed.click();
}
