import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';

import { BoardItemDto, BoardStationName } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Icon } from '../../shared/ui/icons';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { BoardText } from './board-text';

const PAGE = 25;

/** Everybody at one station: what is behind `+N` and behind the station's name. */
@Component({
  selector: 'app-station-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dialog, ErrorState, Icon, Skeleton],
  template: `
    <app-dialog [open]="station() !== null" [heading]="heading()" [confirmDiscard]="false" (closed)="closed.emit()">
      @if (error(); as message) {
        <app-error-state [body]="message" (retry)="load()" />
      } @else {
        <ul class="list">
          @for (item of items(); track item.kind + item.id) {
            <li>
              <button type="button" class="row" (click)="opened.emit(item)">
                <span [class]="'icon icon--' + item.turn"><app-icon [name]="text.icon(item)" /></span>
                <span class="text">
                  <span class="name">{{ item.customerName }}</span>
                  <span class="reason">{{ text.reason(item) }}</span>
                </span>
                <span class="rt-visually-hidden">, {{ text.turn(item.turn) }}</span>
              </button>
            </li>
          }
        </ul>
        @if (busy()) {
          <app-skeleton [lineCount]="4" />
        } @else if (items().length < total()) {
          <button type="button" class="rt-button" (click)="load()">{{ t().actions.loadMore }}</button>
        }
      }
      <button dialogActions type="button" class="rt-button" (click)="closed.emit()">{{ t().actions.close }}</button>
    </app-dialog>
  `,
  styles: `
    .list {
      display: grid;
      gap: 2px;
      max-height: 58vh;
      margin: 0 -10px;
      padding: 4px;
      overflow-y: auto;
      list-style: none;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      min-height: 60px;
      padding: 6px 10px;
      border: 0;
      border-radius: 30px;
      background: none;
      color: var(--rt-ink);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .row:hover {
      background: var(--rt-note);
    }
    .icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 46px;
      height: 46px;
      border: 2px solid transparent;
      border-radius: 50%;
      background: var(--rt-yours);
      --icon-size: 24px;
    }
    .icon--Overdue {
      background: var(--rt-overdue);
      color: var(--rt-on-dark);
    }
    .icon--Team {
      background: var(--rt-team);
    }
    .icon--Others {
      border: 2px dashed var(--rt-others-border);
      background: var(--rt-others);
    }
    .text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      line-height: 1.3;
    }
    .name {
      font-size: 17px;
      font-weight: 800;
      overflow-wrap: anywhere;
    }
    .reason {
      color: var(--rt-ink-soft);
    }
  `,
})
export class StationDialog {
  readonly station = input.required<BoardStationName | null>();
  readonly opened = output<BoardItemDto>();
  readonly closed = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly errors = inject(ErrorMessages);
  protected readonly text = inject(BoardText);
  protected readonly t = inject(I18n).t;

  protected readonly items = signal<readonly BoardItemDto[]>([]);
  protected readonly total = signal(0);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly heading = computed(() => {
    const station = this.station();
    return station ? this.t().board.station[station] : '';
  });

  constructor() {
    effect(() => {
      if (this.station()) {
        untracked(() => {
          this.items.set([]);
          this.total.set(0);
          this.load();
        });
      }
    });
  }

  protected load(): void {
    const station = this.station();
    if (!station) {
      return;
    }
    this.error.set(null);
    this.busy.set(true);

    this.api.boardStation(station, Math.floor(this.items().length / PAGE) + 1, PAGE).subscribe({
      next: (page) => {
        // The dialog may have been closed, or opened for another station, in the meantime.
        if (this.station() === station) {
          this.items.update((items) => [...items, ...page.items]);
          this.total.set(page.totalCount);
          this.busy.set(false);
        }
      },
      error: (error: unknown) => {
        if (this.station() === station) {
          this.busy.set(false);
          this.error.set(this.errors.for(error));
        }
      },
    });
  }
}
