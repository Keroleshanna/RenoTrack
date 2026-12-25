import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { Auth, Role } from '../../core/auth/auth';
import { InspectionsPage } from './inspections-page';

/** The plan reaches past weeks, missed visits and one person's work (D127). */
describe('InspectionsPage', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  const role = signal<Role | null>('admin');

  beforeEach(async () => {
    role.set('admin');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'besichtigungen', component: InspectionsPage }]),
        { provide: Auth, useValue: { role } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => http.verify());

  const host = () => harness.routeNativeElement as HTMLElement;
  const visits = () => http.expectOne((request) => request.url === '/api/v1/inspections');
  const staff = () =>
    http
      .expectOne((request) => request.url === '/api/v1/users')
      .flush([{ id: 7, name: 'Ines Bau', role: 'Inspector', isActive: true }]);

  const visit = {
    id: 3,
    leadId: 1,
    leadName: 'Maria Weber',
    leadAddress: 'Teststr. 1',
    leadPhone: null,
    scheduledAt: '2026-08-12T09:00:00',
    inspectorId: 7,
    inspectorName: 'Ines Bau',
    notes: null,
    completedAt: null,
    photoCount: 1,
    leadStatus: 'InspectionScheduled',
  };

  it('opens any week and steps back from it', async () => {
    await harness.navigateByUrl('/besichtigungen?week=2026-08-12');
    staff();
    const request = visits();
    expect(request.request.params.get('from')).toBe('2026-08-10');
    expect(request.request.params.get('to')).toBe('2026-08-17');
    request.flush([visit]);
    harness.detectChanges();
    expect(host().textContent).toContain('1 Foto ');
    expect(host().textContent).toContain('Ines Bau');

    host().querySelector<HTMLButtonElement>('.weeks button')!.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/besichtigungen?week=2026-08-03');
    visits().flush([]);
    harness.detectChanges();
    expect(host().querySelector('.weeks')).withContext('an empty week can still be left').not.toBeNull();
  });

  it('lists the visits whose day has passed', async () => {
    await harness.navigateByUrl('/besichtigungen?view=overdue');
    staff();
    http.expectOne((request) => request.url === '/api/v1/inspections/overdue').flush([visit]);
    harness.detectChanges();

    expect(host().querySelector('.visit__late')).not.toBeNull();
  });

  it('lets the office narrow the plan to one person', async () => {
    await harness.navigateByUrl('/besichtigungen?inspector=7');
    staff();
    const request = visits();

    expect(request.request.params.get('inspectorId')).toBe('7');
    request.flush([]);
  });

  it('offers site management no such filter', async () => {
    role.set('inspector');
    await harness.navigateByUrl('/besichtigungen');
    visits().flush([]);
    harness.detectChanges();

    expect(host().querySelector('select')).toBeNull();
  });
});
