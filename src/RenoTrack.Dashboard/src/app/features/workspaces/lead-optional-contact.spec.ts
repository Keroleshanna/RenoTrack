import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../../core/auth/auth';
import { LeadsPage } from './leads-page';
import { NewLeadDialog } from './new-lead-dialog';

/**
 * A Kleinanzeigen enquiry often comes with a name and an appointment only, so phone and email are
 * optional when a Lead is entered by hand. No placeholder data: a missing value is sent as null and
 * the board says plainly that the contact details are still missing.
 */
describe('Leads — optional contact details (Kleinanzeigen)', () => {
  beforeEach(() => localStorage.setItem('renotrack.leads.view', 'board'));
  afterEach(() => localStorage.removeItem('renotrack.leads.view'));

  function setUp() {
    TestBed.configureTestingModule({
      imports: [LeadsPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Auth, useValue: { role: signal<Role | null>('admin') } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(LeadsPage);
    fixture.detectChanges();
    http.match((request) => request.url === '/api/v1/inspections').forEach((r) => r.flush([]));
    http
      .match((request) => request.url === '/api/v1/leads')
      .forEach((r) =>
        r.flush({
          items: [
            { id: 1, name: 'Nur Name', phone: null, email: null, address: null, source: 'Kleinanzeigen', status: 'New', createdAt: '2026-12-01T08:00:00Z' },
            { id: 2, name: 'Komplett', phone: '+49 000 1', email: 'a@example.test', address: null, source: 'Phone', status: 'New', createdAt: '2026-12-01T08:00:00Z' },
          ],
          page: 1,
          pageSize: 20,
          totalCount: 2,
        }),
      );
    fixture.detectChanges();
    return { http, fixture };
  }

  it('marks only the card whose contact details are missing', () => {
    const { fixture } = setUp();
    const cards = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a.card'));
    const missing = cards.map((card) => card.querySelector('.card__missing')?.textContent?.trim() ?? null);

    // Every column answers alike here, so the first column's two cards are the case.
    expect(missing.slice(0, 2)).toEqual(['Kontaktdaten fehlen', null]);
  });

  it('creates a Kleinanzeigen Lead with a name only, sending null rather than invented data', () => {
    const { http, fixture } = setUp();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dialog = fixture.debugElement.query(By.directive(NewLeadDialog)).componentInstance as any;
    dialog.form.setValue({ name: 'Herr Weber', phone: '', email: '', source: 'Kleinanzeigen', address: '', notes: '' });

    expect(dialog.form.valid).toBeTrue();
    dialog.create();

    const request = http.expectOne((r) => r.url === '/api/v1/leads/manual' && r.method === 'POST');
    expect(request.request.body).toEqual(
      jasmine.objectContaining({ name: 'Herr Weber', phone: null, email: null, source: 'Kleinanzeigen' }),
    );
  });

  it('still refuses an email address that is given but not valid', () => {
    const { fixture } = setUp();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dialog = fixture.debugElement.query(By.directive(NewLeadDialog)).componentInstance as any;
    dialog.form.setValue({ name: 'Herr Weber', phone: '', email: 'kein-mail', source: 'Kleinanzeigen', address: '', notes: '' });

    expect(dialog.form.valid).toBeFalse();
  });
});
