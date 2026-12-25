import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';

import { mapApiErrors } from '../../../testing/map-api-errors';
import { LeadStatusDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { DE } from '../../core/i18n/de';
import { Notifier } from '../../shared/ui/notifier';
import { LeadDetailPage } from './lead-detail-page';

/** The customer's file: visits, quotes, project and history on one page (D133, D139). */
describe('Lead detail — the customer file', () => {
  let fixture: ComponentFixture<LeadDetailPage>;
  let http: HttpTestingController;

  const visit = {
    id: 21,
    leadId: 1,
    leadName: 'Erika Musterfrau',
    leadAddress: null,
    leadPhone: null,
    scheduledAt: '2026-12-10T09:00:00',
    inspectorId: 3,
    inspectorName: 'Ines Bau',
    notes: null,
    completedAt: '2026-12-10T10:00:00Z',
    photoCount: 2,
    leadStatus: 'InspectionDone',
  };

  function render(role: Role, status: LeadStatusDto, answers: { visits?: object[] | 'fails'; timeline?: object[] } = {}) {
    TestBed.configureTestingModule({
      imports: [LeadDetailPage],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
        { provide: Auth, useValue: { role: signal<Role | null>(role) } },
        { provide: Notifier, useValue: jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LeadDetailPage);
    fixture.detectChanges();

    http.expectOne('/api/v1/leads/1').flush({
      id: 1,
      name: 'Erika Musterfrau',
      phone: null,
      email: null,
      address: null,
      notes: null,
      source: 'Website',
      status,
      assignedInspectorId: 3,
      createdAt: '2026-12-01T08:00:00Z',
      disqualificationReason: null,
      disqualifiedAt: null,
    });
    http.expectOne('/api/v1/leads/1/angebote').flush([]);
    const visits = http.expectOne('/api/v1/leads/1/inspections');
    if (answers.visits === 'fails') {
      visits.flush(null, { status: 500, statusText: 'x' });
    } else {
      visits.flush(answers.visits ?? []);
    }
    http
      .expectOne((request) => request.url === '/api/v1/users')
      .flush([{ id: 3, name: 'Ines Bau', role: 'Inspector', isActive: true }]);
    fixture.detectChanges();
    http.expectOne('/api/v1/leads/1/timeline').flush(answers.timeline ?? []);
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const host = () => fixture.nativeElement as HTMLElement;
  function click(label: string, within: ParentNode = host()): void {
    Array.from(within.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.trim() === label)!
      .click();
    fixture.detectChanges();
  }

  it('links the visits of the enquiry', () => {
    render('admin', 'InspectionDone', { visits: [visit] });

    const link = host().querySelector<HTMLAnchorElement>('a.visit')!;
    expect(link.getAttribute('href')).toBe('/besichtigungen/21');
    expect(link.textContent).toContain('Ines Bau');
  });

  it('says that visits could not be read, instead of claiming there are none', () => {
    render('admin', 'InspectionDone', { visits: 'fails' });

    expect(host().textContent).toContain(DE.leadDetail.partFailed);
    expect(host().textContent).not.toContain(DE.leadDetail.noVisits);
  });

  it('starts the quote from the last completed visit', () => {
    render('inspector', 'InspectionDone', { visits: [visit] });
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

    click(DE.leadDetail.createAngebot);
    http
      .expectOne('/api/v1/leads/1/inspections')
      .flush([{ ...visit, id: 23, completedAt: null }, { ...visit, id: 22 }, visit]);

    const request = http.expectOne('/api/v1/leads/1/angebote');
    expect(request.request.body).toEqual({ inspectionId: 22 });
    request.flush({ id: 40 });
    expect(navigate).toHaveBeenCalledWith(['/angebote', 40]);
  });

  it('lets the office add a note, and sends it on its own (D143)', () => {
    render('admin', 'New');
    click(DE.leadDetail.addNotes);
    const dialog = host().querySelector('dialog[open]')!;
    const text = dialog.querySelector<HTMLTextAreaElement>('#lead-notes')!;
    text.value = '  Schlüssel beim Nachbarn ';
    text.dispatchEvent(new Event('input'));

    click(DE.actions.save, dialog);

    const request = http.expectOne('/api/v1/leads/1/notes');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ notes: 'Schlüssel beim Nachbarn' });
  });

  it('leads to the first field that refused the save (M22)', async () => {
    render('admin', 'New');
    click(DE.leadDetail.scheduleInspection);
    const dialog = host().querySelector('dialog[open]')!;
    dialog.querySelector<HTMLInputElement>('#schedule-at')!.value = '';

    click(DE.actions.save, dialog);
    await new Promise((done) => setTimeout(done));

    http.expectNone((request) => request.method === 'POST');
    expect(document.activeElement?.id).toBe('schedule-at');
    expect(dialog.querySelector('.rt-field__error')).not.toBeNull();
  });

  it('offers Bauleitung no edit of the notes', () => {
    render('inspector', 'InspectionScheduled');

    expect(host().textContent).not.toContain(DE.leadDetail.addNotes);
    expect(host().textContent).not.toContain(DE.leadDetail.editNotes);
  });

  it('asks once more before planning a visit in the past', () => {
    render('admin', 'New');
    click(DE.leadDetail.scheduleInspection);
    const dialog = host().querySelector('dialog[open]')!;
    const when = dialog.querySelector<HTMLInputElement>('#schedule-at')!;
    when.value = '2025-01-10T09:00';
    when.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    click(DE.actions.save, dialog);
    http.expectNone((request) => request.method === 'POST');
    expect(dialog.textContent).toContain(DE.leadDetail.dateInPast);

    click(DE.actions.saveAnyway, dialog);
    const request = http.expectOne((candidate) => candidate.method === 'POST');
    expect(request.request.body).toEqual({ scheduledAt: '2025-01-10T09:00', inspectorId: 3 });
  });

  it('tells the history in the reader\'s language, and shows an unknown event rather than hiding it', () => {
    const entry = { entityType: 'Lead', entityId: 1, reference: null, actorName: null, note: null, visitMovedFrom: null, visitMovedTo: null };
    render('admin', 'InspectionDone', {
      timeline: [
        { ...entry, id: 4, at: '2026-12-12T08:00:00Z', action: 'SomethingNew', actorName: 'Anna' },
        { ...entry, id: 3, at: '2026-12-11T08:00:00Z', action: 'AngebotCustomerRejected', entityType: 'Angebot', entityId: 9, reference: 'ANG-9', note: 'Zu teuer' },
        { ...entry, id: 2, at: '2026-12-09T08:00:00Z', action: 'InspectionRescheduled', visitMovedFrom: '2026-12-08T09:00:00', visitMovedTo: '2026-12-10T09:00:00' },
      ],
    });

    const events = Array.from(host().querySelectorAll('.event')).map((event) => event.textContent ?? '');
    expect(events[0]).toContain(DE.timeline.unknown);
    expect(events[1]).toContain('Zu teuer');
    expect(events[1]).toContain(DE.timeline.customer);
    expect(events[2]).toContain('08.12.2026');
    expect(host().querySelector('.event a')?.getAttribute('href')).toBe('/angebote/9');
  });

  it('shows what a won enquiry became', () => {
    render('inspector', 'Won');
    const list = http.expectOne((request) => request.url === '/api/v1/projects');
    expect(list.request.params.get('leadId')).toBe('1');
    list.flush({ items: [{ id: 5 }], page: 1, pageSize: 25, totalCount: 1 });
    http.expectOne('/api/v1/projects/5').flush({ id: 5, angebotNumber: 'ANG-9', status: 'Active', agreedTotal: 1000, remaining: 300 });
    fixture.detectChanges();

    expect(host().querySelector('a.project')?.getAttribute('href')).toBe('/projekte/5');
    expect(host().querySelector('a.project')?.textContent).toContain('300,00');
  });
});
