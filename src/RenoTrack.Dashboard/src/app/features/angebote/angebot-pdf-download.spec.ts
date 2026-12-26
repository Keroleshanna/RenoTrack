import { HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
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

describe('Angebot detail — PDF download', () => {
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

  function render(role: Role, status: AngebotStatusDto): void {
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
    http.expectOne('/api/v1/leads/3').flush({ id: 3, name: 'Erika Musterfrau' });
    if (role === 'admin') {
      http
        .expectOne((request) => request.url === '/api/v1/users')
        .flush([{ id: AUTHOR_ID, name: 'Ingrid Inspektor', role: 'Inspector', isActive: true }]);
    }
    fixture.detectChanges();
  }

  function pdfButton(): HTMLButtonElement | undefined {
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === DE.angebotDetail.downloadPdf,
    );
  }

  afterEach(() => {
    // An editable quote brings the Catalog's tiles with it. They are no part of what is tested here.
    http.match((request) => request.url === '/api/v1/catalog-items');
    http.verify();
  });

  it('downloads the offer under the name the server gives it, and changes nothing', () => {
    render('admin', 'ApprovedInternally');

    const button = pdfButton()!;
    expect(button.getAttribute('title')).toBeNull();
    button.click();
    fixture.detectChanges();

    const request = http.expectOne('/api/v1/angebote/1/document');
    expect(request.request.method).toBe('GET');
    expect(request.request.responseType).toBe('blob');
    expect(button.disabled).toBeTrue();

    const pdf = new Blob(['%PDF-'], { type: 'application/pdf' });
    request.flush(pdf, {
      headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename=Angebot-ANG-2026-00042.pdf' }),
    });
    fixture.detectChanges();

    expect(download.save).toHaveBeenCalledOnceWith(pdf, 'Angebot-ANG-2026-00042.pdf');
    expect(button.disabled).toBeFalse();
    expect(notifier.error).not.toHaveBeenCalled();
  });

  it('warns on an unapproved offer that the PDF is a draft', () => {
    render('inspector', 'Draft');

    expect(pdfButton()!.getAttribute('title')).toBe(DE.angebotDetail.downloadPdfDraftHint);
  });

  it('reports a failed download instead of saving anything', () => {
    render('admin', 'Sent');

    pdfButton()!.click();
    http.expectOne('/api/v1/angebote/1/document').flush(new Blob(), { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(download.save).not.toHaveBeenCalled();
    expect(notifier.error).toHaveBeenCalledOnceWith(DE.angebotDetail.downloadPdfFailed);
  });
});
