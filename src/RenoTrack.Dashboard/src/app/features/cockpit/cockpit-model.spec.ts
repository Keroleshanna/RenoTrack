import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { DashboardSummaryDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { EN } from '../../core/i18n/en';
import { I18n, LANG_STORAGE_KEY } from '../../core/i18n/i18n';
import { CockpitData } from './cockpit';
import { CockpitModel } from './cockpit-model';

/**
 * The Cockpit's composition: which figures each role gets, that each figure is the server's own, that
 * its link leads to the same rows, and that one failed request costs one panel.
 */
describe('CockpitModel', () => {
  let model: CockpitModel;
  let http: HttpTestingController;
  let auth: Auth;

  const now = new Date(2026, 7, 14, 9, 0);

  const summary: DashboardSummaryDto = {
    leads: { New: 4, InspectionScheduled: 8, InspectionDone: 2, AngebotInProgress: 1, AngebotSent: 5, Won: 3, Lost: 1 },
    inReview: { count: 2, gross: 2_000 },
    awaitingDecision: { count: 5, gross: 50_000 },
    followUpDue: { count: 3, gross: 30_000 },
    draftAngebote: 6,
    changesRequestedAngebote: 1,
    awaitingProject: { count: 2, gross: 1_500 },
    overdueVisits: 7,
    activeProjects: 9,
    receivables: {
      year: 2026,
      draftGross: 900,
      draftCount: 1,
      openGross: 30_000,
      openCount: 3,
      overdueGross: 12_000,
      overdueCount: 2,
      issuedGross: 100_000,
      issuedCount: 10,
      paidGross: 70_000,
      voidedGross: 0,
    },
  };

  const visit = {
    leadId: 1,
    leadName: 'Maria Weber',
    leadAddress: null,
    leadPhone: null,
    inspectorId: 2,
    inspectorName: 'Ines Bau',
    notes: null,
    completedAt: null,
    photoCount: 0,
    leadStatus: 'InspectionScheduled',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    model = TestBed.inject(CockpitModel);
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(Auth);
  });

  afterEach(() => {
    localStorage.removeItem(LANG_STORAGE_KEY);
    http.verify();
  });

  function load(role: Role, answers: Record<string, unknown> = {}): { data: CockpitData; urls: string[] } {
    spyOn(auth, 'role').and.returnValue(role);
    let data: CockpitData | undefined;
    model.fetch(now).subscribe((result) => (data = result));

    const urls: string[] = [];
    const all: Record<string, unknown> = {
      '/api/v1/dashboard/summary':
        role === 'admin' ? summary : { ...summary, receivables: null, awaitingProject: null },
      '/api/v1/inspections': [],
      '/api/v1/projects': { items: [], page: 1, pageSize: 6, totalCount: 0 },
      '/api/v1/backup': { configured: true, recent: [], isOverdue: false, verified: null },
      '/api/v1/notification-deliveries': { items: [], page: 1, pageSize: 1, totalCount: 0 },
      ...answers,
    };
    for (const request of http.match(() => true)) {
      urls.push(request.request.url);
      const answer = all[request.request.url];
      if (answer === 'fails') {
        request.flush(null, { status: 500, statusText: 'Server Error' });
      } else {
        request.flush(answer as object);
      }
    }
    return { data: data!, urls };
  }

  it('makes five requests for the office and never counts by paging a list', () => {
    const { urls } = load('admin');

    expect(urls.sort()).toEqual([
      '/api/v1/backup',
      '/api/v1/dashboard/summary',
      '/api/v1/inspections',
      '/api/v1/notification-deliveries',
      '/api/v1/projects',
    ]);
  });

  it('puts emails that never left before everything else', () => {
    const { data } = load('admin', {
      '/api/v1/notification-deliveries': { items: [], page: 1, pageSize: 1, totalCount: 2 },
    });

    const first = model.compose(data).decisions[0];
    expect(first.id).toBe('mails-failed');
    expect(first.count).toBe(2);
    expect(first.queryParams).toEqual({ status: 'Failed' });
  });

  it('shows site management no money and asks for none', () => {
    const { data, urls } = load('inspector');
    const cockpit = model.compose(data);

    expect(urls.some((url) => url.includes('invoices') || url.includes('backup') || url.includes('notification'))).toBeFalse();
    expect(cockpit.kpis.some((kpi) => kpi.value.includes('€'))).toBeFalse();
    expect(cockpit.decisions.some((entry) => entry.value?.includes('€'))).toBeFalse();
  });

  it('prints the sums the server counted, whatever the size of a page', () => {
    const { kpis, decisions } = model.compose(load('admin').data);

    expect(kpis.find((kpi) => kpi.id === 'open-quotes')!.value).toContain('50.000');
    expect(kpis.find((kpi) => kpi.id === 'outstanding')!.value).toContain('30.000');
    expect(decisions.find((entry) => entry.id === 'follow-up')!.value).toContain('30.000');
  });

  it('links every count to the list filtered by the same rule', () => {
    const { decisions } = model.compose(load('admin').data);

    const target = Object.fromEntries(decisions.map((entry) => [entry.id, [entry.route[0], entry.queryParams]]));
    expect(target).toEqual({
      'awaiting-project': ['/angebote', { awaitingProject: 'true' }],
      'quotes-to-approve': ['/angebote', { status: 'InReview' }],
      'invoices-overdue': ['/rechnungen', { overdue: 'true' }],
      'visits-overdue': ['/besichtigungen', { view: 'overdue' }],
      'leads-to-schedule': ['/leads', { status: 'New' }],
      'follow-up': ['/angebote', { followUpDue: 'true' }],
      'awaiting-customer': ['/angebote', { status: 'Sent' }],
    });
  });

  it('counts unstarted quotes and drafts apart, because they are two lists', () => {
    const { decisions, kpis } = model.compose(load('inspector').data);

    expect(decisions.find((entry) => entry.id === 'quotes-to-write')!.count).toBe(2);
    expect(decisions.find((entry) => entry.id === 'drafts-to-finish')!.count).toBe(6);
    expect(kpis.find((kpi) => kpi.id === 'quotes-to-write')!.value).toBe('2');
  });

  it('omits what has nothing in it', () => {
    const { decisions } = model.compose(
      load('admin', { '/api/v1/dashboard/summary': { ...summary, overdueVisits: 0 } }).data,
    );

    expect(decisions.some((entry) => entry.id === 'visits-overdue')).toBeFalse();
  });

  it('warns the office about an old backup, and only where backups are set up', () => {
    const { data } = load('admin', {
      '/api/v1/backup': { configured: true, recent: [], isOverdue: true, verified: null },
    });

    const warned = (d: CockpitData) => model.compose(d).decisions.some((entry) => entry.id === 'backup-overdue');
    expect(warned(data)).toBeTrue();
    expect(
      warned({ ...data, backup: { value: { configured: false, recent: [], isOverdue: true, verified: null } } }),
    ).toBeFalse();
  });

  it('keeps the rest of the page when one request fails', () => {
    const { data } = load('admin', { '/api/v1/projects': 'fails' });
    const cockpit = model.compose(data);

    expect(data.projects.error).toBeTruthy();
    expect(cockpit.projects).toBeNull();
    expect(cockpit.kpis.length).toBe(5);
    expect(cockpit.schedule).not.toBeNull();
  });

  it('claims no figure when the summary fails', () => {
    const cockpit = model.compose(load('admin', { '/api/v1/dashboard/summary': 'fails' }).data);

    expect(cockpit.kpis).toEqual([]);
    expect(cockpit.pipeline).toBeNull();
  });

  it('splits one request for the week into today and tomorrow', () => {
    const { data } = load('admin', {
      '/api/v1/inspections': [
        { ...visit, id: 1, scheduledAt: '2026-08-14T08:30:00' },
        { ...visit, id: 2, scheduledAt: '2026-08-15T10:00:00' },
        { ...visit, id: 3, scheduledAt: '2026-08-18T10:00:00' },
      ],
    });
    const { schedule } = model.compose(data);

    expect(schedule!.today.map((slot) => [slot.id, slot.time, slot.inspector])).toEqual([[1, '08:30', 'Ines Bau']]);
    expect(schedule!.tomorrow.map((slot) => slot.id)).toEqual([2]);
  });

  /** The old chart divided one stage's count by the one before it and printed 200 %. */
  it('prints no rate between stages, and a success rate over decided enquiries only', () => {
    const { pipeline } = model.compose(load('admin').data);

    expect(pipeline!.stages.map((row) => row.count)).toEqual([4, 8, 2, 1, 5, 3]);
    expect(JSON.stringify(pipeline!.stages)).not.toContain('%');
    expect(pipeline!.successRate).toContain('75 %');
    expect(pipeline!.successRate).toContain('3 von 4');
  });

  it('rewrites its labels in the new language without loading again', () => {
    const { data } = load('admin');
    TestBed.inject(I18n).use('en');

    expect(model.compose(data).kpis.map((kpi) => kpi.label)).toContain(EN.cockpit.kpi.outstanding);
  });
});
