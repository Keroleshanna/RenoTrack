import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { ContactActions } from '../../shared/ui/contact-actions';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import {
  InspectionDetailDto,
  MAX_SCHEDULE_WINDOW_DAYS,
  LEAD_STATUSES,
  LeadDto,
  LeadStatusDto,
  PagedResult,
} from '../../core/api/contracts';
import { StatusChip } from '../../shared/ui/status-chip';
import { NewLeadDialog } from './new-lead-dialog';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';
import { ListQuery, WorkspacePage } from './workspace-page';

/**
 * The Leads workspace: every enquiry, also the finished ones. What is open and whose move it is stands
 * on the board (D162); this is where somebody is looked up.
 *
 * **The list is read-only with respect to status.** `PermissionMatrix.md` §1 gives "Change Lead
 * status directly" as `—` for both roles, and no endpoint exists: status moves only through the
 * action that causes it (BR-7). There is no drag-to-move and no status control here.
 *
 * Scoping is server-side — an Inspector's own id is forced onto the query by `LeadsController`, so
 * this screen neither sends nor could widen it.
 */
@Component({
  selector: 'app-leads-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    RouterLink,
    ContactActions,
    NewLeadDialog,
    StatusChip,
    WorkspaceChrome,
  ],
  template: `
    <app-workspace-chrome
      [title]="t().leads.title"
      [subtitle]="subtitle()"
      [headlineLabel]="t().leads.count"
      [headlineValue]="total().toString()"
      [filters]="filters()"
      [active]="activeFilter()"
      [state]="chromeState()"
      [errorMessage]="errorMessage() ?? ''"
      [showing]="showingLabel()"
      [hasPrevious]="hasPrevious()"
      [hasNext]="hasNext()"
      [refreshing]="refreshing()"
      [searchLabel]="t().leads.search"
      [searchTerm]="query().searchTerm ?? ''"
      (searchChange)="applySearch($event)"
      (filterChange)="applyFilter($event)"
      (pageChange)="goToPage($event)"
      (reload)="load()"
    >
      @if (isAdmin()) {
        <button chromeActions type="button" class="rt-button rt-button--primary" (click)="newLead.open()">
          {{ t().leads.newLead }}
        </button>
      }

      <div class="rt-table-wrap">
        <table class="rt-table rt-table--cards">
          <thead>
            <tr>
              <th>{{ t().leads.columns.customer }}</th>
              <th>{{ t().leads.columns.contact }}</th>
              <th>{{ t().leads.columns.source }}</th>
              <th>{{ t().leads.columns.status }}</th>
              <th>{{ t().leads.columns.visit }}</th>
              <th class="rt-numeric">{{ t().leads.columns.created }}</th>
            </tr>
          </thead>
          <tbody>
            @for (lead of rows(); track lead.id) {
              <tr>
                <td>
                  <a class="row-link" [routerLink]="['/leads', lead.id]">{{ lead.name }}</a>
                  @if (lead.address) {
                    <span class="rt-table__secondary">{{ lead.address }}</span>
                  }
                </td>
                <td [attr.data-label]="t().leads.columns.contact">
                  <div class="contact">
                    <span class="contact__text">
                      @if (lead.phone || lead.email) {
                        <span class="rt-table__primary">{{ lead.phone ?? lead.email }}</span>
                        @if (lead.phone && lead.email) {
                          <span class="rt-table__secondary">{{ lead.email }}</span>
                        }
                      } @else {
                        <span class="missing">{{ t().leads.contactMissing }}</span>
                      }
                    </span>
                  <app-contact-actions
                    [compact]="true"
                    [phone]="lead.phone"
                    [email]="lead.email"
                    [address]="lead.address"
                  />
                  </div>
                </td>
                <td [attr.data-label]="t().leads.columns.source">{{ t().leadSource[lead.source] }}</td>
                <td [attr.data-label]="t().leads.columns.status"><app-status-chip kind="lead" [value]="lead.status" /></td>
                <td [attr.data-label]="t().leads.columns.visit">
                  <!--
                    Real appointment data from the schedule read, not inferred from the Lead's
                    status: "InspectionScheduled" says a visit exists, never when it is. An
                    Inspector planning their day should not have to go back to the Cockpit for it.
                  -->
                  @if (visitFor(lead.id); as visit) {
                    <!-- The way to a visit missed before this week, which the schedule leaves out (D121). -->
                    <a class="row-link rt-when" [routerLink]="['/besichtigungen', visit.id]">
                      {{ visit.scheduledAt | date: t().formats.date : undefined : locale() }}
                    </a>
                    <span class="rt-table__secondary">
                      {{ visit.scheduledAt | date: t().formats.time : undefined : locale() }}
                      @if (visit.completedAt) {
                        · {{ t().leads.visitDone }}
                      }
                    </span>
                  } @else if (visits() === null) {
                    <span class="rt-muted">{{ t().leads.visitsUnavailable }}</span>
                  } @else {
                    <span class="rt-muted">{{ lead.status === 'New' ? t().leads.noVisit : '—' }}</span>
                  }
                </td>
                <td class="rt-numeric rt-when" [attr.data-label]="t().leads.columns.created">
                  {{ lead.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <p class="rt-caption hint">{{ t().leads.readOnlyHint }}</p>
    </app-workspace-chrome>

    <app-new-lead-dialog #newLead (created)="openLead($event)" />
  `,
  styles: `
    .hint {
      margin-top: var(--rt-space-4);
    }
    .row-link {
      display: block;
      font-weight: 700;
      text-decoration: none;
    }
    .row-link:not(.rt-when) {
      color: var(--rt-road);
    }
    .row-link:hover {
      text-decoration: underline;
    }
    /* The buttons stand beside the number they dial, so that a row stays two lines high. */
    .contact {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--rt-space-1) var(--rt-space-4);
    }
    .contact__text {
      flex: 1 1 150px;
      min-width: 0;
    }
    app-contact-actions {
      flex: none;
      --contact-size: 40px;
    }
    @media (pointer: coarse), (max-width: 799px) {
      app-contact-actions {
        --contact-size: 44px;
      }
    }
    .missing {
      color: var(--rt-ink);
      font-size: 14px;
      font-weight: 600;
    }
  `,
})
export class LeadsPage extends WorkspacePage<LeadDto> {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);

  /** §1: "Create Lead manually (phone/email) — Admin F, Inspector —". */
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  /**
   * The latest visit of each Lead, for the appointment column. A separate read, because a Lead carries
   * no appointment. `null` when it could not be loaded: "not scheduled" would then be a claim, and wrong.
   */
  protected readonly visits = signal<ReadonlyMap<number, InspectionDetailDto> | null>(new Map());

  protected visitFor(leadId: number): InspectionDetailDto | undefined {
    return this.visits()?.get(leadId);
  }

  protected readonly subtitle = computed(() =>
    this.auth.role() === 'inspector' ? this.t().leads.subtitleInspector : this.t().leads.subtitleAdmin,
  );

  protected readonly filters = computed<readonly FilterOption[]>(() => [
    // The server leaves disqualified Leads out unless their own status is asked for (BR-16).
    { value: null, label: this.t().filters.allLeads },
    ...LEAD_STATUSES.map((status) => ({ value: status, label: this.t().leadStatus[status] })),
  ]);

  constructor() {
    super();
    this.initialise();
    this.loadVisits();
  }

  /**
   * Straight to the new enquiry rather than back to the list: the visit is what the office arranges next,
   * and the list would show the new row somewhere under the current filter, or not at all.
   */
  protected openLead(lead: LeadDto): void {
    void this.router.navigate(['/leads', lead.id]);
  }

  private loadVisits(): void {
    // The window must stay inside the API's MAX_SCHEDULE_WINDOW_DAYS, or the request is a 400.
    const BACK_DAYS = 90;
    const FORWARD_DAYS = MAX_SCHEDULE_WINDOW_DAYS - BACK_DAYS - 1;

    const from = new Date();
    from.setDate(from.getDate() - BACK_DAYS);

    const to = new Date();
    to.setDate(to.getDate() + FORWARD_DAYS);

    this.api
      .inspections(from, to)
      .subscribe({
        next: (visits) => {
          // The latest visit wins when a Lead has several: it is the one being planned around.
          const byDate = [...visits].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
          this.visits.set(new Map(byDate.map((visit) => [visit.leadId, visit])));
        },
        error: () => this.visits.set(null),
      });
  }

  protected fetch({ status, searchTerm, page }: ListQuery): Observable<PagedResult<LeadDto>> {
    return this.api.leads({
      status: (status as LeadStatusDto | null) ?? undefined,
      searchTerm,
      page,
      pageSize: this.pageSize,
    });
  }
}
