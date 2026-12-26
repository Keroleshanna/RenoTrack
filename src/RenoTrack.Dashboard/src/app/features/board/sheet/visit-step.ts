import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { catchError, of, switchMap } from 'rxjs';

import {
  InspectionDetailDto,
  LEAD_DISQUALIFICATION_REASONS,
  LeadDisqualificationReasonDto,
  UserSummaryDto,
} from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { addDays, isoDate, isPast } from '../../../core/format/calendar';
import { I18n } from '../../../core/i18n/i18n';
import { ActionRunner } from '../../../shared/ui/action-runner';
import { canDisqualifyLead } from '../../leads/lead-capabilities';
import { BoardText } from '../board-text';
import { SheetData } from './sheet-data';

/** Shortcuts, not opening hours. Any other time can be typed beside them. */
const TIMES = ['08:30', '10:00', '11:00', '13:00', '14:00', '15:30'] as const;
const WORKING_DAYS = 5;

/** The office's part of a visit: arrange it, move it, or say that there will be no job. */
@Component({
  selector: 'app-visit-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [ActionRunner],
  template: `
    @if (refusing()) {
      <div class="rt-step">
        <div>
          <p class="rt-step__label" id="no-job">{{ t().sheet.noJobTitle }}</p>
          <div class="rt-chips" role="group" aria-labelledby="no-job">
            @for (option of reasons; track option) {
              <button type="button" class="rt-chip" [class.rt-chip--chosen]="reason() === option" [attr.aria-pressed]="reason() === option" (click)="reason.set(option)">
                {{ t().leadDisqualificationReason[option] }}
              </button>
            }
          </div>
        </div>
        <p class="rt-step__hint">
          {{ data().visit && !data().visit!.completedAt ? t().leadDetail.disqualifyVisitWarning : t().sheet.noJobHint }}
        </p>
        <div class="rt-step__buttons">
          <button type="button" class="rt-button rt-button--danger rt-button--tall rt-button--wide" [disabled]="!reason() || busy()" (click)="disqualify()">
            {{ reason() ? i18n.format(t().sheet.noJobButton, t().leadDisqualificationReason[reason()!]) : t().sheet.chooseReason }}
          </button>
          <button type="button" class="rt-button rt-button--tall" [disabled]="busy()" (click)="refusing.set(false)">
            {{ t().actions.cancel }}
          </button>
        </div>
      </div>
    } @else {
      <div class="rt-step">
        <div>
          <p class="rt-step__label" id="visit-person">{{ t().sheet.person }}</p>
          <div class="rt-chips" role="group" aria-labelledby="visit-person">
            @for (person of people(); track person.id) {
              <button type="button" class="rt-chip" [class.rt-chip--chosen]="personId() === person.id" [attr.aria-pressed]="personId() === person.id" (click)="personId.set(person.id)">
                {{ person.name }}
              </button>
            }
          </div>
        </div>

        <div>
          <p class="rt-step__label" id="visit-day">{{ t().sheet.day }}</p>
          <div class="rt-chips" role="group" aria-labelledby="visit-day">
            @for (option of days; track option.key) {
              <button type="button" class="rt-chip" [class.rt-chip--chosen]="day() === option.key" [attr.aria-pressed]="day() === option.key" (click)="day.set(option.key)">
                {{ text.weekday(option.date) }}
              </button>
            }
            <input
              type="date"
              class="rt-input rt-input--pill"
              [attr.aria-label]="t().sheet.otherDay"
              [min]="days[0].key"
              [value]="day()"
              (change)="day.set($any($event.target).value)"
            />
          </div>
        </div>

        <div>
          <p class="rt-step__label" id="visit-time">{{ t().sheet.time }}</p>
          <div class="rt-chips" role="group" aria-labelledby="visit-time">
            @for (option of times(); track option.time) {
              <button
                type="button"
                class="rt-chip"
                [class.rt-chip--chosen]="time() === option.time"
                [class.rt-chip--busy]="option.busy"
                [attr.aria-pressed]="time() === option.time"
                [disabled]="option.past"
                [title]="option.busy ? i18n.format(t().sheet.busy, person()?.name ?? '') : ''"
                (click)="time.set(option.time)"
              >
                {{ option.time }}
                @if (option.busy) {
                  <span class="rt-visually-hidden">, {{ i18n.format(t().sheet.busy, person()?.name ?? '') }}</span>
                }
              </button>
            }
            <input
              type="time"
              class="rt-input rt-input--pill"
              [attr.aria-label]="t().sheet.otherTime"
              [value]="time()"
              (change)="time.set($any($event.target).value)"
            />
          </div>
        </div>

        <div class="rt-step__buttons">
          <!-- Not asked twice: an appointment can be moved. -->
          <button type="button" class="rt-button rt-button--primary rt-button--tall rt-button--wide" [disabled]="!ready() || busy()" (click)="save()">
            {{ busy() ? t().sheet.working : buttonLabel() }}
          </button>
          @if (canRefuse()) {
            <button type="button" class="rt-button rt-button--tall" [disabled]="busy()" (click)="refusing.set(true)">
              {{ t().sheet.noJob }}
            </button>
          }
        </div>
      </div>
    }
  `,
})
export class VisitStep {
  readonly data = input.required<SheetData>();
  readonly finished = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  protected readonly text = inject(BoardText);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly reasons = LEAD_DISQUALIFICATION_REASONS;

  protected readonly days = workingDays(new Date());
  protected readonly people = signal<readonly UserSummaryDto[]>([]);
  private readonly planned = signal<readonly InspectionDetailDto[]>([]);

  protected readonly personId = signal<number | null>(null);
  protected readonly day = signal(this.days[1].key);
  protected readonly time = signal('');
  protected readonly refusing = signal(false);
  protected readonly reason = signal<LeadDisqualificationReasonDto | null>(null);

  /** The open visit that is being moved; null when a first one is arranged. */
  private readonly moving = computed(() => {
    const { visit, lead } = this.data();
    return visit && !visit.completedAt && lead.status === 'InspectionScheduled' ? visit : null;
  });

  protected readonly canRefuse = computed(() => canDisqualifyLead('admin', this.data().lead.status));
  protected readonly person = computed(() => this.people().find(({ id }) => id === this.personId()) ?? null);

  protected readonly times = computed(() => {
    const taken = this.planned()
      .filter((visit) => visit.inspectorId === this.personId() && visit.id !== this.moving()?.id && !visit.completedAt)
      .map(({ scheduledAt }) => scheduledAt.slice(0, 16));

    return TIMES.map((time) => ({
      time,
      past: isPast(`${this.day()}T${time}`),
      busy: taken.includes(`${this.day()}T${time}`),
    }));
  });

  private readonly past = computed(() => isPast(this.day() && this.time() ? `${this.day()}T${this.time()}` : ''));
  /** The appointment as it stands. Nothing to save until something is chosen that differs from it. */
  private readonly unchanged = computed(() => {
    const moving = this.moving();
    return (
      !!moving &&
      moving.inspectorId === this.personId() &&
      moving.scheduledAt.slice(0, 16) === `${this.day()}T${this.time()}`
    );
  });
  protected readonly ready = computed(
    () => !!(this.person() && this.day() && this.time() && !this.past() && !this.unchanged()),
  );

  /** The button says what is chosen, or what is still missing. */
  protected readonly buttonLabel = computed(() => {
    const t = this.t().sheet;
    if (!this.person()) return t.choosePerson;
    if (!this.day() || !this.time()) return t.chooseTime;
    if (this.unchanged()) return t.move;
    if (this.past()) return t.timePast;
    const [year, month, date] = this.day().split('-').map(Number);
    return this.i18n.format(t.appointment, this.person()!.name, `${this.text.weekday(new Date(year, month - 1, date))}, ${this.time()}`);
  });

  constructor() {
    this.api
      .staff('Inspector')
      .pipe(catchError(() => of([])))
      .subscribe((staff) => {
        this.people.set(staff.filter(({ isActive }) => isActive));
        if (this.people().length === 1) {
          this.personId.set(this.people()[0].id);
        }
      });

    // Only for the hint beside a time. Without it every time simply looks free.
    this.api
      .inspections(addDays(new Date(), 0), addDays(new Date(), 60))
      .pipe(catchError(() => of([])))
      .subscribe((visits) => this.planned.set(visits));

    effect(() => {
      const moving = this.moving();
      const holder = moving?.inspectorId ?? this.data().lead.assignedInspectorId;
      untracked(() => {
        this.personId.update((chosen) => holder ?? chosen);
        if (moving) {
          this.day.set(moving.scheduledAt.slice(0, 10));
          this.time.set(moving.scheduledAt.slice(11, 16));
        }
      });
    });
  }

  protected save(): void {
    const at = `${this.day()}T${this.time()}`;
    const inspectorId = this.personId()!;
    const moving = this.moving();

    const request = moving
      ? this.api.rescheduleInspection(moving.id, at, moving.scheduledAt).pipe(
          switchMap((moved) =>
            moving.inspectorId === inspectorId ? of(moved) : this.api.reassignInspection(moving.id, inspectorId),
          ),
        )
      : this.api.scheduleInspection(this.data().lead.id, at, inspectorId);

    this.actions.run(request, {
      success: moving ? this.t().inspectionDetail.rescheduled : this.t().leadDetail.scheduled,
      close: () => this.finished.emit(),
      conflict: this.t().leadDetail.conflictReloaded,
    });
  }

  protected disqualify(): void {
    const { id, status } = this.data().lead;
    this.actions.run(this.api.disqualifyLead(id, this.reason()!, status), {
      success: this.t().leadDetail.disqualified,
      close: () => this.finished.emit(),
      conflict: this.t().leadDetail.conflictReloaded,
    });
  }
}

/** Today and the next working days, by local date. */
function workingDays(now: Date): readonly { readonly key: string; readonly date: Date }[] {
  const days = [];
  for (let offset = 0; days.length < WORKING_DAYS; offset++) {
    const date = addDays(now, offset);
    if (offset === 0 || (date.getDay() !== 0 && date.getDay() !== 6)) {
      days.push({ key: isoDate(date), date });
    }
  }
  return days;
}
