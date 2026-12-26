import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NotificationDeliveryDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { MailStatus } from './mail-status';

const mail = (change: Partial<NotificationDeliveryDto>): NotificationDeliveryDto => ({
  id: 7,
  notificationType: 'InvoiceReady',
  entityType: 'Invoice',
  entityId: 3,
  status: 'Sent',
  recipient: 'kunde@example.test',
  createdAt: '2026-12-26T02:27:08Z',
  lastAttemptAt: '2026-12-26T02:27:20Z',
  attemptCount: 1,
  sentAt: '2026-12-26T02:27:20Z',
  failureType: null,
  failureMessage: null,
  reference: null,
  customerName: null,
  projectId: null,
  ...change,
});

describe('MailStatus — was the customer sent the document? (D161)', () => {
  let fixture: ComponentFixture<MailStatus>;
  let http: HttpTestingController;

  function render(role: Role, items: NotificationDeliveryDto[] = []): void {
    TestBed.configureTestingModule({
      imports: [MailStatus],
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: Auth, useValue: { role: () => role } }],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(MailStatus);
    fixture.componentRef.setInput('entityType', 'Invoice');
    fixture.componentRef.setInput('entityId', 3);
    fixture.componentRef.setInput('state', 'Sent');
    fixture.detectChanges();
    if (role === 'admin') {
      const request = http.expectOne((r) => r.url === '/api/v1/notification-deliveries');
      expect(request.request.params.get('entityType')).toBe('Invoice');
      expect(request.request.params.get('entityId')).toBe('3');
      request.flush({ items, page: 1, pageSize: 25, totalCount: items.length });
      fixture.detectChanges();
    }
  }

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const button = (): HTMLButtonElement | null => (fixture.nativeElement as HTMLElement).querySelector('button');

  afterEach(() => http.verify());

  it('says when and to whom', () => {
    render('admin', [mail({})]);
    expect(text()).toContain('E-Mail gesendet');
    expect(text()).toContain('kunde@example.test');
    expect(button()).toBeNull();
  });

  it('offers to send a failed email again, and shows how that ended', () => {
    render('admin', [mail({ status: 'Failed', sentAt: null })]);
    expect(text()).toContain('E-Mail nicht gesendet');

    button()!.click();
    http.expectOne('/api/v1/notification-deliveries/7/retry').flush(mail({}));
    fixture.detectChanges();
    expect(text()).toContain('E-Mail gesendet');
  });

  it('does not take an internal email for the one to the customer', () => {
    render('admin', [mail({ notificationType: 'AngebotDecision' })]);
    expect(text().trim()).toBe('');
  });

  it('asks nothing for site management', () => {
    render('inspector');
    http.expectNone(() => true);
    expect(text().trim()).toBe('');
  });
});
