import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { mapApiErrors } from '../../testing/map-api-errors';
import { DE } from '../core/i18n/de';
import { SEARCH_DELAY_MS } from '../shared/ui/search-field';
import { GlobalSearch } from './global-search';

/** One search over every kind of record a role may read (D134). */
describe('GlobalSearch', () => {
  let fixture: ComponentFixture<GlobalSearch>;
  let http: HttpTestingController;

  const none = { items: [], page: 1, pageSize: 5, totalCount: 0 };
  const answer = {
    leads: {
      ...none,
      items: [{ id: 3, name: 'Erika Musterfrau', phone: '+49 000 1', address: 'Teststr. 1', email: null, status: 'New' }],
      totalCount: 12,
    },
    angebote: none,
    projects: none,
    invoices: {
      ...none,
      items: [{ id: 8, invoiceNumber: 'RE-1', projectId: 5, customerName: 'Erika', status: 'Sent', isOverdue: true, grossAmount: 119 }],
      totalCount: 1,
    },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GlobalSearch],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GlobalSearch);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  const host = () => fixture.nativeElement as HTMLElement;
  function type(term: string): void {
    const field = host().querySelector<HTMLInputElement>('input')!;
    field.value = term;
    field.dispatchEvent(new Event('input'));
    tick(SEARCH_DELAY_MS);
    fixture.detectChanges();
  }
  function open(): void {
    host().querySelector<HTMLButtonElement>('.trigger')!.click();
    fixture.detectChanges();
  }
  function request(term: string): TestRequest {
    return http.expectOne((r) => r.url === '/api/v1/search' && r.params.get('searchTerm') === term);
  }
  const text = () => host().textContent ?? '';

  it('groups what it found, links an invoice to its project, and says how many more there are', fakeAsync(() => {
    open();
    type('Erika');
    request('Erika').flush(answer);
    fixture.detectChanges();

    const links = Array.from(host().querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/leads/3', '/leads?q=Erika', '/projekte/5']);
    expect(text()).toContain('+49 000 1 · Teststr. 1');
    expect(text()).toContain('Überfällig');
    // Kinds without a hit are left out.
    expect(host().querySelectorAll('h3').length).toBe(2);
  }));

  it('asks only from two characters on, and says so', fakeAsync(() => {
    open();
    type('E');

    expect(text()).toContain('mindestens 2 Zeichen');
    http.expectNone(() => true);
  }));

  it('shows the answer to the last question only', fakeAsync(() => {
    open();
    type('Er');
    const first = request('Er');
    type('Erika');
    expect(first.cancelled).toBeTrue();
    request('Erika').flush({ ...answer, leads: none, invoices: null });
    fixture.detectChanges();

    expect(text()).toContain('Nichts gefunden zu „Erika“');
  }));

  it('can be asked again after a failure', fakeAsync(() => {
    open();
    type('Erika');
    request('Erika').error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(text()).toContain(DE.states.errorTitle);

    Array.from(host().querySelectorAll('button')).find((b) => b.textContent?.trim() === DE.actions.retry)!.click();
    request('Erika').flush(answer);
    fixture.detectChanges();
    expect(text()).toContain('Erika Musterfrau');
  }));

  it('opens with Ctrl K, but never over another dialog', () => {
    const press = () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
      fixture.detectChanges();
    };
    const other = document.createElement('dialog');
    document.body.append(other);
    other.showModal();
    press();
    expect(host().querySelector('dialog[open]')).toBeNull();

    other.remove();
    press();
    expect(host().querySelector('dialog[open]')).not.toBeNull();
  });
});
