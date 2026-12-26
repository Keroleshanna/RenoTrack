import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { BoardItemDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { Icon, IconName } from '../../shared/ui/icons';

/** One thing to do next: a customer from the server's queue, or a page of the office's own upkeep. */
export interface NextEntry {
  readonly key: string;
  readonly icon: IconName;
  readonly title: string;
  readonly hint: string;
  readonly overdue: boolean;
  readonly item?: BoardItemDto;
  readonly link?: { readonly route: string; readonly query?: Readonly<Record<string, string>> };
}

/**
 * "Als Nächstes": the one thing that comes first, and the way through the rest of the queue.
 *
 * Looking further changes nothing on the server. The card is a soft tint, also when something is late:
 * it is on screen all day, and a large red surface would be too (D162).
 */
@Component({
  selector: 'app-next-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon],
  template: `
    @if (entry(); as entry) {
      <div class="card" [class.card--overdue]="entry.overdue">
        @if (entry.link; as link) {
          <a class="main" [routerLink]="link.route" [queryParams]="link.query">
            <span class="icon"><app-icon [name]="entry.icon" /></span>
            <span class="text">
              <span class="label">{{ t().board.next }}</span>
              <span class="title">{{ entry.title }}</span>
              <span class="hint">{{ entry.hint }}</span>
            </span>
          </a>
        } @else {
          <button type="button" class="main" (click)="entry.item ? opened.emit(entry.item) : created.emit()">
            <span class="icon"><app-icon [name]="entry.icon" /></span>
            <span class="text">
              <span class="label">{{ t().board.next }}</span>
              <span class="title">{{ entry.title }}</span>
              <span class="hint">{{ entry.hint }}</span>
            </span>
          </button>
        }

        @if (entries().length > 1) {
          <span class="steps">
            <button type="button" class="step" [disabled]="index() === 0" [attr.aria-label]="t().board.nextBack" (click)="go(-1)">
              <app-icon name="previous" />
            </button>
            <span class="position" aria-live="polite">
              <span class="rt-visually-hidden">{{ entry.title }}, </span>{{ i18n.format(t().board.nextPosition, index() + 1, entries().length) }}
            </span>
            <button
              type="button"
              class="step"
              [disabled]="index() === entries().length - 1"
              [attr.aria-label]="t().board.nextForward"
              (click)="go(1)"
            >
              <app-icon name="next" />
            </button>
          </span>
        }
      </div>
    } @else {
      <div class="card card--done">
        <span class="main">
          <span class="icon"><app-icon name="check" /></span>
          <span class="text">
            <span class="title">{{ t().board.allDone }}</span>
            <span class="hint">{{ t().board.allDoneHint }}</span>
          </span>
        </span>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .card {
      display: flex;
      height: 100%;
      overflow: hidden;
      border-radius: calc(34 * var(--u));
      background: var(--rt-yours-soft);
      --mark: var(--rt-yours);
      --on-mark: var(--rt-ink);
    }
    .card--overdue {
      background: var(--rt-overdue-soft);
      --mark: var(--rt-overdue);
      --on-mark: var(--rt-on-dark);
    }
    .card--done {
      background: var(--rt-surface);
      --mark: var(--rt-road);
      --on-mark: var(--rt-on-dark);
    }
    .main {
      display: flex;
      flex: 1;
      align-items: center;
      gap: calc(20 * var(--u));
      min-width: 0;
      padding: calc(14 * var(--u)) calc(20 * var(--u));
      border: 0;
      border-radius: inherit;
      background: none;
      color: var(--rt-ink);
      font: inherit;
      text-align: left;
      text-decoration: none;
    }
    a.main,
    button.main {
      cursor: pointer;
    }
    .main:focus-visible,
    .step:focus-visible {
      outline-offset: -5px;
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      width: calc(74 * var(--u));
      height: calc(74 * var(--u));
      border-radius: 50%;
      background: var(--mark);
      color: var(--on-mark);
      --icon-size: calc(37 * var(--u));
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .label {
      color: var(--rt-ink-soft);
      font-size: calc(15 * var(--u));
      font-weight: 700;
    }
    .title {
      display: -webkit-box;
      overflow: hidden;
      font-size: calc(26 * var(--u));
      font-weight: 800;
      line-height: 1.12;
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .hint {
      margin-top: calc(3 * var(--u));
      font-size: calc(17 * var(--u));
      font-weight: 600;
      line-height: 1.25;
    }
    .steps {
      display: flex;
      flex: none;
      flex-direction: column-reverse;
      align-items: center;
      justify-content: space-between;
      width: calc(62 * var(--u));
      background: rgb(255 255 255 / 60%);
    }
    .step {
      display: grid;
      flex: 1;
      place-items: center;
      width: 100%;
      min-height: 40px;
      border: 0;
      background: none;
      color: var(--rt-ink);
      cursor: pointer;
      --icon-size: calc(26 * var(--u));
    }
    .step:hover:not(:disabled) {
      background: var(--rt-surface);
    }
    .step:disabled {
      opacity: 0.3;
      cursor: default;
    }
    .position {
      font-size: calc(14 * var(--u));
      font-weight: 700;
      white-space: nowrap;
    }
    @media (pointer: coarse) {
      .steps {
        min-width: 56px;
      }
    }
  `,
})
export class NextCard {
  readonly entries = input.required<readonly NextEntry[]>();
  readonly opened = output<BoardItemDto>();
  /** The card of an empty board offers the first customer. */
  readonly created = output<void>();

  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;

  /** A new list starts at its first entry, unless the one being looked at is still in it. */
  protected readonly index = linkedSignal<readonly NextEntry[], number>({
    source: this.entries,
    computation: (entries, previous) => {
      const shown = previous && previous.value > 0 ? previous.source[previous.value]?.key : undefined;
      return Math.max(0, entries.findIndex(({ key }) => key === shown));
    },
  });
  protected readonly entry = computed(() => this.entries()[this.index()] ?? null);

  protected go(delta: number): void {
    this.index.update((index) => index + delta);
  }
}
