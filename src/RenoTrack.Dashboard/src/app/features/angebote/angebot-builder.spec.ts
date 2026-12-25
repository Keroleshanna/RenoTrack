import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';

import { mapApiErrors } from '../../../testing/map-api-errors';
import { AngebotDetailDto, ItemDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { DE } from '../../core/i18n/de';
import { SEARCH_DELAY_MS } from '../../shared/ui/search-field';
import { Notifier } from '../../shared/ui/notifier';
import { AngebotDetailPage } from './angebot-detail-page';

/** Building a quote without losing work: removals ask, numbers are checked, failures keep the input. */
describe('Angebot detail — building the quote', () => {
  let fixture: ComponentFixture<AngebotDetailPage>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;

  const item: ItemDto = {
    id: 21,
    catalogItemId: null,
    description: 'Fliesen verlegen',
    specification: null,
    quantity: 1234.5,
    unit: 'm2',
    unitPrice: 50,
    vatRate: 'Standard',
    lineTotal: 61725,
    savedToCatalog: false,
  };

  const quote: AngebotDetailDto = {
    id: 1,
    leadId: 3,
    inspectionId: null,
    angebotNumber: 'ANG-2026-00042',
    status: 'Draft',
    createdByInspectorId: 5,
    reviewedByAdminId: null,
    sentAt: null,
    decisionAt: null,
    decisionReason: null,
    createdAt: '2026-10-13T08:00:00Z',
    netTotal: 61725,
    grossTotal: 73452.75,
    vatBreakdown: [],
    // As after a removal: the numbers have a gap, and the next free one is 5.
    sections: [
      { id: 11, title: 'Bad', sortOrder: 2, subtotal: 61725, items: [item] },
      { id: 12, title: 'Küche', sortOrder: 4, subtotal: 0, items: [] },
    ],
    version: 7,
  };

  function render(role: Role, change: Partial<AngebotDetailDto> = {}): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [AngebotDetailPage],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
        { provide: Auth, useValue: { role: signal<Role | null>(role) } },
        { provide: Notifier, useValue: notifier },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AngebotDetailPage);
    fixture.detectChanges();
    flushQuote(change);
    http.expectOne('/api/v1/leads/3').flush({ id: 3, name: 'Erika Musterfrau', email: null, phone: null });
    http.match((request) => request.url === '/api/v1/users').forEach((request) => request.flush([]));
    fixture.detectChanges();
  }

  function flushQuote(change: Partial<AngebotDetailDto> = {}): void {
    http.expectOne('/api/v1/angebote/1').flush({ ...quote, ...change });
    http.expectOne('/api/v1/angebote/1/review-comments').flush([]);
    fixture.detectChanges();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const dialog = () => host().querySelector<HTMLDialogElement>('dialog[open]');
  function click(label: string, within: ParentNode = host(), nth = 0): void {
    const matches = Array.from(within.querySelectorAll<HTMLButtonElement>('button')).filter(
      (button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === label,
    );
    matches[nth].click();
    fixture.detectChanges();
  }
  function type(selector: string, value: string): void {
    const field = dialog()!.querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('says how much work a section holds before removing it', () => {
    render('inspector');
    click(DE.angebotDetail.removeSection);

    expect(dialog()!.textContent).toContain('„Bad“ enthält 1 Leistung');
    expect(dialog()!.textContent).toContain('61.725,00');
    http.expectNone((request) => request.method === 'DELETE');

    click(DE.actions.remove, dialog()!);
    http.expectOne((request) => request.method === 'DELETE' && request.url.endsWith('/sections/11')).flush({});
    flushQuote();
  });

  it('removes an empty section without asking', () => {
    render('inspector');
    click(DE.angebotDetail.removeSection, host(), 1);

    expect(dialog()).toBeNull();
    http.expectOne((request) => request.url.endsWith('/sections/12')).flush({});
    flushQuote();
  });

  it('puts a new section behind the last one, also when the numbers have a gap', () => {
    render('inspector');
    click(DE.angebotDetail.addSection);
    type('#section-title', ' Flur ');
    click(DE.actions.save, dialog()!);

    const request = http.expectOne('/api/v1/angebote/1/sections');
    expect(request.request.body).toEqual({ title: 'Flur', sortOrder: 5, expectedVersion: 7 });
    request.flush({});
    flushQuote();
  });

  it('renames a section in place, and moves one', () => {
    render('inspector');
    click(DE.angebotDetail.renameSection, host(), 1);
    type('#section-title', 'Wohnküche');
    click(DE.actions.save, dialog()!);
    let request = http.expectOne('/api/v1/angebote/1/sections/12');
    expect(request.request.body).toEqual({ title: 'Wohnküche', position: 2, expectedVersion: 7 });
    request.flush({});
    flushQuote();

    click(DE.angebotDetail.moveUp, host(), 1);
    request = http.expectOne('/api/v1/angebote/1/sections/12');
    expect(request.request.body).toEqual({ title: 'Küche', position: 1, expectedVersion: 7 });
    request.flush({});
    flushQuote();
  });

  it('numbers the sections as they stand, and writes quantities the German way', () => {
    render('inspector');

    const labels = Array.from(host().querySelectorAll('.section__head .rt-label')).map((label) => label.textContent);
    expect(labels).toEqual(['Pos. 1', 'Pos. 2']);
    expect(host().querySelector('td[data-label="Menge"]')?.textContent).toBe('1.234,5');
  });

  it('explains a quantity and a price it cannot accept, and does not send them', () => {
    render('inspector');
    click(DE.angebotDetail.addItem);
    type('#item-description', 'Streichen');
    type('#item-quantity', '1.234');
    click(DE.actions.save, dialog()!);

    expect(dialog()!.textContent).toContain(DE.angebotDetail.quantityInvalid);
    // Never entered: a forgotten price must not become a line that costs nothing.
    expect(dialog()!.textContent).toContain(DE.angebotDetail.priceInvalid);
    http.expectNone((request) => request.method === 'POST');
  });

  it('keeps the entered line when the connection fails', () => {
    render('inspector');
    click(DE.angebotDetail.addItem);
    type('#item-description', 'Streichen');
    type('#item-price', '12.5');
    click(DE.actions.save, dialog()!);
    http.expectOne('/api/v1/angebote/1/items').error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(notifier.error).toHaveBeenCalledWith(DE.errors.offline);
    expect(dialog()!.querySelector<HTMLInputElement>('#item-description')!.value).toBe('Streichen');
  });

  it('locks what the server takes from the catalog, until the line is unlinked', fakeAsync(() => {
    render('inspector');
    click(DE.angebotDetail.addItem);
    click(DE.angebotDetail.fromCatalogAction);
    const search = host().querySelector<HTMLInputElement>('#catalog-search')!;
    search.value = 'Flie';
    search.dispatchEvent(new Event('input'));
    tick(250);
    http.expectOne((request) => request.url === '/api/v1/catalog-items').flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
    expect(host().textContent).toContain(DE.states.errorTitle);

    // The search survives its own failure.
    const picker = host().querySelector('app-catalog-picker')!;
    click(DE.actions.retry, picker);
    tick(250);
    http
      .expectOne((request) => request.url === '/api/v1/catalog-items')
      .flush({
        items: [{ id: 8, title: 'Fliesen', defaultSpecification: null, defaultUnit: 'm2', suggestedUnitPrice: 45, createdAt: '' }],
        page: 1,
        pageSize: 20,
        totalCount: 1,
      });
    fixture.detectChanges();
    host().querySelector<HTMLButtonElement>('.result')!.click();
    fixture.detectChanges();

    const description = host().querySelector<HTMLInputElement>('#item-description')!;
    expect(description.value).toBe('Fliesen');
    expect(description.disabled).toBeTrue();
    click(DE.angebotDetail.makeCustom);
    expect(description.disabled).toBeFalse();
    expect(description.value).toBe('Fliesen');
  }));

  it('copies onto an enquiry found by searching, never onto its own', fakeAsync(() => {
    render('inspector', { status: 'CustomerRejected' });
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const leads = () => http.expectOne((request) => request.url === '/api/v1/leads');
    const page = (...items: object[]) => ({ items, page: 1, pageSize: 20, totalCount: items.length });

    click(DE.angebotDetail.duplicate);
    tick();
    leads().flush(page({ id: 3, name: 'Erika Musterfrau' }, { id: 4, name: 'Max Beispiel', address: null }));
    fixture.detectChanges();
    expect(dialog()!.querySelectorAll('input[type=radio]').length).toBe(1);

    const search = dialog()!.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'Neu';
    search.dispatchEvent(new Event('input'));
    tick(SEARCH_DELAY_MS);
    const request = leads();
    expect(request.request.params.get('searchTerm')).toBe('Neu');
    request.flush(page({ id: 9, name: 'Nora Neu', address: null }));
    fixture.detectChanges();

    dialog()!.querySelector<HTMLInputElement>('input[type=radio]')!.click();
    fixture.detectChanges();
    click(DE.actions.create, dialog()!);
    const copy = http.expectOne('/api/v1/angebote/1/duplicate');
    expect(copy.request.body).toEqual({ targetLeadId: 9 });
    copy.flush({ id: 50 });
    expect(navigate).toHaveBeenCalledWith(['/angebote', 50]);
  }));

  it('leads to the project a quote became, and still offers the PDF of a replaced one', () => {
    render('admin', { status: 'CustomerApproved', projectId: 77 });
    expect(host().querySelector('a[href="/projekte/77"]')?.textContent).toContain(DE.angebotDetail.toProject);
    http.verify();
    TestBed.resetTestingModule();

    render('admin', { status: 'Superseded' });
    expect(host().querySelector('app-angebot-actions')!.textContent).toContain(DE.angebotDetail.downloadPdf);
  });
});
