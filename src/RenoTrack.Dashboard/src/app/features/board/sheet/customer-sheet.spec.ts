import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { confirmInPlace } from '../../../../testing/confirm-in-place';
import { mapApiErrors } from '../../../../testing/map-api-errors';
import { PDF, savedPdf, whatsAppTab } from '../../../../testing/whatsapp-tab';
import { Auth, Role } from '../../../core/auth/auth';
import { addDays, isoDate } from '../../../core/format/calendar';
import { DE } from '../../../core/i18n/de';
import { Notifier } from '../../../shared/ui/notifier';
import { CustomerSheet } from './customer-sheet';

/** One customer's next step, done on the board (D162). What it sends, and what happens when half of it fails. */
describe('Customer sheet', () => {
  let fixture: ComponentFixture<CustomerSheet>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;
  let finished: number;

  const lead = { id: 3, name: 'Erika Musterfrau', phone: '+49 000 1', email: 'a@example.test', address: 'Weg 1', status: 'New', assignedInspectorId: null };
  const visit = { id: 8, leadId: 3, inspectorId: 5, inspectorName: 'Markus Weber', scheduledAt: '2026-12-01T10:00:00', completedAt: '2026-12-01T11:00:00Z', notes: null, photoCount: 0 };
  const quote = { id: 1, leadId: 3, inspectionId: 8, projectId: null, angebotNumber: 'ANG-2026-00042', status: 'InReview', grossTotal: 119, netTotal: 100, vatBreakdown: [], sections: [], version: 7 };
  const project = { id: 4, leadId: 3, customerId: 2, inspectionId: 8, customerName: 'Erika Musterfrau', status: 'Active', agreedTotal: 1000, alreadyInvoiced: 0, remaining: 1000, invoices: [] };

  function open(role: Role, key: string): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    finished = 0;
    TestBed.configureTestingModule({
      imports: [CustomerSheet],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: Auth, useValue: { role: signal<Role | null>(role) } },
        { provide: Notifier, useValue: notifier },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CustomerSheet);
    fixture.componentRef.setInput('key', key);
    fixture.componentRef.setInput('item', null);
    fixture.componentInstance.finished.subscribe(() => finished++);
    fixture.detectChanges();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  function answer(url: string, body: object | null, status = 200): void {
    http.expectOne((request) => request.url === `/api/v1${url}`).flush(body, { status, statusText: 'x' });
    fixture.detectChanges();
  }
  const button = (label: string) =>
    Array.from(host().querySelectorAll('button')).find((candidate) => candidate.textContent?.trim().startsWith(label))!;
  const main = () => host().querySelector<HTMLButtonElement>('.rt-step__buttons app-confirm-button .main')!;
  const confirm = () => confirmInPlace(main, () => fixture.detectChanges());
  const byWhatsApp = () => confirmInPlace(() => host().querySelectorAll<HTMLButtonElement>('app-send-choice .main, app-send-choice button')[1], () => fixture.detectChanges());
  function type(selector: string, value: string): void {
    const field = host().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  function openQuote(role: Role, change: object = {}, contact: object = {}): void {
    open(role, 'angebot-1');
    answer('/angebote/1', { ...quote, ...change });
    answer('/leads/3', { ...lead, status: 'AngebotInProgress', ...contact });
    answer('/leads/3/inspections', [visit]);
  }
  function openProject(customer: object = {}): void {
    open('admin', 'projekt-4');
    answer('/projects/4', project);
    answer('/leads/3', { ...lead, status: 'Won' });
    answer('/leads/3/inspections', [visit]);
    answer('/customers/2', { id: 2, address: 'Weg 1', hasEmail: true, ...customer });
  }
  function writeInvoice(): void {
    button('30 %').click();
    type('[formControlName=description]', '1. Abschlag');
    type('[formControlName=servicePeriodStart]', '2026-10-01');
  }

  it('approves and sends with one button, the approval with the version it has read (D115)', () => {
    openQuote('admin');
    confirm();

    const approval = http.expectOne('/api/v1/angebote/1/approve');
    expect(approval.request.body).toEqual({ expectedVersion: 7 });
    http.expectNone('/api/v1/angebote/1/send');
    approval.flush({});
    answer('/angebote/1/send', {});
    expect(notifier.success).toHaveBeenCalledWith(DE.angebotDetail.sent);
    expect(finished).toBe(1);
  });

  it('says that the quote is approved when only the sending failed, and approves nothing twice', () => {
    openQuote('admin');
    confirm();
    answer('/angebote/1/approve', {});
    answer('/angebote/1/send', null, 500);

    expect(notifier.error).toHaveBeenCalledOnceWith(DE.sheet.approvedNotSent);
    expect(finished).toBe(1);
  });

  it('asks for a missing email address before it approves anything', () => {
    openQuote('admin', {}, { email: null });
    expect(button('E-Mail fehlt').disabled).toBeTrue();

    type('#gap-email', 'neu@example.test');
    confirm();
    const contact = http.expectOne('/api/v1/leads/3');
    expect(contact.request.method).toBe('PUT');
    expect(contact.request.body).toEqual({ name: lead.name, phone: lead.phone, email: 'neu@example.test', address: lead.address });
    http.expectNone('/api/v1/angebote/1/approve');
    contact.flush({});
    answer('/angebote/1/approve', {});
    answer('/angebote/1/send', {});
  });

  it('sends a quote by WhatsApp to a customer without an email address (D163)', () => {
    const tab = whatsAppTab();
    const saved = savedPdf();
    openQuote('admin', {}, { email: null });
    byWhatsApp();
    http.expectNone('/api/v1/leads/3');
    answer('/angebote/1/approve', {});
    const sending = http.expectOne(({ url }) => url === '/api/v1/angebote/1/send');
    expect(sending.request.params.get('channel')).toBe('WhatsApp');
    sending.flush({});
    answer('/angebote/1/whatsapp-message', { phone: '0151 0000000', text: 'Hallo' });
    answer('/angebote/1/document', PDF);
    expect(saved).toHaveBeenCalledTimes(1);

    expect(tab.location.href).toBe('https://wa.me/491510000000?text=Hallo');
    expect(notifier.success).toHaveBeenCalledWith(DE.whatsApp.quoteReady);
    expect(finished).toBe(1);
  });

  it('creates an invoice and sends it by WhatsApp, the only way for a customer without email (D163)', () => {
    const tab = whatsAppTab();
    const saved = savedPdf();
    openProject({ hasEmail: false });
    writeInvoice();
    expect(button(DE.whatsApp.noEmail).disabled).toBeTrue();
    byWhatsApp();
    answer('/projects/4/invoices', { id: 9 });
    const sending = http.expectOne(({ url }) => url === '/api/v1/invoices/9/send');
    expect(sending.request.params.get('channel')).toBe('WhatsApp');
    sending.flush({ id: 9 });
    answer('/invoices/9/whatsapp-message', { phone: '0151 0000000', text: 'Hallo' });
    answer('/invoices/9/document', PDF);
    expect(saved).toHaveBeenCalledTimes(1);

    expect(tab.location.href).toContain('https://wa.me/491510000000');
    expect(finished).toBe(1);
  });

  it('offers the Bauleitung no approval of its own quote (§3)', () => {
    openQuote('inspector');
    expect(host().querySelector('app-confirm-button')).toBeNull();
    http.verify();
  });

  it('creates an invoice and sends it', () => {
    openProject();
    writeInvoice();
    confirm();

    const request = http.expectOne('/api/v1/projects/4/invoices');
    expect(request.request.body).toEqual(jasmine.objectContaining({ grossAmount: 300, description: '1. Abschlag' }));
    request.flush({ id: 9 });
    answer('/invoices/9/send', {});
    expect(finished).toBe(1);
  });

  it('waits for the date of the work, unless the invoice is an advance payment (D167)', () => {
    openProject();
    writeInvoice();
    type('[formControlName=servicePeriodStart]', '');
    expect(button(DE.projectDetail.servicePeriodMissing).disabled).toBeTrue();

    host().querySelector<HTMLInputElement>('[formControlName=advance]')!.click();
    fixture.detectChanges();
    confirm();
    const { body } = http.expectOne('/api/v1/projects/4/invoices').request;
    expect([body.servicePeriodStart, body.servicePeriodEnd]).toEqual([null, null]);
  });

  it('leaves the sheet when only the sending of a new invoice failed, so that no second one is created', () => {
    openProject();
    writeInvoice();
    confirm();
    answer('/projects/4/invoices', { id: 9 });
    answer('/invoices/9/send', null, 500);

    expect(notifier.error).toHaveBeenCalledOnceWith(DE.sheet.createdNotSent);
    expect(finished).toBe(1);
  });

  it('shows the appointment as it stands and moves it with the time exactly as it was read (D121)', () => {
    const day = isoDate(addDays(new Date(), 3));
    open('admin', 'lead-3');
    answer('/leads/3', { ...lead, status: 'InspectionScheduled' });
    answer('/leads/3/inspections', [{ ...visit, completedAt: null, scheduledAt: `${day}T09:15:00` }]);
    answer('/users', [{ id: 5, name: 'Markus Weber', isActive: true }]);
    answer('/inspections', []);

    const save = () => host().querySelector<HTMLButtonElement>('app-visit-step .rt-button--primary')!;
    expect(host().querySelector<HTMLInputElement>('input[type=time]')!.value).toBe('09:15');
    expect(save().disabled).toBeTrue();

    button('13:00').click();
    fixture.detectChanges();
    save().click();
    const request = http.expectOne('/api/v1/inspections/8/appointment');
    expect(request.request.body).toEqual({ scheduledAt: `${day}T13:00`, expectedScheduledAt: `${day}T09:15:00` });
  });

  it('does not open an invoice for the Bauleitung, and asks the server for nothing (§5)', () => {
    open('inspector', 'rechnung-4-9');
    expect(host().textContent).toContain(DE.states.errorTitle);
    http.verify();
  });
});
