import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { Auth, Role } from '../../core/auth/auth';
import { SEARCH_DELAY_MS } from '../../shared/ui/search-field';
import { AngebotePage } from './angebote-page';
import { InvoicesPage } from './invoices-page';

/**
 * What every list shares (`WorkspacePage`): the address is the one source of the filter, the search and
 * the page, so a Cockpit link, a chip and the back button all show the rows they name.
 */
describe('Workspace lists', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'angebote', component: AngebotePage },
          { path: 'rechnungen', component: InvoicesPage },
        ]),
        { provide: Auth, useValue: { role: signal<Role | null>('admin') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  const host = () => harness.routeNativeElement as HTMLElement;
  const quotes = () => http.expectOne((request) => request.url === '/api/v1/angebote');
  const query = (request: TestRequest) =>
    Object.fromEntries(request.request.params.keys().map((key) => [key, request.request.params.get(key)]));

  const quote = {
    id: 1,
    leadId: 1,
    angebotNumber: 'ANG-1',
    leadName: 'Maria Weber',
    status: 'Sent',
    createdAt: '2026-08-01T08:00:00Z',
    sentAt: '2026-08-01T08:00:00Z',
    decisionAt: null,
    netTotal: 100,
    grossTotal: 119,
    projectId: null,
  };
  const page = (items: readonly object[], totalCount = items.length) => ({ items, page: 1, pageSize: 25, totalCount });

  function chip(label: string): HTMLButtonElement {
    return Array.from(host().querySelectorAll<HTMLButtonElement>('.filters__chip')).find(
      (button) => button.textContent?.trim() === label,
    )!;
  }
  const activeChips = () =>
    Array.from(host().querySelectorAll('.filters__chip--active')).map((element) => element.textContent?.trim());

  it('asks for exactly the quotes a Cockpit link names, and marks that filter', async () => {
    await harness.navigateByUrl('/angebote?awaitingProject=true');

    const request = quotes();
    expect(query(request)).toEqual(jasmine.objectContaining({ awaitingProject: 'true' }));
    expect(request.request.params.has('status')).toBeFalse();
    request.flush(page([quote]));
    harness.detectChanges();

    expect(activeChips()).toEqual(['Zusage ohne Projekt']);
  });

  it('follows the address when the page is already open', async () => {
    await harness.navigateByUrl('/angebote?status=Draft');
    quotes().flush(page([]));

    await harness.navigateByUrl('/angebote?followUpDue=true');

    expect(query(quotes())).toEqual(jasmine.objectContaining({ followUpDue: 'true' }));
  });

  it('writes a chosen filter into the address and starts at the first page', async () => {
    await harness.navigateByUrl('/angebote?status=Sent&page=2');
    quotes().flush(page([quote], 60));
    harness.detectChanges();

    chip('Entwurf').click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/angebote?status=Draft');
    expect(query(quotes())).toEqual(jasmine.objectContaining({ status: 'Draft', page: '1' }));
  });

  it('drops the answer to an earlier choice', async () => {
    await harness.navigateByUrl('/angebote?status=Sent');
    const slow = quotes();

    await harness.navigateByUrl('/angebote?status=Draft');
    expect(slow.cancelled).toBeTrue();
  });

  it('waits for a pause in typing before it searches', fakeAsync(() => {
    void harness.navigateByUrl('/angebote');
    tick();
    quotes().flush(page([quote]));
    harness.detectChanges();

    const field = host().querySelector<HTMLInputElement>('input[type="search"]')!;
    for (const text of ['We', 'Web', 'Weber']) {
      field.value = text;
      field.dispatchEvent(new Event('input'));
      tick(SEARCH_DELAY_MS / 2);
    }
    tick(SEARCH_DELAY_MS);

    expect(query(quotes())).toEqual(jasmine.objectContaining({ searchTerm: 'Weber' }));
  }));

  it('says how long a customer has not answered', async () => {
    await harness.navigateByUrl('/angebote');
    quotes().flush(page([quote]));
    harness.detectChanges();

    expect(host().querySelector('.rt-table__alert')?.textContent).toContain('Tagen');
  });

  describe('Rechnungen', () => {
    const invoices = () => http.expectOne((request) => request.url === '/api/v1/invoices');
    const receivables = () => http.expectOne((request) => request.url === '/api/v1/invoices/receivables');
    const invoice = {
      id: 5,
      projectId: 2,
      invoiceNumber: 'RE-5',
      customerName: 'Maria Weber',
      status: 'Sent',
      issueDate: '2026-07-01T08:00:00Z',
      dueDate: '2026-07-15',
      grossAmount: 100,
    };

    it('shows the server\'s word on what is overdue, not the browser\'s clock', async () => {
      await harness.navigateByUrl('/rechnungen?overdue=true');
      receivables().flush(null, { status: 500, statusText: 'x' });
      const request = invoices();
      expect(query(request)).toEqual(jasmine.objectContaining({ overdue: 'true' }));

      // Long past its due date by any clock, and not marked by the server.
      request.flush(page([{ ...invoice, isOverdue: false }, { ...invoice, id: 6, isOverdue: true }]));
      harness.detectChanges();

      expect(host().querySelectorAll('.rt-table__alert').length).toBe(1);
      expect(host().querySelector('.rt-notice')).withContext('missing figures are said to be missing').not.toBeNull();
    });

    it('keeps drafts out of what customers owe', async () => {
      await harness.navigateByUrl('/rechnungen');
      invoices().flush(page([]));
      receivables().flush({
        year: 2026,
        draftGross: 900,
        draftCount: 1,
        openGross: 30_000,
        openCount: 3,
        overdueGross: 12_000,
        overdueCount: 2,
        issuedGross: 100_000,
        issuedCount: 10,
        paidGross: 70_000,
        voidedGross: 0,
      });
      harness.detectChanges();

      const panel = host().querySelector('app-receivables-panel')!;
      expect(panel.querySelector('.rt-panel__aside-value')?.textContent).toContain('30.000');
      const legend = Array.from(panel.querySelectorAll('.legend__value')).map((element) => element.textContent);
      expect(legend[0]).toContain('18.000');
      expect(legend[1]).toContain('12.000');
      expect(panel.querySelector('.figures')?.textContent).toContain('Entwürfe (1)');
    });
  });
});
