import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { InspectionDetailDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { DE } from '../../core/i18n/de';
import { Notifier } from '../../shared/ui/notifier';
import { InspectionDetailPage } from './inspection-detail-page';

/** Moving an appointment (**D121**), through the real component and real HTTP calls. */
describe('Inspection detail — move the appointment (D121)', () => {
  const URL = '/api/v1/inspections/7/appointment';

  let fixture: ComponentFixture<InspectionDetailPage>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;

  function flushVisit(changes: Partial<InspectionDetailDto> = {}): void {
    const visit: InspectionDetailDto = {
      id: 7,
      leadId: 1,
      leadName: 'Erika Musterfrau',
      leadAddress: null,
      leadPhone: '+49 000 1',
      leadStatus: 'InspectionScheduled',
      scheduledAt: '2097-03-26T09:00:00',
      inspectorName: 'Ines Bau',
      inspectorId: 3,
      notes: null,
      completedAt: null,
      photoCount: 0,
      ...changes,
    };
    http.expectOne('/api/v1/inspections/7').flush(visit);
    fixture.detectChanges();
  }

  function render(role: Role, changes: Partial<InspectionDetailDto> = {}): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);

    TestBed.configureTestingModule({
      imports: [InspectionDetailPage],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '7' }) } } },
        {
          provide: Auth,
          useValue: { role: signal<Role | null>(role), token: null, hasStoredRefreshToken: false },
        },
        { provide: Notifier, useValue: notifier },
      ],
    });

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(InspectionDetailPage);
    fixture.detectChanges();
    flushVisit(changes);
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const openDialog = () => (fixture.nativeElement as HTMLElement).querySelector('dialog[open]');

  function button(label: string, root: ParentNode = fixture.nativeElement): HTMLButtonElement | undefined {
    return Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  }

  function open(): HTMLInputElement {
    button(DE.inspectionDetail.reschedule)!.click();
    fixture.detectChanges();
    return openDialog()!.querySelector('input')!;
  }

  function enter(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function save(): void {
    button(DE.actions.save, openDialog()!)!.click();
    fixture.detectChanges();
  }

  afterEach(() => {
    // The photo gallery on the page reads its list on its own; it is not what these tests are about.
    http.match((r) => r.url.endsWith('/photos')).forEach((r) => r.flush([]));
    http.verify();
  });

  it('is not offered to Bauleitung, nor on a reopened visit', () => {
    render('inspector');
    expect(button(DE.inspectionDetail.reschedule)).toBeUndefined();

    TestBed.resetTestingModule();
    render('admin', { leadStatus: 'InspectionDone' });
    expect(button(DE.inspectionDetail.reschedule)).toBeUndefined();
  });

  it('starts from the current appointment and says that nobody is notified', () => {
    render('admin');

    expect(open().value).toBe('2097-03-26T09:00');
    expect(openDialog()!.textContent).toContain(DE.inspectionDetail.rescheduleHint);
  });

  it('sends nothing for an unchanged or an empty time, and says why', () => {
    render('admin');

    const input = open();
    save();
    expect(openDialog()!.textContent).toContain(DE.inspectionDetail.rescheduleUnchanged);

    enter(input, '');
    save();
    expect(openDialog()!.textContent).toContain(DE.angebotDetail.required);

    http.expectNone(URL);
  });

  it('sends the entered time and the appointment it read, both untouched, and re-reads the visit', () => {
    // Digits a Date cannot hold: anything but the original text would be refused as outdated.
    render('admin', { scheduledAt: '2097-03-26T09:00:00.1234567' });

    enter(open(), '2097-03-29T09:00');
    save();

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      scheduledAt: '2097-03-29T09:00',
      expectedScheduledAt: '2097-03-26T09:00:00.1234567',
    });
    request.flush({});
    flushVisit({ scheduledAt: '2097-03-29T09:00:00' });

    expect(notifier.success).toHaveBeenCalledOnceWith(DE.inspectionDetail.rescheduled);
    expect(openDialog()).toBeNull();
    expect(text()).toContain('29.03.2097 · 09:00');
  });

  it('answers a 409 by closing the dialog, one message and a fresh read', () => {
    render('admin');

    enter(open(), '2097-03-29T09:00');
    save();
    http.expectOne(URL).flush({ detail: 'SERVER-DETAIL' }, { status: 409, statusText: 'Conflict' });
    flushVisit({ scheduledAt: '2097-04-01T14:00:00' });

    expect(notifier.error).toHaveBeenCalledOnceWith(DE.inspectionDetail.conflictReloaded);
    expect(openDialog()).toBeNull();
    expect(text()).not.toContain('SERVER-DETAIL');
    expect(text()).toContain('01.04.2097 · 14:00');

    // The next attempt starts from what was just loaded.
    expect(open().value).toBe('2097-04-01T14:00');
  });

  it('asks once more before moving a visit into the past', () => {
    render('admin');
    enter(open(), '2025-03-29T09:00');
    save();

    expect(openDialog()!.textContent).toContain(DE.leadDetail.dateInPast);
    http.expectNone(URL);

    button(DE.actions.saveAnyway, openDialog()!)!.click();
    http.expectOne(URL).flush({});
    flushVisit();
  });

  it('does not complete a visit while chosen photos are not sent', () => {
    render('inspector');
    const picker = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type=file]')!;
    const files = new DataTransfer();
    files.items.add(new File(['x'], 'bad.jpg', { type: 'image/jpeg' }));
    picker.files = files.files;
    picker.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    button(DE.inspectionDetail.markComplete)!.click();
    fixture.detectChanges();
    expect(openDialog()!.textContent).toContain(DE.inspectionDetail.unsentPhotos);
    expect(button(DE.actions.confirm, openDialog()!)!.disabled).toBeTrue();
  });
});
