import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { BoardItemDto, BoardStationDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { News } from '../../core/news/news';
import { Icon } from '../../shared/ui/icons';
import { BoardMark } from './board-mark';
import { STATION_ICONS } from './board-text';

/** What one station can show before it stops being readable at a glance. */
export const MAX_LARGE = 4;
export const MAX_SMALL = 6;
export const MAX_SMALL_WHEN_FULL = 4;

export interface StationMarks {
  readonly large: readonly BoardItemDto[];
  readonly small: readonly BoardItemDto[];
  /** Everybody who is not drawn. */
  readonly rest: number;
}

/** Which of the server's items are drawn, and how many are only counted. The order is the server's. */
export function marksOf(station: BoardStationDto): StationMarks {
  const mine = station.items.filter(({ turn }) => turn === 'Overdue' || turn === 'Yours');
  const large = mine.slice(0, MAX_LARGE);
  const small = station.items
    .filter((item) => !mine.includes(item))
    .slice(0, large.length >= 3 ? MAX_SMALL_WHEN_FULL : MAX_SMALL);
  return { large, small, rest: station.total - large.length - small.length };
}

/** One stop on the road, with the customers who stand there. */
@Component({
  selector: 'app-board-station',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, BoardMark, Icon],
  template: `
    <section class="station" [class.station--empty]="!station().total" [attr.aria-labelledby]="'station-' + station().station">
      <div class="stop">
        <span class="stop__circle"><app-icon [name]="icon()" /></span>
        @if (news(); as news) {
          <!-- The red number: only website enquiries and accepted quotes, each where it belongs (D160). -->
          <a class="badge" routerLink="/benachrichtigungen" [attr.aria-label]="news.label">{{ news.count }}</a>
        }
      </div>

      <h2 class="heading" [id]="'station-' + station().station">
        @if (station().total) {
          <button type="button" class="heading__button" (click)="listed.emit(station())" [attr.aria-label]="listLabel()">
            {{ name() }} <span class="count">{{ station().total }}</span>
          </button>
        } @else {
          <span>{{ name() }}</span>
        }
      </h2>

      <div class="marks">
        @if (marks(); as marks) {
          @if (marks.large.length) {
            <div class="large">
              @for (item of marks.large; track item.kind + item.id) {
                <app-board-mark [item]="item" [large]="true" (opened)="opened.emit($event)" />
              }
            </div>
          }
          @if (marks.small.length || marks.rest) {
            <div class="small">
              @for (item of marks.small; track item.kind + item.id) {
                <app-board-mark [item]="item" (opened)="opened.emit($event)" />
              }
              @if (marks.rest) {
                <button type="button" class="more" (click)="listed.emit(station())" [attr.aria-label]="moreLabel(marks.rest)">
                  {{ i18n.format(t().board.more, marks.rest) }}
                </button>
              }
            </div>
          }
        }
        @if (!station().total) {
          <p class="empty">{{ t().board.stationEmpty }}</p>
        }
      </div>
    </section>
  `,
  styleUrl: './board-station.scss',
})
export class BoardStation {
  readonly station = input.required<BoardStationDto>();
  readonly opened = output<BoardItemDto>();
  readonly listed = output<BoardStationDto>();

  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  private readonly unseen = inject(News);

  protected readonly name = computed(() => this.t().board.station[this.station().station]);
  protected readonly icon = computed(() => STATION_ICONS[this.station().station]);
  protected readonly marks = computed(() => marksOf(this.station()));
  protected readonly listLabel = computed(() =>
    this.i18n.format(this.t().board.stationList, this.name(), this.station().total),
  );

  protected readonly news = computed(() => {
    const t = this.t().board;
    const { station } = this.station();
    const [count, label] =
      station === 'New'
        ? [this.unseen.unseenLeads(), t.newLeads]
        : station === 'Site'
          ? [this.unseen.unseenAcceptances(), t.newAcceptances]
          : [0, ''];
    return count ? { count: count > 99 ? '99+' : count, label: this.i18n.format(label, count) } : null;
  });

  protected moreLabel(rest: number): string {
    return this.i18n.format(this.t().board.moreLabel, this.name(), rest);
  }
}
