import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { AngebotDetailDto, AngebotStatusDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { DE } from '../../core/i18n/de';
import { DocumentDownload } from '../../shared/ui/document-download';
import { Notifier } from '../../shared/ui/notifier';
import { AngebotDetailPage } from './angebot-detail-page';

describe('Angebot detail — sent outside RenoTrack and the customer decision', () => {
  const AUTHOR_ID = 5;
  const VERSION = 7;

  let fixture: ComponentFixture<AngebotDetailPage>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;
  let download: jasmine.SpyObj<DocumentDownload>;

  function detail(status: AngebotStatusDto, version = VERSION): AngebotDetailDto {
    return {
      id: 1,
      leadId: 3,
      inspectionId: null,
      angebotNumber: 'ANG-2026-00042',
      status,
      createdByInspectorId: AUTHOR_ID,
      reviewedByAdminId: null,
      sentAt: null,
      decisionAt: null,
      decisionReason: null,
      createdAt: '2026-10-13T08:00:00Z',
      netTotal: 100,
      grossTotal: 119,
      vatBreakdown: [{ rate: 'Standard', netAmount: 100, vatAmount: 19 }],
      sections: [
        {
          id: 11,
          title: 'Pos. 1',
          sortOrder: 1,
          subtotal: 100,
          items: [
            {
              id: 21,
              catalogItemId: null,
              description: 'Fliesen verlegen',
              specification: null,
              quantity: 2,
              unit: 'm2',
              unitPrice: 50,
              vatRate: 'Standard',
              lineTotal: 100,
              savedToCatalog: false,
            },
          ],
        },
      ],
      version,
    };
  }

  function flushDocument(status: AngebotStatusDto, version = VERSION): void {
    http.expectOne('/api/v1/angebote/1').flush(detail(status, version));
    http.expectOne('/api/v1/angebote/1/review-comments').flush([]);
  }

  function render(role: Role, status: AngebotStatusDto, lead: object = { id: 3, name: 'Erika Musterfrau' }): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    download = jasmine.createSpyObj<DocumentDownload>('DocumentDownload', ['save']);

    TestBed.configureTestingModule({
      imports: [AngebotDetailPage],
      providers: [
        // The real interceptor: it is what turns every HTTP failure into an `ApiError` in production,
        // and the 409 handling under test reads that error's kind.
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
        {
          provide: Auth,
          useValue: { role: signal<Role | null>(role), token: null, hasStoredRefreshToken: false },
        },
        { provide: Notifier, useValue: notifier },
        { provide: DocumentDownload, useValue: download },
      ],
    });

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AngebotDetailPage);
    fixture.detectChanges();

    flushDocument(status);
    http.expectOne('/api/v1/leads/3').flush(lead);
    if (role === 'admin') {
      http
        .expectOne((request) => request.url === '/api/v1/users')
        .flush([{ id: AUTHOR_ID, name: 'Ingrid Inspektor', role: 'Inspector', isActive: true }]);
    }
    fixture.detectChanges();
  }

  function buttonLabelled(label: string): HTMLButtonElement | undefined {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === label && !candidate.closest('dialog'),
    );
  }

  function confirmIn(heading: string): void {
    const dialog = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('dialog')).find(
      (candidate) => candidate.textContent?.includes(heading),
    )!;
    expect(dialog.open).toBeTrue();
    Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .filter((button) => button.textContent?.trim() !== DE.actions.cancel)
      .at(-1)!
      .click();
  }

  afterEach(() => http.verify());

  it('marks an approved quote as sent without sending anything', () => {
    render('admin', 'ApprovedInternally');

    buttonLabelled(DE.angebotDetail.markSent)!.click();
    fixture.detectChanges();
    confirmIn(DE.angebotDetail.confirm.markSentTitle);

    const request = http.expectOne('/api/v1/angebote/1/mark-sent');
    expect(request.request.method).toBe('POST');
    request.flush({});
    flushDocument('Sent');
    fixture.detectChanges();

    expect(notifier.success).toHaveBeenCalledWith(DE.angebotDetail.markedSent);
    http.expectNone('/api/v1/angebote/1/send');
  });

  it('records the customer acceptance after confirmation', () => {
    render('admin', 'Sent');

    buttonLabelled(DE.angebotDetail.customerApproved)!.click();
    fixture.detectChanges();
    confirmIn(DE.angebotDetail.confirm.customerApprovedTitle);

    const request = http.expectOne('/api/v1/angebote/1/decision');
    expect(request.request.body).toEqual({ decision: 'Approve', reason: null });
    request.flush({});
    flushDocument('CustomerApproved');
    fixture.detectChanges();

    expect(notifier.success).toHaveBeenCalledWith(DE.angebotDetail.decisionRecorded);
  });

  it('records a rejection with the reason the customer gave', () => {
    render('admin', 'Sent');

    buttonLabelled(DE.angebotDetail.customerRejected)!.click();
    fixture.detectChanges();

    const reason = (fixture.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('#reject-reason')!;
    reason.value = '  Zu teuer.  ';
    reason.dispatchEvent(new Event('input'));
    confirmIn(DE.angebotDetail.rejectTitle);

    const request = http.expectOne('/api/v1/angebote/1/decision');
    expect(request.request.body).toEqual({ decision: 'Reject', reason: 'Zu teuer.' });
    request.flush({});
    flushDocument('CustomerRejected');
    fixture.detectChanges();

    expect(notifier.success).toHaveBeenCalledWith(DE.angebotDetail.decisionRecorded);
  });

  it('offers none of it to an Inspector', () => {
    render('inspector', 'Sent');

    expect(buttonLabelled(DE.angebotDetail.customerApproved)).toBeUndefined();
    expect(buttonLabelled(DE.angebotDetail.customerRejected)).toBeUndefined();
    expect(buttonLabelled(DE.angebotDetail.markSent)).toBeUndefined();
  });

  // ---- A Lead without contact details (Kleinanzeigen) ----------------------

  it('explains why it cannot email a quote whose Lead has no email address', () => {
    render('admin', 'ApprovedInternally', { id: 3, name: 'Nur Name', phone: null, email: null });

    buttonLabelled(DE.angebotDetail.send)!.click();
    fixture.detectChanges();
    confirmIn(DE.angebotDetail.confirm.sendTitle);

    expect(notifier.error).toHaveBeenCalledWith(DE.angebotDetail.sendNeedsEmail);
    http.expectNone('/api/v1/angebote/1/send');
  });

  it('explains why it cannot convert to a project while phone and email are missing', () => {
    render('admin', 'CustomerApproved', { id: 3, name: 'Nur Name', phone: '+49 000 1', email: null });

    buttonLabelled(DE.angebotDetail.convert)!.click();
    fixture.detectChanges();
    confirmIn(DE.angebotDetail.confirm.convertTitle);

    expect(notifier.error).toHaveBeenCalledWith(DE.angebotDetail.convertNeedsContact);
    http.expectNone('/api/v1/angebote/1/convert-to-project');
  });
});
