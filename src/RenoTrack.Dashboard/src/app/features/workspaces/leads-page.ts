import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EMPTY, Observable } from 'rxjs';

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
} from '../../core/api/contracts';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { StatusChip } from '../../shared/ui/status-chip';
import { LeadBoard } from './lead-board';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';
import { ListQuery, WorkspacePage } from './workspace-page';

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
    LeadBoard,
    StatusChip,
    WorkspaceChrome,
  ],
  template: `
    <app-workspace-chrome
      [title]="t().leads.title"
      [subtitle]="subtitle()"
      [headlineLabel]="t().leads.count"
      [headlineValue]="count().toString()"
      [filters]="filters()"
      [active]="activeFilter()"
      [state]="view() === 'board' ? 'ready' : chromeState()"
      [paged]="view() === 'list'"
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
        <app-lead-board
          [status]="boardStatus()"
          [searchTerm]="query().searchTerm"
          [visits]="visits()"
          (counted)="boardTotal.set($event)"
        />
      } @else {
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
                  @if (lead.phone || lead.email) {
                    <span class="rt-table__primary">{{ lead.phone ?? '—' }}</span>
                    <span class="rt-table__secondary">{{ lead.email ?? '—' }}</span>
                  } @else {
                    <span class="missing">{{ t().leads.contactMissing }}</span>
                  }
                  <app-contact-actions
                    [phone]="lead.phone"
                    [email]="lead.email"
                    [address]="lead.address"
                  />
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
                    <a class="row-link" [routerLink]="['/besichtigungen', visit.id]">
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
                <td class="rt-numeric" [attr.data-label]="t().leads.columns.created">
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

    .missing {
      color: var(--rt-accent-text);
      font-size: 12px;
      font-weight: 600;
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
   * The latest visit of each Lead, for the appointment column. A separate read, because a Lead carries
   * no appointment. `null` when it could not be loaded: "not scheduled" would then be a claim, and wrong.
   */
  protected readonly visits = signal<ReadonlyMap<number, InspectionDetailDto> | null>(new Map());

  protected visitFor(leadId: number): InspectionDetailDto | undefined {
    return this.visits()?.get(leadId);
  }

  protected readonly boardStatus = computed(() => this.query().status as LeadStatusDto | null);
  protected readonly boardTotal = signal(0);
  protected readonly count = computed(() => (this.view() === 'board' ? this.boardTotal() : this.total()));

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
    if (view === 'list') {
      this.load();
    }
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Storage unavailable (private mode): the choice simply lasts for this visit.
    }
  }

  constructor() {
    super();
    this.initialise();
    this.loadVisits();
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
    // The board loads each of its columns itself.
    if (this.view() === 'board') {
      return EMPTY;
    }
    return this.api.leads({
      status: (status as LeadStatusDto | null) ?? undefined,
      searchTerm,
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
          this.notifier.error(this.errors.for(error));
        },
      });
  }
}
