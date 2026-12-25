import { Injectable, inject } from '@angular/core';
import { formatNumber } from '@angular/common';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth, Role } from '../../core/auth/auth';
import { addDays, isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { FunnelRow } from '../../shared/charts/charts';
import {
  BackupStatusDto,
  DashboardSummaryDto,
  FOLLOW_UP_DAYS,
  InspectionDetailDto,
  LeadStatusDto,
  PagedResult,
  ProjectListItemDto,
} from '../../core/api/contracts';

/** A headline figure, already formatted for the active language. */
export interface Kpi {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint: string;
  readonly alarming?: boolean;
  readonly route: readonly unknown[];
  readonly queryParams?: Readonly<Record<string, string>>;
}

/** One thing waiting on this user. Every entry routes somewhere real. */
export interface Decision {
  readonly id: string;
  readonly severity: 'high' | 'medium' | 'info';
  /** How many, or null for something that is not counted. */
  readonly count: number | null;
  readonly title: string;
  readonly hint: string;
  readonly value: string | null;
  readonly route: readonly unknown[];
  readonly queryParams?: Readonly<Record<string, string>>;
}

export interface Appointment {
  readonly id: number;
  readonly time: string;
  readonly customer: string;
  readonly address: string;
  /** Who goes. Null for an Inspector, whose plan holds only their own visits. */
  readonly inspector: string | null;
  readonly done: boolean;
}

export interface Schedule {
  readonly today: readonly Appointment[];
  readonly tomorrow: readonly Appointment[];
}

export interface ProjectRow {
  readonly id: number;
  readonly customer: string;
  readonly angebotNumber: string;
  readonly status: string;
  readonly agreed: string;
}

export interface Pipeline {
  readonly stages: readonly FunnelRow[];
  readonly successRate: string | null;
}

/** One independently loaded part of the page: its content, or why there is none. */
export type Part<T> = { readonly value: T; readonly error?: never } | { readonly value?: never; readonly error: string };

/** Everything the Cockpit loads from the API, before any label is written. */
export interface CockpitData {
  readonly role: Role;
  readonly summary: Part<DashboardSummaryDto>;
  /** Every visit from today through the next seven days. */
  readonly week: Part<readonly InspectionDetailDto[]>;
  readonly projects: Part<PagedResult<ProjectListItemDto>>;
  /** Null for an Inspector, who has no part in backups. */
  readonly backup: Part<BackupStatusDto> | null;
  readonly now: Date;
}

export interface Cockpit {
  readonly kpis: readonly Kpi[];
  readonly decisions: readonly Decision[];
  readonly pipeline: Pipeline | null;
  readonly schedule: Schedule | null;
  readonly projects: readonly ProjectRow[] | null;
}

/** Projects listed on the page. The rest are one click away. */
const PROJECT_ROWS = 6;

const PIPELINE = ['New', 'InspectionScheduled', 'InspectionDone', 'AngebotInProgress', 'AngebotSent', 'Won'] as const;

/**
 * Builds the Cockpit from the real API.
 *
 * ## Role is a change of priority, not a change of product
 *
 * Verwaltung and Bauleitung see the same screen with different content in the same slots.
 * `PermissionMatrix.md` decides which is which: §5 makes every Invoice action Admin-only, so the server
 * leaves money out of an Inspector's summary, and this class never asks for it separately.
 *
 * ## Every figure is one the server counted
 *
 * The counts and sums come from one summary (D129), which counts whole tables. Summing a page of rows
 * here once under-reported everything past the first page. Each count also links to a list filtered by
 * the same rule, so the number and the list can never disagree.
 *
 * ## Each part loads on its own
 *
 * One failed request costs its own panel and nothing else. A manager who cannot see the project list
 * can still see today's visits.
 */
@Injectable({ providedIn: 'root' })
export class CockpitModel {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly errors = inject(ErrorMessages);
  private readonly i18n = inject(I18n);

  /** Loads the data only; labels are written by {@link compose}. Never fails: see {@link Part}. */
  fetch(now = new Date()): Observable<CockpitData> {
    const role = this.auth.role() ?? 'inspector';

    return forkJoin({
      summary: this.part(this.api.dashboardSummary()),
      week: this.part(this.api.inspections(now, addDays(now, 7))),
      projects: this.part(this.api.projects({ status: 'Active', page: 1, pageSize: PROJECT_ROWS })),
      backup: role === 'admin' ? this.part(this.api.backupStatus()) : of(null),
    }).pipe(map((parts) => ({ role, now, ...parts })));
  }

  /**
   * Turns the loaded data into the Cockpit's labels and figures. Side-effect free, so the page can call
   * it inside a `computed`: it reads the current language, and switching language redraws the Cockpit
   * without loading anything again.
   */
  compose(d: CockpitData): Cockpit {
    const summary = d.summary.value;
    const week = d.week.value;
    const today = week?.filter((visit) => isOn(visit, d.now)) ?? null;

    return {
      kpis: d.role === 'admin' ? this.adminKpis(summary) : this.inspectorKpis(summary, week, today),
      decisions: d.role === 'admin' ? this.adminDecisions(summary, d.backup?.value) : this.inspectorDecisions(summary, today),
      pipeline: summary ? this.pipeline(summary) : null,
      schedule:
        week && today
          ? {
              today: today.map((visit) => this.appointment(visit, d.role)),
              tomorrow: week
                .filter((visit) => isOn(visit, addDays(d.now, 1)))
                .map((visit) => this.appointment(visit, d.role)),
            }
          : null,
      projects:
        d.projects.value?.items.map((project) => ({
          id: project.id,
          customer: project.customerName,
          angebotNumber: project.angebotNumber,
          status: project.status,
          agreed: this.i18n.wholeEuros(project.agreedTotal),
        })) ?? null,
    };
  }

  private part<T>(request: Observable<T>): Observable<Part<T>> {
    return request.pipe(
      map((value): Part<T> => ({ value })),
      catchError((error: unknown) => of<Part<T>>({ error: this.errors.for(error) })),
    );
  }

  // -----------------------------------------------------------------------------------------------

  private adminKpis(summary: DashboardSummaryDto | undefined): readonly Kpi[] {
    const money = summary?.receivables;
    if (!summary || !money) {
      return [];
    }
    const t = this.i18n.t().cockpit.kpi;

    return [
      {
        id: 'revenue',
        label: this.i18n.format(t.revenue, money.year),
        value: this.i18n.wholeEuros(money.paidGross),
        hint: t.revenueHint,
        route: ['/rechnungen'],
        queryParams: { status: 'Paid' },
      },
      {
        id: 'open-quotes',
        label: t.openQuotes,
        value: this.i18n.wholeEuros(summary.awaitingDecision.gross),
        hint: t.openQuotesHint,
        route: ['/angebote'],
        queryParams: { status: 'Sent' },
      },
      {
        id: 'outstanding',
        label: t.outstanding,
        value: this.i18n.wholeEuros(money.openGross),
        hint: t.outstandingHint,
        route: ['/rechnungen'],
        queryParams: { status: 'Sent' },
      },
      {
        id: 'overdue',
        label: t.overdue,
        value: this.i18n.wholeEuros(money.overdueGross),
        hint: t.overdueHint,
        alarming: money.overdueCount > 0,
        route: ['/rechnungen'],
        queryParams: { overdue: 'true' },
      },
      this.projectsKpi(summary),
    ];
  }

  /** Site management's row. No money anywhere: §5 gives them no Invoice permission. */
  private inspectorKpis(
    summary: DashboardSummaryDto | undefined,
    week: readonly InspectionDetailDto[] | undefined,
    today: readonly InspectionDetailDto[] | null,
  ): readonly Kpi[] {
    if (!summary) {
      return [];
    }
    const t = this.i18n.t().cockpit.kpi;

    return [
      {
        id: 'today',
        label: t.today,
        value: today ? this.count(openVisits(today)) : '–',
        hint: t.todayHint,
        route: ['/besichtigungen'],
      },
      {
        id: 'quotes-to-write',
        label: t.quotesToWrite,
        value: this.count(summary.leads.InspectionDone),
        hint: t.quotesToWriteHint,
        route: ['/leads'],
        queryParams: { status: 'InspectionDone' },
      },
      {
        id: 'drafts',
        label: t.drafts,
        value: this.count(summary.draftAngebote),
        hint: t.draftsHint,
        route: ['/angebote'],
        queryParams: { status: 'Draft' },
      },
      {
        id: 'week',
        label: t.week,
        value: week ? this.count(openVisits(week)) : '–',
        hint: t.weekHint,
        route: ['/besichtigungen'],
        queryParams: { view: 'month' },
      },
      this.projectsKpi(summary),
    ];
  }

  private projectsKpi(summary: DashboardSummaryDto): Kpi {
    const t = this.i18n.t().cockpit.kpi;
    return {
      id: 'projects',
      label: t.projects,
      value: this.count(summary.activeProjects),
      hint: t.projectsHint,
      route: ['/projekte'],
      queryParams: { status: 'Active' },
    };
  }

  private adminDecisions(summary: DashboardSummaryDto | undefined, backup: BackupStatusDto | undefined): readonly Decision[] {
    const t = this.i18n.t().cockpit.decisions;
    const euros = (value: number) => this.i18n.wholeEuros(value);
    const decisions: Decision[] = [];

    if (summary) {
      decisions.push(
        {
          id: 'awaiting-project',
          severity: 'high',
          count: summary.awaitingProject?.count ?? 0,
          title: t.awaitingProject,
          hint: t.awaitingProjectHint,
          value: euros(summary.awaitingProject?.gross ?? 0),
          route: ['/angebote'],
          queryParams: { awaitingProject: 'true' },
        },
        {
          id: 'quotes-to-approve',
          severity: 'high',
          count: summary.inReview.count,
          title: t.quotesToApprove,
          hint: t.quotesToApproveHint,
          value: euros(summary.inReview.gross),
          route: ['/angebote'],
          queryParams: { status: 'InReview' },
        },
        {
          id: 'invoices-overdue',
          severity: 'high',
          count: summary.receivables?.overdueCount ?? 0,
          title: t.invoicesOverdue,
          hint: t.invoicesOverdueHint,
          value: euros(summary.receivables?.overdueGross ?? 0),
          route: ['/rechnungen'],
          queryParams: { overdue: 'true' },
        },
        this.overdueVisits(summary),
      );
    }

    if (backup?.configured && backup.isOverdue) {
      decisions.push({
        id: 'backup-overdue',
        severity: 'high',
        count: null,
        title: t.backupOverdue,
        hint: t.backupOverdueHint,
        value: null,
        route: ['/sicherung'],
      });
    }

    if (summary) {
      decisions.push(
        {
          id: 'leads-to-schedule',
          severity: 'medium',
          count: summary.leads.New,
          title: t.leadsToSchedule,
          hint: t.leadsToScheduleHint,
          value: null,
          route: ['/leads'],
          queryParams: { status: 'New' },
        },
        this.followUp(summary, euros(summary.followUpDue.gross)),
        this.awaitingCustomer(summary, euros(summary.awaitingDecision.gross)),
      );
    }

    return waiting(decisions);
  }

  private inspectorDecisions(
    summary: DashboardSummaryDto | undefined,
    today: readonly InspectionDetailDto[] | null,
  ): readonly Decision[] {
    const t = this.i18n.t().cockpit.decisions;
    const decisions: Decision[] = [
      {
        id: 'inspections-today',
        severity: 'high',
        count: openVisits(today ?? []),
        title: t.inspectionsToday,
        hint: t.inspectionsTodayHint,
        value: null,
        route: ['/besichtigungen'],
      },
    ];

    if (summary) {
      decisions.push(
        this.overdueVisits(summary),
        // The office is waiting on a returned quote and has said what to change, so it comes before
        // the quotes nobody has started.
        {
          id: 'quotes-changes-requested',
          severity: 'high',
          count: summary.changesRequestedAngebote,
          title: t.quotesChangesRequested,
          hint: t.quotesChangesRequestedHint,
          value: null,
          route: ['/angebote'],
          queryParams: { status: 'ChangesRequested' },
        },
        // Two entries, because they are two lists. As one figure it counted both and could only link
        // to one of them.
        {
          id: 'quotes-to-write',
          severity: 'high',
          count: summary.leads.InspectionDone,
          title: t.quotesToWrite,
          hint: t.quotesToWriteHint,
          value: null,
          route: ['/leads'],
          queryParams: { status: 'InspectionDone' },
        },
        {
          id: 'drafts-to-finish',
          severity: 'medium',
          count: summary.draftAngebote,
          title: t.draftsToFinish,
          hint: t.draftsToFinishHint,
          value: null,
          route: ['/angebote'],
          queryParams: { status: 'Draft' },
        },
        this.followUp(summary, null),
        this.awaitingCustomer(summary, null),
      );
    }

    return waiting(decisions);
  }

  private overdueVisits(summary: DashboardSummaryDto): Decision {
    const t = this.i18n.t().cockpit.decisions;
    return {
      id: 'visits-overdue',
      severity: 'high',
      count: summary.overdueVisits,
      title: t.visitsOverdue,
      hint: t.visitsOverdueHint,
      value: null,
      route: ['/besichtigungen'],
      queryParams: { view: 'overdue' },
    };
  }

  private followUp(summary: DashboardSummaryDto, value: string | null): Decision {
    const t = this.i18n.t().cockpit.decisions;
    return {
      id: 'follow-up',
      severity: 'medium',
      count: summary.followUpDue.count,
      title: t.followUp,
      hint: this.i18n.format(t.followUpHint, FOLLOW_UP_DAYS),
      value,
      route: ['/angebote'],
      queryParams: { followUpDue: 'true' },
    };
  }

  private awaitingCustomer(summary: DashboardSummaryDto, value: string | null): Decision {
    const t = this.i18n.t().cockpit.decisions;
    return {
      id: 'awaiting-customer',
      severity: 'info',
      count: summary.awaitingDecision.count,
      title: t.awaitingCustomer,
      hint: t.awaitingCustomerHint,
      value,
      route: ['/angebote'],
      queryParams: { status: 'Sent' },
    };
  }

  /**
   * Where enquiries stand now, stage by stage, and how many of the decided ones were won.
   *
   * No rate between two stages: an enquiry that moved on has left the stage before it, so dividing one
   * count by the other compares different customers and can exceed 100 %.
   */
  private pipeline(summary: DashboardSummaryDto): Pipeline {
    const t = this.i18n.t().cockpit.funnel;
    const widest = Math.max(1, ...PIPELINE.map((stage) => summary.leads[stage]));
    const decided = summary.leads.Won + summary.leads.Lost;

    return {
      stages: PIPELINE.map((stage: Exclude<LeadStatusDto, 'Lost' | 'Disqualified'>) => ({
        id: stage,
        label: t.stages[stage],
        count: summary.leads[stage],
        // Only this stage has money the API can attribute to it.
        value:
          stage === 'AngebotSent' && summary.awaitingDecision.gross > 0
            ? this.i18n.wholeEuros(summary.awaitingDecision.gross)
            : null,
        share: summary.leads[stage] / widest,
      })),
      successRate: decided
        ? this.i18n.format(t.conversion, Math.round((summary.leads.Won / decided) * 100), summary.leads.Won, decided)
        : null,
    };
  }

  private appointment(visit: InspectionDetailDto, role: Role): Appointment {
    return {
      id: visit.id,
      time: visit.scheduledAt.slice(11, 16),
      customer: visit.leadName,
      address: visit.leadAddress ?? visit.leadPhone ?? '—',
      inspector: role === 'admin' ? visit.inspectorName : null,
      done: visit.completedAt !== null,
    };
  }

  private count(value: number): string {
    return formatNumber(value, this.i18n.locale());
  }
}

function openVisits(visits: readonly InspectionDetailDto[]): number {
  return visits.filter((visit) => !visit.completedAt).length;
}

/** `scheduledAt` is local wall-clock time without a zone (D121), so its first ten characters are the day. */
function isOn(visit: InspectionDetailDto, day: Date): boolean {
  return visit.scheduledAt.slice(0, 10) === isoDate(day);
}

/** The Cockpit lists work, and "0 overdue invoices" is the absence of it. */
function waiting(decisions: readonly Decision[]): readonly Decision[] {
  return decisions.filter((entry) => entry.count === null || entry.count > 0);
}
