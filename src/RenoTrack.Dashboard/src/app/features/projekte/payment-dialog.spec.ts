import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { confirmInPlace } from '../../../testing/confirm-in-place';
import { Auth, Role } from '../../core/auth/auth';
import { DE } from '../../core/i18n/de';
import { InvoicesPage } from '../workspaces/invoices-page';

/** Recording a payment from the list of invoices (**D158**), as it is done with a bank statement in hand. */
describe('Invoices page — record a payment', () => {
  let fixture: ComponentFixture<InvoicesPage>;
  let http: HttpTestingController;

  const invoice = (id: number, status: string) => ({
    id,
    invoiceNumber: `RE-2026-0000${id}`,
    projectId: 4,
    customerId: 2,
    customerName: 'Erika Musterfrau',
    status,
    issueDate: '2026-12-01T09:00:00Z',
    dueDate: '2026-12-15',
    netAmount: 1000,
    vatAmount: 190,
    grossAmount: 1190,
    paidAt: null,
    voidReason: null,
    isOverdue: false,
  });

  const host = () => fixture.nativeElement as HTMLElement;
  const buttons = (label: string) =>
    Array.from(host().querySelectorAll('button')).filter((b) => b.textContent?.trim() === label);

  function answer(items = [invoice(1, 'Sent'), invoice(2, 'Draft'), invoice(3, 'Paid')]): void {
    http
      .expectOne((r) => r.url === '/api/v1/invoices')
      .flush({ items, totalCount: items.length, page: 1, pageSize: 25 });
    http.expectOne((r) => r.url.includes('receivables')).flush(null, { status: 500, statusText: 'x' });
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [InvoicesPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Auth, useValue: { role: signal<Role>('admin') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(InvoicesPage);
    fixture.detectChanges();
    answer();
  });
  afterEach(() => http.verify());

  it('offers it only for an invoice that was sent and is not paid', () => {
    expect(buttons(DE.projectDetail.markPaid).length).toBe(1);
  });

  it('names the invoice, records the payment and reads the list and the sums again', () => {
    buttons(DE.projectDetail.markPaid)[0].click();
    fixture.detectChanges();

    const dialog = host().querySelector('dialog[open]')!;
    expect(dialog.textContent).toContain('RE-2026-00001');
    expect(dialog.textContent).toContain('Erika Musterfrau');
    expect(dialog.textContent).toContain('1.190,00');

    confirmInPlace(() => dialog.querySelector<HTMLButtonElement>('app-confirm-button button')!, () => fixture.detectChanges());
    const request = http.expectOne('/api/v1/invoices/1/mark-paid');
    expect(request.request.body.method).toBe('BankTransfer');
    expect(request.request.body.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    request.flush({});
    fixture.detectChanges();

    answer([invoice(1, 'Paid')]);
    expect(host().querySelector('dialog[open]')).toBeNull();
    expect(buttons(DE.projectDetail.markPaid).length).toBe(0);
  });
});
