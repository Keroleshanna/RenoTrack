import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';

import { BoardItemDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { Icon } from '../../shared/ui/icons';
import { BoardText } from './board-text';

/**
 * One customer on the board: a large circle when it is the reader's move, a small pill when it is not.
 *
 * Size, border and picture say the same as the colour, and a screen reader hears all of it in words.
 */
@Component({
  selector: 'app-board-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    <button
      type="button"
      [class]="'mark mark--' + item().turn"
      [class.mark--large]="large()"
      [attr.aria-label]="text.label(item())"
      [title]="large() ? '' : item().customerName"
      (click)="opened.emit(item())"
    >
      @if (large()) {
        <span class="circle"><app-icon [name]="text.icon(item())" /></span>
        <span class="name">{{ item().customerName }}</span>
        <span class="tag" [class.rt-when]="item().station === 'Visit' && item().scheduledAt">{{ text.tag(item()) }}</span>
      } @else {
        <span class="pill" [class.pill--today]="item().isVisitToday">
          @if (item().isVisitToday) {
            <app-icon name="house" />
          }
          @if (item().isOnHold) {
            <app-icon name="pause" />
          }
          <span class="pill__name">{{ item().customerName }}</span>
          @if (text.appointment(item()); as appointment) {
            <span class="pill__when rt-when">{{ appointment }}</span>
          }
          @if (share(); as share) {
            <span class="bar"><span class="bar__fill" [style.width.%]="share.percent"></span></span>
          }
        </span>
      }
    </button>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    .mark {
      display: block;
      max-width: 100%;
      padding: 0;
      border: 0;
      background: none;
      color: var(--rt-ink);
      font: inherit;
      text-align: center;
      cursor: pointer;
    }
    .mark--large {
      display: flex;
      flex-direction: column;
      align-items: center;
      width: calc(176 * var(--u));
      border-radius: calc(40 * var(--u));
    }
    .circle {
      display: grid;
      place-items: center;
      width: calc(76 * var(--u));
      height: calc(76 * var(--u));
      margin-bottom: calc(5 * var(--u));
      border-radius: 50%;
      background: var(--rt-yours);
      --icon-size: calc(37 * var(--u));
      transition: background var(--rt-motion-fast) var(--rt-ease);
    }
    .mark--Yours:hover .circle {
      background: var(--rt-yours-strong);
    }
    .mark--Overdue .circle {
      background: var(--rt-overdue);
      color: var(--rt-on-dark);
    }
    .mark--Overdue:hover .circle {
      background: var(--rt-error);
    }
    .name {
      display: -webkit-box;
      max-width: 100%;
      overflow: hidden;
      font-size: calc(17 * var(--u));
      font-weight: 700;
      line-height: 1.18;
      hyphens: auto;
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
    .tag {
      font-size: calc(16 * var(--u));
      font-weight: 500;
      line-height: 1.35;
    }
    .pill {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      column-gap: 5px;
      max-width: 100%;
      min-height: calc(38 * var(--u));
      padding: calc(3 * var(--u)) calc(12 * var(--u));
      border: 2px solid var(--rt-team);
      border-radius: calc(20 * var(--u));
      background: var(--rt-team);
      font-size: calc(16 * var(--u));
      font-weight: 600;
      line-height: 1.2;
      --icon-size: calc(15 * var(--u));
    }
    .pill__name {
      min-width: 0;
      max-width: calc(170 * var(--u));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pill__when {
      flex: none;
      margin-right: calc(-6 * var(--u));
      padding: calc(1 * var(--u)) calc(8 * var(--u));
      border-radius: var(--rt-radius-pill);
      background: var(--rt-surface);
      font-size: calc(14 * var(--u));
      white-space: nowrap;
    }
    /* Today's visit: still the team's green, but the full tone, so nobody takes a later one for it (D163). */
    .pill--today {
      border-color: var(--rt-road);
      background: var(--rt-road);
      color: var(--rt-on-dark);
      font-weight: 800;
    }
    .pill--today .pill__when {
      font-weight: 800;
    }
    .mark--Team:hover .pill--today {
      border-color: var(--rt-road-strong);
      background: var(--rt-road-strong);
    }
    .mark--Team:hover .pill:not(.pill--today) {
      border-color: var(--rt-road);
    }
    .mark--Others .pill {
      border: 2px dashed var(--rt-others-border);
      background: var(--rt-others);
    }
    .mark--Others:hover .pill {
      border-style: solid;
    }
    .bar {
      flex: 0 0 100%;
      height: calc(5 * var(--u));
      overflow: hidden;
      border-radius: 3px;
      background: var(--rt-surface);
    }
    .bar__fill {
      display: block;
      height: 100%;
      background: var(--rt-road);
    }
    /* On a phone a customer takes one row, so that a full day still fits two screens. */
    @media (max-width: 899px) {
      .mark--large {
        display: grid;
        grid-template-columns: 60px minmax(0, 1fr);
        column-gap: 12px;
        width: 100%;
        text-align: left;
      }
      .circle {
        grid-row: 1 / 3;
        width: 60px;
        height: 60px;
        margin: 0;
        --icon-size: 30px;
      }
      .name {
        align-self: end;
      }
      .tag {
        align-self: start;
      }
    }
    @media (pointer: coarse) {
      .pill {
        min-height: 44px;
        border-radius: 22px;
      }
    }
  `,
})
export class BoardMark {
  readonly item = input.required<BoardItemDto>();
  readonly large = input(false);
  readonly opened = output<BoardItemDto>();

  protected readonly text = inject(BoardText);
  protected readonly t = inject(I18n).t;

  /** How much of the agreed total has been invoiced. A share of two server figures, drawn and not printed. */
  protected readonly share = computed(() => {
    const { kind, amount, invoicedAmount } = this.item();
    return kind === 'Project' && amount && invoicedAmount !== null
      ? { percent: Math.min(100, (invoicedAmount / amount) * 100) }
      : null;
  });
}
