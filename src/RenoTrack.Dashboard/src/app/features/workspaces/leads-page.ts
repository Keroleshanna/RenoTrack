import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { ApiError } from '../../core/api/api-error';
import { ContactActions } from '../../shared/ui/contact-actions';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import {
  InspectionDetailDto,
  MAX_SCHEDULE_WINDOW_DAYS,
  LEAD_STATUSES,
  LeadDto,
  LeadStatusDto,
  MANUAL_LEAD_SOURCES,
  ManualLeadSourceDto,
  PagedResult,
  TERMINAL_LEAD_STATUSES,
} from '../../core/api/contracts';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { StatusChip } from '../../shared/ui/status-chip';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';
import { WorkspacePage } from './workspace-page';

const VIEW_KEY = 'renotrack.leads.view';

function readStoredView(): 'board' | 'list' | null {
  try {
    const stored = localStorage.getItem(VIEW_KEY);
    return stored === 'board' || stored === 'list' ? stored : null;
  } catch {
    return null;
  }
}

/**
 * The Leads workspace — the pipeline as a board or a working list.
 *
 * **This is where inventory belongs**, which is why the Cockpit shows a funnel instead: a list
 * answers "which enquiry is where and what do I do with it", a funnel answers "where does the
 * business lose momentum". Two different questions, two different screens.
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
    ReactiveFormsModule,
    RouterLink,
    ContactActions,
    Dialog,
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
      [filterLegend]="t().filters.status"
      [active]="statusFilter()"
      [state]="chromeState()"
      [errorMessage]="errorMessage() ?? ''"
      [showing]="showingLabel()"
      [hasPrevious]="hasPrevious()"
      [hasNext]="hasNext()"
      [previousLabel]="t().paging.previous"
      [nextLabel]="t().paging.next"
      (statusChange)="applyStatus($event)"
      (pageChange)="goToPage($event)"
      (reload)="load()"
    >
      <div chromeActions class="view-toggle" role="group" [attr.aria-label]="t().leads.view">
        <button
          type="button"
          class="view-toggle__option"
          [class.view-toggle__option--active]="view() === 'board'"
          [attr.aria-pressed]="view() === 'board'"
          (click)="setView('board')"
        >
          {{ t().leads.viewBoard }}
        </button>
        <button
          type="button"
          class="view-toggle__option"
          [class.view-toggle__option--active]="view() === 'list'"
          [attr.aria-pressed]="view() === 'list'"
          (click)="setView('list')"
        >
          {{ t().leads.viewList }}
        </button>
      </div>

      @if (isAdmin()) {
        <button chromeActions type="button" class="rt-button rt-button--primary" (click)="openCreate()">
          {{ t().leads.newLead }}
        </button>
      }

      @if (view() === 'board') {
        <!--
          The board: one column per status, one card per enquiry. Read-only like the list — a
          status moves only through the action that causes it (BR-7), so cards cannot be dragged.
        -->
        <div class="board" [style.--columns]="boardColumns().length">
          @for (column of boardColumns(); track column.status) {
            <section class="board__column" [attr.aria-label]="column.label">
              <header class="board__head">
                <span>{{ column.label }}</span>
                <span class="board__count">{{ column.leads.length }}</span>
              </header>

              @for (lead of column.leads; track lead.id) {
                <a class="card" [class.card--hot]="waitingDays(lead) !== null" [routerLink]="['/leads', lead.id]">
                  <span class="card__top">
                    <span class="card__avatar" aria-hidden="true">{{ initials(lead.name) }}</span>
                    <span class="card__source">{{ t().leadSource[lead.source] }}</span>
                  </span>
                  <span class="card__name">{{ lead.name }}</span>
                  @if (lead.address) {
                    <span class="card__meta">{{ lead.address }}</span>
                  }
                  @if (lead.phone) {
                    <span class="card__meta">{{ lead.phone }}</span>
                  }
                  @if (!lead.phone || !lead.email) {
                    <span class="card__missing">{{ t().leads.contactMissing }}</span>
                  }

                  @if (visitFor(lead.id); as visit) {
                    <span class="card__visit" [class.card__visit--done]="visit.completedAt">
                      {{ visit.scheduledAt | date: t().formats.date : undefined : locale() }}
                      · {{ visit.scheduledAt | date: t().formats.time : undefined : locale() }}
                      @if (visit.completedAt) {
                        · {{ t().leads.visitDone }}
                      }
                    </span>
                  }

                  @if (waitingDays(lead); as days) {
                    <span class="card__warn">
                      {{ t().leads.waitingPrefix }} {{ days }} {{ t().leads.waitingSuffix }}
                    </span>
                  }
                </a>
              } @empty {
                <p class="board__empty">{{ t().leads.boardColumnEmpty }}</p>
              }
            </section>
          }
        </div>

        @if (hasPrevious() || hasNext()) {
          <p class="rt-caption hint">{{ t().leads.boardPageHint }}</p>
        }
      } @else {
      <div class="rt-table-wrap">
        <table class="rt-table">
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
                <td>
                  @if (lead.phone || lead.email) {
                    <span class="rt-table__primary">{{ lead.phone ?? '—' }}</span>
                    <span class="rt-table__secondary">{{ lead.email ?? '—' }}</span>
                  } @else {
                    <span class="card__missing">{{ t().leads.contactMissing }}</span>
                  }
                  <app-contact-actions
                    [phone]="lead.phone"
                    [email]="lead.email"
                    [address]="lead.address"
                  />
                </td>
                <td>{{ t().leadSource[lead.source] }}</td>
                <td><app-status-chip kind="lead" [value]="lead.status" /></td>
                <td>
                  <!--
                    Real appointment data from the schedule read, not inferred from the Lead's
                    status: "InspectionScheduled" says a visit exists, never when it is. An
                    Inspector planning their day should not have to go back to the Cockpit for it.
                  -->
                  @if (visitFor(lead.id); as visit) {
                    <!-- The way to a visit missed before this week, which the schedule leaves out (D121). -->
                    <a class="row-link" [routerLink]="['/besichtigungen', visit.id]">
                      {{ visit.scheduledAt | date: t().formats.date : undefined : locale() }}
                    </a>
                    <span class="rt-table__secondary">
                      {{ visit.scheduledAt | date: t().formats.time : undefined : locale() }}
                      @if (visit.completedAt) {
                        · {{ t().leads.visitDone }}
                      }
                    </span>
                  } @else {
                    <span class="rt-muted">{{ t().leads.noVisit }}</span>
                  }
                </td>
                <td class="rt-numeric">
                  {{ lead.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      }

      <p class="rt-caption hint">{{ t().leads.readOnlyHint }}</p>
    </app-workspace-chrome>

    <!--
      FR-2.1. The source is offered as Phone/Email/Kleinanzeigen only — the contract has no Website member, so
      a manually-entered Lead structurally cannot claim to have arrived through the contact form.
    -->
    <app-dialog
      [open]="createOpen()"
      [heading]="t().leadForm.createTitle"
      [description]="t().leadForm.createHint"
      (closed)="createOpen.set(false)"
    >
      <form [formGroup]="form">
        <div class="rt-field">
          <label class="rt-field__label" for="lead-name">{{ t().leadForm.name }}</label>
          <input id="lead-name" type="text" class="rt-input" formControlName="name" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="rt-field__error">{{ t().angebotDetail.required }}</span>
          }
        </div>

        <div class="fields">
          <div class="rt-field">
            <label class="rt-field__label" for="lead-phone">{{ t().leadForm.phone }} ({{ t().leadForm.optional }})</label>
            <input id="lead-phone" type="tel" class="rt-input" formControlName="phone" />
          </div>

          <div class="rt-field">
            <label class="rt-field__label" for="lead-email">{{ t().leadForm.email }} ({{ t().leadForm.optional }})</label>
            <input id="lead-email" type="email" class="rt-input" formControlName="email" />
            @if (form.controls.email.touched && form.controls.email.invalid) {
              <span class="rt-field__error">{{ t().leadForm.invalidEmail }}</span>
            }
          </div>
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-source">{{ t().leadForm.source }}</label>
          <select id="lead-source" class="rt-select" formControlName="source">
            @for (source of manualSources; track source) {
              <option [value]="source">{{ t().leadSource[source] }}</option>
            }
          </select>
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-address">
            {{ t().leadForm.address }} ({{ t().leadForm.optional }})
          </label>
          <input id="lead-address" type="text" class="rt-input" formControlName="address" />
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-notes">
            {{ t().leadForm.notes }} ({{ t().leadForm.optional }})
          </label>
          <textarea id="lead-notes" class="rt-textarea" rows="3" formControlName="notes"></textarea>
        </div>
      </form>

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="createOpen.set(false)">
          {{ t().actions.cancel }}
        </button>
        <button
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="busy()"
          (click)="create()"
        >
          {{ t().actions.create }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .hint {
      margin-top: var(--rt-space-4);
    }
    .row-link {
      display: block;
      color: var(--rt-brand);
      font-weight: 600;
      text-decoration: none;
    }
    .row-link:hover {
      text-decoration: underline;
    }
    .view-toggle {
      display: inline-flex;
      padding: 4px;
      background: var(--rt-surface-raised);
      border: 1px solid var(--rt-border);
      border-radius: var(--rt-radius-md);
    }
    .view-toggle__option {
      padding: 6px 14px;
      background: transparent;
      border: 0;
      border-radius: var(--rt-radius-sm);
      color: var(--rt-text-muted);
      font: inherit;
      font-size: 13px;
      font-weight: 650;
      cursor: pointer;
    }
    .view-toggle__option--active {
      background: var(--rt-brand);
      color: #fff;
    }

    /* ---- Board ---- */
    .board {
      display: grid;
      grid-template-columns: repeat(var(--columns), minmax(190px, 1fr));
      gap: var(--rt-space-3);
      overflow-x: auto;
      padding-bottom: var(--rt-space-2);
    }
    .board__column {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      min-width: 0;
      padding: var(--rt-space-3);
      background: var(--rt-surface-sunken);
      border-radius: var(--rt-radius-lg);
    }
    .board__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 4px 6px;
      font-size: 13px;
      font-weight: 700;
    }
    .board__count {
      padding: 1px 9px;
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-pill);
      color: var(--rt-text-muted);
      font-size: 12px;
    }
    .board__empty {
      margin: 0;
      padding: var(--rt-space-4) var(--rt-space-2);
      border: 1.5px dashed var(--rt-border-strong);
      border-radius: var(--rt-radius-md);
      color: var(--rt-text-muted);
      font-size: 12px;
      text-align: center;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 13px;
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-md);
      box-shadow: 0 1px 2px rgb(20 24 33 / 6%);
      color: inherit;
      text-decoration: none;
      transition:
        box-shadow var(--rt-motion-fast) var(--rt-ease),
        transform var(--rt-motion-fast) var(--rt-ease);
    }
    .card:hover {
      box-shadow: var(--rt-shadow-2);
      transform: translateY(-1px);
    }
    /* A new enquiry left waiting: outlined in red so it is found before anything else. */
    .card--hot {
      box-shadow: inset 0 0 0 2px #ff8a7a;
    }
    .card__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 6px;
    }
    .card__avatar {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: #dfe5f0;
      color: var(--rt-brand);
      font-size: 11px;
      font-weight: 700;
    }
    .card__missing {
      align-self: flex-start;
      padding: 2px 8px;
      border-radius: 999px;
      background: #fff4e5;
      color: #9a4b00;
      font-size: 12px;
      font-weight: 600;
    }

    .card__source {
      padding: 2px 8px;
      background: var(--rt-surface-sunken);
      border-radius: var(--rt-radius-sm);
      color: var(--rt-text-muted);
      font-size: 11px;
      font-weight: 700;
    }
    .card__name {
      font-size: 14px;
      font-weight: 700;
    }
    .card__meta {
      overflow: hidden;
      color: var(--rt-text-muted);
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .card__visit {
      align-self: flex-start;
      margin-top: 8px;
      padding: 3px 8px;
      background: var(--rt-accent-soft);
      border-radius: var(--rt-radius-sm);
      color: var(--rt-accent-strong);
      font-size: 11.5px;
      font-weight: 700;
    }
    .card__visit--done {
      background: var(--rt-status-won-bg);
      color: var(--rt-status-won-fg);
    }
    .card__warn {
      margin-top: 8px;
      color: var(--rt-danger);
      font-size: 11.5px;
      font-weight: 700;
    }

    .fields {
      display: grid;
      gap: var(--rt-space-4);
      grid-template-columns: 1fr 1fr;
    }
    @media (max-width: 599px) {
      .fields {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class LeadsPage extends WorkspacePage<LeadDto> {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly notifier = inject(Notifier);
  private readonly navigator = inject(Router);

  /** §1: "Create Lead manually (phone/email) — Admin F, Inspector —". */
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  protected readonly manualSources = MANUAL_LEAD_SOURCES;

  protected readonly busy = signal(false);
  protected readonly createOpen = signal(false);

  /**
   * Scheduled visits, keyed by Lead, for the appointment column.
   *
   * A separate read because a Lead carries no appointment: the schedule endpoint is the only place
   * that fact lives, and its window is generous here (a quarter back, a year forward) so a visit
   * shows up whether it is next week or already done. Scoping is still the server's — an Inspector
   * sees only their own visits, exactly as they see only their own Leads.
   *
   * If it fails the column simply reads "not scheduled" rather than taking the list down: the
   * pipeline is the point of this screen, and the appointment is a useful extra on top of it.
   */
  private readonly visits = signal<ReadonlyMap<number, InspectionDetailDto>>(new Map());

  protected visitFor(leadId: number): InspectionDetailDto | undefined {
    return this.visits().get(leadId);
  }

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    // Optional: a Kleinanzeigen enquiry often comes with a name and an appointment only.
    phone: new FormControl('', { nonNullable: true }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email],
    }),
    source: new FormControl<ManualLeadSourceDto>('Phone', { nonNullable: true }),
    address: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });

  protected readonly subtitle = computed(() =>
    this.auth.role() === 'inspector' ? this.t().leads.subtitleInspector : this.t().leads.subtitleAdmin,
  );

  protected readonly filters = computed<readonly FilterOption[]>(() => [
    // The server leaves disqualified Leads out unless their own status is asked for (BR-16).
    { value: null, label: this.t().filters.allLeads },
    ...LEAD_STATUSES.map((status) => ({ value: status, label: this.t().leadStatus[status] })),
  ]);

  /** Board or list; remembered per browser, the board by default. */
  protected readonly view = signal<'board' | 'list'>(
    readStoredView() ?? 'board',
  );

  protected setView(view: 'board' | 'list'): void {
    this.view.set(view);
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Storage unavailable (private mode): the choice simply lasts for this visit.
    }
  }

  /**
   * The board's columns: every open status in pipeline order, plus the closed ones only when an
   * enquiry on this page is in them — or exactly the filtered status, when a filter is set.
   */
  protected readonly boardColumns = computed(() => {
    const t = this.t();
    const rows = this.rows();
    const filter = this.statusFilter() as LeadStatusDto | null;

    const statuses = filter
      ? [filter]
      : LEAD_STATUSES.filter(
          (status) => !TERMINAL_LEAD_STATUSES.includes(status) || status === 'Won' || rows.some((lead) => lead.status === status),
        );

    return statuses.map((status) => ({
      status,
      label: t.leadStatus[status],
      leads: rows.filter((lead) => lead.status === status),
    }));
  });

  protected initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
    return (first + last).toUpperCase();
  }

  /**
   * Days a new enquiry has waited without a visit being planned — shown from the second day, when
   * the customer is likely to start calling someone else. Null when there is nothing to flag.
   */
  protected waitingDays(lead: LeadDto): number | null {
    if (lead.status !== 'New' || this.visitFor(lead.id)) {
      return null;
    }
    const days = Math.floor((Date.now() - new Date(lead.createdAt).getTime()) / 86_400_000);
    return days >= 2 ? days : null;
  }

  protected readonly chromeState = computed(() => {
    const state = this.state();
    if (state.kind !== 'ready') {
      return state.kind;
    }
    return state.page.items.length ? ('ready' as const) : ('empty' as const);
  });

  constructor() {
    super();
    this.initialise();
    this.loadVisits();
  }

  private loadVisits(): void {
    // The window must stay inside the API's MAX_SCHEDULE_WINDOW_DAYS or the request is a 400, not
    // a truncated result. It asked for roughly 456 days (three months back, a year forward) and was
    // rejected on every load -- and because the failure is caught below, the column silently read
    // "not scheduled" for every Lead and looked like it was working. Found in browser QA by reading
    // the network log, not by any test.
    const BACK_DAYS = 90;
    const FORWARD_DAYS = MAX_SCHEDULE_WINDOW_DAYS - BACK_DAYS - 1;

    const from = new Date();
    from.setDate(from.getDate() - BACK_DAYS);

    const to = new Date();
    to.setDate(to.getDate() + FORWARD_DAYS);

    this.api
      .inspections(from, to)
      .pipe(catchError(() => of([] as InspectionDetailDto[])))
      .subscribe((visits) => {
        const byLead = new Map<number, InspectionDetailDto>();

        // Latest visit wins when a Lead has more than one — a reassigned or repeated visit is the
        // one the user is planning around, not the historical first attempt.
        for (const visit of [...visits].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))) {
          byLead.set(visit.leadId, visit);
        }

        this.visits.set(byLead);
      });
  }

  protected fetch(status: string | null, page: number): Observable<PagedResult<LeadDto>> {
    return this.api.leads({
      status: (status as LeadStatusDto | null) ?? undefined,
      page,
      pageSize: this.pageSize,
    });
  }

  protected openCreate(): void {
    this.form.reset({
      name: '',
      phone: '',
      email: '',
      source: 'Phone',
      address: '',
      notes: '',
    });
    this.createOpen.set(true);
  }

  /**
   * Creates the Lead and goes straight to it.
   *
   * Navigating rather than reloading the list: an Admin who has just typed an enquiry in almost
   * always wants to schedule the visit next, and that action lives on the detail screen. The list
   * would otherwise show the new row somewhere under the current filter — or not at all, if the
   * filter excludes `New`.
   */
  protected create(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.busy.set(true);

    this.api
      .createLeadManually({
        name: value.name,
        phone: value.phone.trim() || null,
        email: value.email.trim() || null,
        source: value.source,
        // Empty boxes are absent values, not empty strings — both columns are nullable.
        address: value.address.trim() || null,
        notes: value.notes.trim() || null,
      })
      .subscribe({
        next: (lead) => {
          this.busy.set(false);
          this.createOpen.set(false);
          this.notifier.success(this.t().leadForm.created);
          void this.navigator.navigate(['/leads', lead.id]);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          const kind = error instanceof ApiError ? error.kind : 'server';
          this.notifier.error(this.t().errors[kind]);
        },
      });
  }
}
