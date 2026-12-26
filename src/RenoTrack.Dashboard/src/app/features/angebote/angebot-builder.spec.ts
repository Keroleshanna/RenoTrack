import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';

import { mapApiErrors } from '../../../testing/map-api-errors';
import { AngebotDetailDto, CatalogItemDto, ItemDto } from '../../core/api/contracts';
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

  /** Opens the Catalog inside a section. */
  function openCatalog(section = 0): void {
    click(DE.builder.addService, host(), section);
    http.expectOne((request) => request.url === '/api/v1/catalog-items').flush(tiles(tile));
    fixture.detectChanges();
  }

  const tile: CatalogItemDto = {
    id: 8,
    title: 'Abdichten',
    defaultSpecification: 'zweilagig',
    defaultUnit: 'm2',
    suggestedUnitPrice: 45,
    createdFromAngebotItemId: null,
    isRetired: false,
    createdAt: '',
  };
  const tiles = (...items: CatalogItemDto[]) => ({ items, page: 1, pageSize: 24, totalCount: items.length });

  /** What the builder reads after a write that saved itself. */
  function flushSaved(change: Partial<AngebotDetailDto> = {}): void {
    http.expectOne('/api/v1/angebote/1').flush({ ...quote, version: 8, ...change });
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
    click(DE.builder.remove);

    expect(dialog()!.textContent).toContain('„Bad“ enthält 1 Leistung');
    expect(dialog()!.textContent).toContain('61.725,00');
    http.expectNone((request) => request.method === 'DELETE');

    click(DE.actions.remove, dialog()!);
    http.expectOne((request) => request.method === 'DELETE' && request.url.endsWith('/sections/11')).flush({});
    flushQuote();
  });

  it('removes an empty section without asking', () => {
    render('inspector');
    click(DE.builder.remove, host(), 1);

    expect(dialog()).toBeNull();
    http.expectOne((request) => request.url.endsWith('/sections/12')).flush({});
    flushQuote();
  });

  it('puts a new section behind the last one, also when the numbers have a gap', () => {
    render('inspector');
    click(DE.builder.addRoom);
    type('#section-title', ' Flur ');
    click(DE.actions.save, dialog()!);

    const request = http.expectOne('/api/v1/angebote/1/sections');
    expect(request.request.body).toEqual({ title: 'Flur', sortOrder: 5, expectedVersion: 7 });
    request.flush({});
    flushQuote();
  });

  it('renames a section in place, and moves one', () => {
    render('inspector');
    click(DE.builder.rename, host(), 1);
    type('#section-title', 'Wohnküche');
    click(DE.actions.save, dialog()!);
    let request = http.expectOne('/api/v1/angebote/1/sections/12');
    expect(request.request.body).toEqual({ title: 'Wohnküche', position: 2, expectedVersion: 7 });
    request.flush({});
    flushQuote();

    click(DE.builder.moveUp, host(), 1);
    request = http.expectOne('/api/v1/angebote/1/sections/12');
    expect(request.request.body).toEqual({ title: 'Küche', position: 1, expectedVersion: 7 });
    request.flush({});
    flushQuote();
  });

  it('numbers the sections as they stand, and writes quantities the German way', () => {
    render('inspector', { status: 'InReview' });

    const labels = Array.from(host().querySelectorAll('.section__head .rt-label')).map((label) => label.textContent);
    expect(labels).toEqual(['Pos. 1', 'Pos. 2']);
    expect(host().querySelector('td[data-label="Menge"]')?.textContent).toBe('1.234,5');
  });

  it('explains a quantity and a price it cannot accept, and does not send them', () => {
    render('inspector');
    click(DE.builder.ownTitle);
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
    click(DE.builder.ownTitle);
    type('#item-description', 'Streichen');
    type('#item-price', '12.5');
    click(DE.actions.save, dialog()!);
    http.expectOne('/api/v1/angebote/1/items').error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(notifier.error).toHaveBeenCalledWith(DE.errors.offline);
    expect(dialog()!.querySelector<HTMLInputElement>('#item-description')!.value).toBe('Streichen');
  });

  /** A field of a line, by the name a screen reader gives it. */
  const field = (label: string) => host().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  function enter(label: string, value: string, tag: 'input' | 'change' = 'change'): void {
    field(label).value = value;
    field(label).dispatchEvent(new Event('input'));
    if (tag === 'change') {
      field(label).dispatchEvent(new Event('change'));
    }
    fixture.detectChanges();
  }
  const QUANTITY = 'Menge: Fliesen verlegen';
  const PRICE = 'Einzelpreis in Euro: Fliesen verlegen';
  const put = () => http.expectOne('/api/v1/angebote/1/items/21');
  const state = () => host().querySelector('.state')!.textContent!.trim();

  it('saves a changed number by itself, with everything else the line says', () => {
    render('inspector');
    enter(QUANTITY, '12,5');

    const request = put();
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      description: 'Fliesen verlegen',
      specification: null,
      unitCode: 'm2',
      quantity: 12.5,
      unitPrice: 50,
      vatRate: 'Standard',
      expectedVersion: 7,
    });
    expect(state()).toBe(DE.builder.saving);
    request.flush({});
    flushSaved({ sections: [{ ...quote.sections[0], items: [{ ...item, quantity: 12.5 }] }, quote.sections[1]] });
    expect(state()).toBe(DE.builder.saved);
    expect(field(QUANTITY).value).toBe('12,5');
  });

  it('sends one write after the other, each with the version of the latest read', () => {
    render('inspector');
    enter(QUANTITY, '2');
    const first = put();
    enter(PRICE, '60');
    http.expectNone((request) => request.method === 'PUT');

    first.flush({});
    flushSaved({ version: 8, sections: [{ ...quote.sections[0], items: [{ ...item, quantity: 2 }] }, quote.sections[1]] });

    const second = put();
    expect(second.request.body).toEqual(jasmine.objectContaining({ quantity: 2, unitPrice: 60, expectedVersion: 8 }));
    second.flush({});
    flushSaved({ version: 9 });
  });

  it('sends nothing for a number that is none, and says why the quote cannot be handed over', () => {
    render('inspector');
    enter(QUANTITY, 'zwei');

    expect(field(QUANTITY).getAttribute('aria-invalid')).toBe('true');
    expect(host().textContent).toContain(DE.angebotDetail.quantityInvalid);
    expect(host().querySelector('.submit')!.textContent).toContain(DE.builder.incomplete);
  });

  it('keeps a typed number when the connection fails, and sends it again when asked to', () => {
    render('inspector');
    enter(QUANTITY, '3');
    put().error(new ProgressEvent('error'));
    fixture.detectChanges();

    expect(notifier.error).toHaveBeenCalledWith(DE.errors.offline);
    expect(field(QUANTITY).value).toBe('3');
    expect(state()).toContain(DE.builder.notSaved);
    expect(host().querySelector<HTMLButtonElement>('.submit button')!.disabled).toBeTrue();

    click(DE.actions.retry);
    const again = put();
    expect(again.request.body.quantity).toBe(3);
    again.flush({});
    flushSaved();
  });

  it('throws typed numbers away when the document has moved on, and shows the current one (D115)', () => {
    render('inspector');
    enter(QUANTITY, '3');
    put().flush({ detail: 'internal wording' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(notifier.error).toHaveBeenCalledOnceWith(DE.angebotDetail.conflictReloaded);
    flushQuote({ version: 12, sections: [{ ...quote.sections[0], items: [{ ...item, quantity: 5 }] }, quote.sections[1]] });
    expect(field(QUANTITY).value).toBe('5');
    http.expectNone((request) => request.method === 'PUT');
  });

  it('adds a service with one press on its tile, once, and never removes it that way', () => {
    render('inspector');
    openCatalog();
    click('Abdichten hinzufügen');
    click('Abdichten hinzufügen');

    const request = http.expectOne('/api/v1/angebote/1/items');
    expect(request.request.body).toEqual({
      sectionId: 11,
      catalogItemId: 8,
      description: 'Abdichten',
      specification: 'zweilagig',
      unitCode: 'm2',
      quantity: 1,
      unitPrice: 45,
      vatRate: 'Standard',
      expectedVersion: 7,
    });
    request.flush({});
    const added = { ...item, id: 22, catalogItemId: 8, description: 'Abdichten', quantity: 1 };
    flushSaved({ sections: [{ ...quote.sections[0], items: [item, added] }, quote.sections[1]] });

    click('Abdichten, steht im Angebot');
    http.expectNone((r) => r.method !== 'GET');
  });

  it('shows every section at once, and opens the catalog only where it is asked for', () => {
    render('inspector');
    expect(Array.from(host().querySelectorAll('.room__title')).map((title) => title.textContent!.trim())).toEqual(['1 Bad', '2 Küche']);
    expect(host().querySelector('app-catalog-tiles')).toBeNull();

    openCatalog(1);
    expect(host().querySelectorAll('.room')[1].querySelector('app-catalog-tiles')).not.toBeNull();
    click('Abdichten hinzufügen');
    const request = http.expectOne('/api/v1/angebote/1/items');
    expect(request.request.body.sectionId).toBe(12);
    request.flush({});
    flushSaved();

    click(DE.builder.closeCatalog);
    expect(host().querySelector('app-catalog-tiles')).toBeNull();
  });

  it('opens the catalog by itself in a quote whose only section is empty', () => {
    render('inspector', { sections: [{ ...quote.sections[1] }] });
    http.expectOne((request) => request.url === '/api/v1/catalog-items').flush(tiles(tile));
    expect(host().querySelector('app-catalog-tiles')).not.toBeNull();
  });

  it('writes an own line into the section whose button was pressed, and shows prices with their cents', () => {
    render('inspector');
    expect(field(PRICE).value).toBe('50,00');

    click(DE.builder.ownTitle, host(), 1);
    type('#item-description', 'Streichen');
    type('#item-price', '12.5');
    click(DE.actions.save, dialog()!);
    const request = http.expectOne('/api/v1/angebote/1/items');
    expect(request.request.body.sectionId).toBe(12);
    request.flush({});
    flushQuote();
  });

  it('survives a catalog that does not answer: the search can be repeated, the lines stay', fakeAsync(() => {
    render('inspector');
    openCatalog();
    const search = host().querySelector<HTMLInputElement>('app-catalog-tiles input')!;
    const catalog = () => http.expectOne((request) => request.url === '/api/v1/catalog-items');
    search.value = 'Abd';
    search.dispatchEvent(new Event('input'));
    tick(SEARCH_DELAY_MS);
    catalog().flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();

    const pick = host().querySelector('app-catalog-tiles')!;
    expect(pick.textContent).toContain(DE.states.errorTitle);
    click(DE.actions.retry, pick);
    tick(SEARCH_DELAY_MS);
    const request = catalog();
    expect(request.request.params.get('sort')).toBe('MostUsed');
    request.flush(tiles(tile));
    fixture.detectChanges();
    expect(pick.querySelectorAll('.tile').length).toBe(1);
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
