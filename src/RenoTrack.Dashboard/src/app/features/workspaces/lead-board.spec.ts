import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../../core/auth/auth';
import { LeadsPage } from './leads-page';

/**
 * The Leads board (redesign A): one column per status, one card per enquiry, read-only. A new
 * enquiry left without a visit for two days or more is flagged.
 */
describe('Leads board', () => {
  let fixture: ComponentFixture<LeadsPage>;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('renotrack.leads.view');
    TestBed.configureTestingModule({
      imports: [LeadsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Auth, useValue: { role: signal<Role | null>('admin') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LeadsPage);
    fixture.detectChanges();

    http.expectOne((request) => request.url === '/api/v1/inspections').flush([]);

    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const lead = { phone: '+49 000 1', email: 'a@example.test', source: 'Phone' };
    const leads = [
      { ...lead, id: 1, name: 'Maria Weber', status: 'New', createdAt: daysAgo(3) },
      { ...lead, id: 2, name: 'Lukas Schneider', status: 'New', createdAt: daysAgo(0) },
      { ...lead, id: 3, name: 'Jens Schmitt', status: 'AngebotSent', createdAt: daysAgo(9) },
    ];
    for (const request of http.match((r) => r.url === '/api/v1/leads')) {
      const status = request.request.params.get('status');
      if (status === 'Won') {
        request.flush(null, { status: 500, statusText: 'x' });
        continue;
      }
      const items = leads.filter((entry) => entry.status === status);
      // More new enquiries exist than the first page of the column holds.
      request.flush({ items, page: 1, pageSize: 20, totalCount: status === 'New' ? 34 : items.length });
    }
    fixture.detectChanges();
  });

  it('counts a column as the server does, not by the cards it has loaded', () => {
    expect(column('Neu').querySelector('.board__count')?.textContent).toBe('34');
  });

  it('loads more of one column on request, without repeating a card', () => {
    column('Neu').querySelector<HTMLButtonElement>('.board__more')!.click();

    const request = http.expectOne((r) => r.url === '/api/v1/leads');
    expect(request.request.params.get('status')).toBe('New');
    expect(request.request.params.get('page')).toBe('2');
    const more = { name: 'Neu', status: 'New', phone: null, email: null, source: 'Phone', createdAt: '2026-01-01T00:00:00Z' };
    request.flush({ items: [{ ...more, id: 2 }, { ...more, id: 9 }], page: 2, pageSize: 20, totalCount: 34 });
    fixture.detectChanges();

    const cards = Array.from(column('Neu').querySelectorAll('a.card')).map((card) => card.getAttribute('href'));
    expect(cards).toEqual(['/leads/1', '/leads/2', '/leads/9']);
  });

  it('says that a column could not be loaded, and tries that column again', () => {
    const failed = column('Gewonnen');
    expect(failed.querySelector('[role="alert"]')).not.toBeNull();

    failed.querySelector<HTMLButtonElement>('.board__more')!.click();
    http
      .expectOne((r) => r.url === '/api/v1/leads' && r.params.get('status') === 'Won')
      .flush({ items: [], page: 1, pageSize: 20, totalCount: 0 });
    fixture.detectChanges();

    expect(column('Gewonnen').querySelector('[role="alert"]')).toBeNull();
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem('renotrack.leads.view');
  });

  const host = () => fixture.nativeElement as HTMLElement;
  const column = (label: string) =>
    Array.from(host().querySelectorAll<HTMLElement>('.board__column')).find(
      (element) => element.getAttribute('aria-label') === label,
    )!;

  it('is the default view and has no table', () => {
    expect(host().querySelector('.board')).not.toBeNull();
    expect(host().querySelector('table')).toBeNull();
  });

  it('puts each enquiry in its status column, linked to the Lead', () => {
    const fresh = Array.from(column('Neu').querySelectorAll<HTMLAnchorElement>('a.card'));
    expect(fresh.map((card) => card.getAttribute('href'))).toEqual(['/leads/1', '/leads/2']);
    expect(column('Angebot versendet').querySelectorAll('a.card').length).toBe(1);
  });

  it('flags only a new enquiry waiting two days or more', () => {
    const hot = Array.from(host().querySelectorAll<HTMLElement>('.card--hot'));
    expect(hot.length).toBe(1);
    expect(hot[0].textContent).toContain('Maria Weber');
  });

  it('switches to the list and remembers it', () => {
    const list = Array.from(host().querySelectorAll<HTMLButtonElement>('.view-toggle__option')).find(
      (button) => button.textContent?.trim() === 'Liste',
    )!;
    list.click();
    http
      .expectOne((r) => r.url === '/api/v1/leads' && !r.params.has('status'))
      .flush({ items: [{ id: 1, name: 'Maria Weber', status: 'New', source: 'Phone' }], page: 1, pageSize: 25, totalCount: 1 });
    fixture.detectChanges();

    expect(host().querySelector('table')).not.toBeNull();
    expect(localStorage.getItem('renotrack.leads.view')).toBe('list');
  });
});
