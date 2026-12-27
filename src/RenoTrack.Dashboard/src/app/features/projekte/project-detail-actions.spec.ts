import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { mapApiErrors } from '../../../testing/map-api-errors';
import { ProjectStatusDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { DE } from '../../core/i18n/de';
import { Notifier } from '../../shared/ui/notifier';
import { ProjectDetailPage } from './project-detail-page';

/** Completing a Project, and writing an invoice that is too high or worth nothing. */
describe('Project detail — completion and new invoices', () => {
  let fixture: ComponentFixture<ProjectDetailPage>;
  let http: HttpTestingController;
  let notifier: jasmine.SpyObj<Notifier>;

  function project(status: ProjectStatusDto) {
    return {
      id: 1,
      status,
      agreedTotal: 1000,
      createdAt: '2026-10-03T08:00:00Z',
      completedAt: null,
      customerId: 7,
      customerName: 'Erika Musterfrau',
      leadId: 3,
      inspectionId: null,
      angebotId: 5,
      angebotNumber: 'ANG-2026-00001',
      alreadyInvoiced: 700,
      remaining: 300,
      invoices: [],
    };
  }

  function render(status: ProjectStatusDto = 'Active'): void {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    TestBed.configureTestingModule({
      imports: [ProjectDetailPage],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: '1' }) } } },
        { provide: Auth, useValue: { role: signal<Role | null>('admin') } },
        { provide: Notifier, useValue: notifier },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProjectDetailPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/projects/1').flush(project(status));
    fixture.detectChanges();
    http.expectOne('/api/v1/customers/7').flush({ id: 7, leadId: 3, name: 'x', address: 'y' });
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const host = () => fixture.nativeElement as HTMLElement;
  const openDialog = () => host().querySelector<HTMLDialogElement>('dialog[open]');

  function click(label: string, within: HTMLElement = host()): void {
    Array.from(within.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.trim() === label)!
      .click();
    fixture.detectChanges();
  }

  it('asks before completing', () => {
    render();
    click(DE.projectDetail.completeProject);

    expect(openDialog()?.textContent).toContain(DE.projectDetail.completeTitle);
    http.expectNone('/api/v1/projects/1/complete');
  });

  it('offers the override only for unfinished invoicing', () => {
    render();
    click(DE.projectDetail.completeProject);
    click(DE.projectDetail.completeProject, openDialog()!);
    http
      .expectOne('/api/v1/projects/1/complete')
      .flush({ status: 409, code: 'ProjectNotReadyToComplete' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(openDialog()?.textContent).toContain(DE.projectDetail.overrideTitle);
  });

  it('reports any other conflict as itself, and never asks for a justification for it', () => {
    render();
    click(DE.projectDetail.completeProject);
    click(DE.projectDetail.completeProject, openDialog()!);
    http
      .expectOne('/api/v1/projects/1/complete')
      .flush({ status: 409, code: 'ProjectCompleted' }, { status: 409, statusText: 'Conflict' });
    http.expectOne('/api/v1/projects/1').flush(project('Completed'));
    fixture.detectChanges();

    expect(openDialog()).toBeNull();
    expect(notifier.error).toHaveBeenCalledOnceWith(DE.errors.conflicts.ProjectCompleted);
  });

  function type(selector: string, value: string): void {
    const field = host().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
  }

  it('warns while an invoice above the remaining amount is being written, and still allows it', () => {
    render();
    click(DE.projectDetail.addInvoice);
    expect(openDialog()!.textContent).not.toContain(DE.projectDetail.amountExceedsRemaining);

    type('#invoice-amount', '3000');
    expect(openDialog()!.textContent).toContain(DE.projectDetail.amountExceedsRemaining);

    type('#invoice-description', 'Schlussrechnung');
    type('#invoice-service-start', '2026-10-01');
    click(DE.actions.create, openDialog()!);
    expect(http.expectOne('/api/v1/projects/1/invoices').request.body.grossAmount).toBe(3000);
  });

  it('refuses an invoice of nothing, or of a fraction of a cent, at the field', () => {
    render();
    click(DE.projectDetail.addInvoice);
    type('#invoice-description', 'Schlussrechnung');
    type('#invoice-service-start', '2026-10-01');

    for (const amount of ['0', '10.005', '']) {
      type('#invoice-amount', amount);
      click(DE.actions.create, openDialog()!);
      expect(openDialog()!.textContent).withContext(amount).toContain(DE.projectDetail.amountInvalid);
    }
    http.expectNone('/api/v1/projects/1/invoices');
  });

  it('offers no new invoice on a completed Project', () => {
    render('Completed');

    const buttons = Array.from(host().querySelectorAll('button')).map((button) => button.textContent?.trim());
    expect(buttons).not.toContain(DE.projectDetail.addInvoice);
  });
});
