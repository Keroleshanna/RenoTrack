import { Injectable, inject } from '@angular/core';

import { BackupStatusDto, DashboardSummaryDto, FOLLOW_UP_DAYS, InspectionDetailDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { Decision } from './cockpit';

/**
 * What is waiting on this user, most urgent first. Each entry links to the list its count came from, and
 * an Inspector's entries carry no company money (`PermissionMatrix.md` §5).
 */
@Injectable({ providedIn: 'root' })
export class CockpitDecisions {
  private readonly i18n = inject(I18n);

  forAdmin(
    summary: DashboardSummaryDto | undefined,
    backup: BackupStatusDto | undefined,
    failedMails = 0,
  ): readonly Decision[] {
    const t = this.i18n.t().cockpit.decisions;
    const euros = (value: number) => this.i18n.wholeEuros(value);
    const decisions: Decision[] = [];

    // First: a customer may be waiting for a document that never left (D161).
    decisions.push({
      id: 'mails-failed',
      severity: 'high',
      count: failedMails,
      title: t.mailsFailed,
      hint: t.mailsFailedHint,
      value: null,
      route: ['/benachrichtigungen'],
      queryParams: { status: 'Failed' },
    });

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

  forInspector(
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
}

export function openVisits(visits: readonly InspectionDetailDto[]): number {
  return visits.filter((visit) => !visit.completedAt).length;
}

/** The Cockpit lists work, and "0 overdue invoices" is the absence of it. */
function waiting(decisions: readonly Decision[]): readonly Decision[] {
  return decisions.filter((entry) => entry.count === null || entry.count > 0);
}
