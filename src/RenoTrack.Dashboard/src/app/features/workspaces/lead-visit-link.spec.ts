import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../../core/auth/auth';
import { LeadsPage } from './leads-page';

/**
 * The appointment in the Leads list opens its visit (**D121**). Besichtigungen starts at the current
 * week, so for a visit missed before that this link is the only way there.
 */
describe('Leads list — link to the visit (D121)', () => {
  // The link lives in the list view; the board's cards each open the Lead instead.
  beforeEach(() => localStorage.setItem('renotrack.leads.view', 'list'));
  afterEach(() => localStorage.removeItem('renotrack.leads.view'));

  it('links the appointment date to its Inspection, a missed one included', () => {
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

    const missed = new Date();
    missed.setDate(missed.getDate() - 21);

    const visits = http.expectOne((request) => request.url === '/api/v1/inspections');
    expect(new Date(visits.request.params.get('from')!).getTime()).toBeLessThan(missed.getTime());
    visits.flush([
      { id: 42, leadId: 1, scheduledAt: `${missed.toISOString().slice(0, 10)}T09:00:00`, completedAt: null },
    ]);

    const lead = { phone: '+49 000 1', email: 'a@example.test', source: 'Phone', createdAt: '2026-12-01T08:00:00Z' };
    http
      .expectOne((request) => request.url === '/api/v1/leads')
      .flush({
        items: [
          { ...lead, id: 1, name: 'Mit Termin', status: 'InspectionScheduled' },
          { ...lead, id: 2, name: 'Ohne Termin', status: 'New' },
        ],
        page: 1,
        pageSize: 20,
        totalCount: 2,
      });
    fixture.detectChanges();

    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a[href^="/besichtigungen/"]'),
    );
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/besichtigungen/42']);
    http.verify();
  });
});
