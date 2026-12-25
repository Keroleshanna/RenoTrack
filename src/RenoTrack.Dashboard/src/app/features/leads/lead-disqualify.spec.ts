import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { LeadDto, LeadStatusDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { DE } from '../../core/i18n/de';
import { Notifier } from '../../shared/ui/notifier';
import { LeadDetailPage } from './lead-detail-page';

/** Disqualifying from the Lead page (**D120**), through the real component and real HTTP calls. */
describe('Lead detail — stop pursuing an enquiry (D120)', () => {
  const URL = '/api/v1/leads/1/disqualify';

  let fixture: ComponentFixture<LeadDetailPage>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;

  function flushLead(status: LeadStatusDto): void {
    const disqualified = status === 'Disqualified';
    const lead: LeadDto = {
      id: 1,
      name: 'Erika Musterfrau',
      phone: '+49 000 1',
      email: 'erika@example.test',
      address: null,
      notes: null,
      source: 'Website',
      status,
      assignedInspectorId: null,
      createdAt: '2026-12-01T08:00:00Z',
      disqualificationReason: disqualified ? 'Duplicate' : null,
      disqualifiedAt: disqualified ? '2026-12-08T09:30:00Z' : null,
    };
    http.expectOne('/api/v1/leads/1').flush(lead);
    http.expectOne('/api/v1/leads/1/angebote').flush([]);
    http.expectOne('/api/v1/leads/1/inspections').flush([]);
    // Read once: names do not change with the enquiry.
    http.match((request) => request.url === '/api/v1/users').forEach((request) => request.flush([]));
    fixture.detectChanges();
    http.expectOne('/api/v1/leads/1/timeline').flush([]);
  }

  function render(role: Role, status: LeadStatusDto): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);

    TestBed.configureTestingModule({
      imports: [LeadDetailPage],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
        {
          provide: Auth,
          useValue: { role: signal<Role | null>(role), token: null, hasStoredRefreshToken: false },
        },
        { provide: Notifier, useValue: notifier },
      ],
    });

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LeadDetailPage);
    fixture.detectChanges();
    flushLead(status);
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const openDialog = () => (fixture.nativeElement as HTMLElement).querySelector('dialog[open]');

  function button(label: string, root: ParentNode = fixture.nativeElement): HTMLButtonElement | undefined {
    return Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  }

  function open(): HTMLSelectElement {
    button(DE.leadDetail.disqualify)!.click();
    fixture.detectChanges();
    return openDialog()!.querySelector('select')!;
  }

  function choose(select: HTMLSelectElement, label: string): void {
    select.selectedIndex = Array.from(select.options).findIndex((o) => o.text.trim() === label);
    select.dispatchEvent(new Event('change'));
  }

  function confirm(): void {
    button(DE.actions.confirm, openDialog()!)!.click();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('is not offered to Bauleitung, nor once an Angebot exists', () => {
    render('inspector', 'New');
    expect(button(DE.leadDetail.disqualify)).toBeUndefined();

    TestBed.resetTestingModule();
    render('admin', 'AngebotInProgress');
    expect(button(DE.leadDetail.disqualify)).toBeUndefined();
  });

  it('preselects no reason and sends nothing without one', () => {
    render('admin', 'New');

    const select = open();
    expect(select.selectedOptions[0].text.trim()).toBe(DE.leadDetail.chooseInspector);
    expect(openDialog()!.textContent).toContain(DE.leadDetail.disqualifyBody);
    expect(text()).not.toContain(DE.leadDetail.disqualifyVisitWarning);

    confirm();

    http.expectNone(URL);
    expect(openDialog()!.textContent).toContain(DE.angebotDetail.required);
  });

  it('warns about a scheduled visit, sends the status it showed, and re-reads the Lead', () => {
    render('admin', 'InspectionScheduled');

    const select = open();
    expect(openDialog()!.textContent).toContain(DE.leadDetail.disqualifyVisitWarning);
    choose(select, DE.leadDisqualificationReason.Duplicate);
    confirm();

    const request = http.expectOne(URL);
    expect(request.request.body).toEqual({ reason: 'Duplicate', expectedStatus: 'InspectionScheduled' });
    request.flush({});
    flushLead('Disqualified');

    expect(notifier.success).toHaveBeenCalledOnceWith(DE.leadDetail.disqualified);
    expect(openDialog()).toBeNull();
    expect(text()).toContain(DE.leadDetail.disqualifiedBanner);
    expect(text()).toContain(DE.leadDisqualificationReason.Duplicate);
    expect(button(DE.leadDetail.disqualify)).toBeUndefined();
  });

  it('answers a 409 by closing the dialog, one message and a fresh read', () => {
    render('admin', 'New');

    choose(open(), DE.leadDisqualificationReason.SpamOrInvalid);
    confirm();
    http.expectOne(URL).flush({ detail: 'SERVER-DETAIL' }, { status: 409, statusText: 'Conflict' });
    flushLead('InspectionScheduled');

    expect(notifier.error).toHaveBeenCalledOnceWith(DE.leadDetail.conflictReloaded);
    expect(openDialog()).toBeNull();
    expect(text()).not.toContain('SERVER-DETAIL');
    expect(text()).toContain(DE.leadStatus.InspectionScheduled);
  });
});
