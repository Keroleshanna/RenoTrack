import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { InspectionDetailDto } from '../../core/api/contracts';
import { addDays, isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { BoardText } from './board-text';

/** Two, each with the name on a line of its own: three beside their times left three letters of every name. */
const VISITS_PER_DAY = 2;

export interface WeekDay {
  readonly date: Date;
  readonly today: boolean;
  readonly visits: readonly InspectionDetailDto[];
  readonly rest: number;
}

/** Today and the next four working days. A weekend day is there only when somebody drives out on it. */
export function weekOf(visits: readonly InspectionDetailDto[], now = new Date()): readonly WeekDay[] {
  const days: WeekDay[] = [];
  let working = 0;

  for (let offset = 0; working < 5; offset++) {
    const date = addDays(now, offset);
    const key = isoDate(date);
    // What still has to be driven to comes first: only two fit, and a finished visit needs nobody.
    const onDay = visits
      .filter(({ scheduledAt }) => scheduledAt.slice(0, 10) === key)
      .sort((a, b) => Number(!!a.completedAt) - Number(!!b.completedAt) || a.scheduledAt.localeCompare(b.scheduledAt));
    const weekend = date.getDay() === 0 || date.getDay() === 6;

    if (!weekend || offset === 0) {
      working++;
    }
    if (!weekend || offset === 0 || onDay.length) {
      days.push({
        date,
        today: offset === 0,
        visits: onDay.slice(0, VISITS_PER_DAY),
        rest: Math.max(0, onDay.length - VISITS_PER_DAY),
      });
    }
  }
  return days;
}

@Component({
  selector: 'app-week-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  template: `
    <section class="week" [attr.aria-label]="t().board.week">
      @if (visits(); as visits) {
        @for (day of days(); track day.date.getTime()) {
          <div class="day" [class.day--today]="day.today">
            <h3 class="day__name">
              <span class="day__date">{{ text.weekday(day.date) }}</span>
              @if (day.rest) {
                <a class="day__rest" routerLink="/besichtigungen">+{{ day.rest }}</a>
              }
            </h3>
            @for (visit of day.visits; track visit.id) {
              <button type="button" class="visit" [class.visit--done]="visit.completedAt" [title]="visit.leadName" (click)="opened.emit(visit)">
                <span class="visit__time rt-when">{{ visit.scheduledAt | date: t().formats.time : undefined : locale() }}</span>
                <span class="visit__name">{{ visit.leadName }}</span>
                @if (visit.completedAt) {
                  <span class="rt-visually-hidden">, {{ t().board.visitDone }}</span>
                }
              </button>
            }
          </div>
        }
      } @else if (failed()) {
        <p class="failed">{{ t().board.weekFailed }}</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .week {
      display: flex;
      gap: calc(7 * var(--u));
      height: 100%;
    }
    .day {
      flex: 1 1 0;
      min-width: 0;
      padding: calc(11 * var(--u)) calc(6 * var(--u)) calc(6 * var(--u));
      border-radius: calc(24 * var(--u));
      background: var(--rt-day);
    }
    .day--today {
      flex-grow: 1.25;
      background: var(--rt-surface);
    }
    .day__name {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin: 0 0 calc(3 * var(--u));
      font-size: calc(17 * var(--u));
      font-weight: 800;
      line-height: 1.3;
    }
    /* The date never looks like a customer's name (D163): it is the only thing here on a surface of its own. */
    .day__date {
      padding: calc(1 * var(--u)) calc(7 * var(--u));
      border-radius: var(--rt-radius-pill);
      background: var(--rt-surface);
      color: var(--rt-when);
      white-space: nowrap;
    }
    .day--today .day__date {
      background: var(--rt-when);
      color: var(--rt-on-dark);
    }
    .day__rest {
      color: var(--rt-ink);
      font-size: calc(15 * var(--u));
      font-weight: 700;
    }
    .visit {
      display: flex;
      gap: calc(5 * var(--u));
      width: 100%;
      min-height: calc(28 * var(--u));
      align-items: center;
      padding: 0 calc(7 * var(--u));
      border: 0;
      border-radius: calc(14 * var(--u));
      background: none;
      color: var(--rt-ink);
      font: inherit;
      font-size: calc(15 * var(--u));
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .visit:hover {
      background: var(--rt-ground);
    }
    .visit:focus-visible {
      outline-offset: 0;
    }
    .visit__time {
      font-weight: 700;
    }
    .visit__name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .visit--done,
    .visit--done .visit__time {
      color: var(--rt-ink-soft);
      font-weight: 400;
    }
    .visit--done .visit__time::before {
      content: '✓ ';
    }
    @media (min-width: 900px) {
      .visit {
        flex-direction: column;
        gap: 0;
        align-items: stretch;
        padding-block: calc(3 * var(--u));
        line-height: 1.25;
      }
    }
    .failed {
      display: grid;
      flex: 1;
      place-items: center;
      margin: 0;
      border-radius: calc(24 * var(--u));
      background: var(--rt-day);
      font-weight: 600;
    }
    @media (max-width: 899px) {
      .week {
        margin-inline: -16px;
        padding-inline: 16px;
        overflow-x: auto;
        scrollbar-width: none;
      }
      .day {
        flex: 0 0 150px;
        min-height: 110px;
      }
      .day--today {
        flex-basis: 190px;
      }
      .visit {
        min-height: 44px;
        font-size: 16px;
      }
    }
  `,
})
export class WeekStrip {
  /** Null while they are on their way, or when they could not be read. */
  readonly visits = input.required<readonly InspectionDetailDto[] | null>();
  readonly failed = input(false);
  readonly opened = output<InspectionDetailDto>();

  protected readonly text = inject(BoardText);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly days = computed(() => weekOf(this.visits() ?? []));
}
