import { formatCurrency, formatDate } from '@angular/common';
import { Injectable, computed, inject } from '@angular/core';

import { BoardItemDto, BoardStationName, BoardStepDto, BoardTurnDto } from '../../core/api/contracts';
import { Auth } from '../../core/auth/auth';
import { addDays, isoDate } from '../../core/format/calendar';
import { I18n } from '../../core/i18n/i18n';
import { IconName } from '../../shared/ui/icons';

export const STATION_ICONS: Readonly<Record<BoardStationName, IconName>> = {
  New: 'customer',
  Visit: 'house',
  Quote: 'document',
  Deciding: 'hourglass',
  Site: 'hammer',
  Invoice: 'euro',
};

/** The picture of the next step. Total over the steps, so a new one cannot be drawn without one. */
const STEP_ICONS: Readonly<Record<BoardStepDto, IconName>> = {
  ScheduleVisit: 'calendar',
  MissedVisit: 'house',
  CompleteVisit: 'house',
  WriteQuote: 'pen',
  ReworkQuote: 'document',
  FinishDraft: 'pen',
  ReviewQuote: 'eye',
  SendQuote: 'send',
  FollowUp: 'phone',
  CreateProject: 'hammer',
  CompleteProject: 'check',
  SendInvoice: 'send',
  RecordPayment: 'euro',
};

const KEY_OF_KIND = { Lead: 'lead', Angebot: 'angebot', Project: 'projekt', Invoice: 'rechnung' } as const;

/**
 * What stands after `?kunde=`. An invoice is only read inside its project (D82), so its key names both and
 * a copied address still opens.
 */
export function sheetKey(item: BoardItemDto): string {
  return item.kind === 'Invoice' ? `rechnung-${item.projectId}-${item.id}` : `${KEY_OF_KIND[item.kind]}-${item.id}`;
}

/**
 * Puts what the server says about an item into words. It decides nothing: station, turn, step and every
 * figure are the server's (D78, D162).
 */
@Injectable({ providedIn: 'root' })
export class BoardText {
  private readonly i18n = inject(I18n);
  private readonly role = inject(Auth).role;
  private readonly t = this.i18n.t;

  readonly turns = computed(() => (this.role() === 'admin' ? this.t().board.turnAdmin : this.t().board.turnInspector));

  icon(item: BoardItemDto): IconName {
    return item.step ? STEP_ICONS[item.step] : STATION_ICONS[item.station];
  }

  turn(turn: BoardTurnDto): string {
    return this.turns()[turn];
  }

  /** The short line under a large circle: how long it waits, or how much it is about. */
  tag(item: BoardItemDto): string {
    switch (item.step) {
      case 'ReviewQuote':
      case 'SendQuote':
      case 'CreateProject':
      case 'SendInvoice':
      case 'RecordPayment':
        return item.amount === null ? '' : this.i18n.wholeEuros(item.amount);
      case 'MissedVisit':
      case 'CompleteVisit':
        return item.scheduledAt ? this.visitTag(item) : '';
      default:
        return item.since ? this.age(item.since) : '';
    }
  }

  /** The day beside a small mark that stands for a visit: "heute 17:00", "Do 31.". */
  appointment(item: BoardItemDto): string {
    if (item.station !== 'Visit' || !item.scheduledAt) {
      return '';
    }
    return item.isVisitToday ? this.todayAt(item.scheduledAt) : this.format(item.scheduledAt, this.dayPattern(item.scheduledAt));
  }

  /** One sentence that says why this customer stands here. */
  reason(item: BoardItemDto): string {
    const t = this.t().board.reason;
    const who = item.inspectorName ?? this.t().roles.inspector;
    const amount = item.amount === null ? '' : this.i18n.wholeEuros(item.amount);
    const f = this.i18n.format.bind(this.i18n);

    switch (item.step) {
      case 'ScheduleVisit':
        return this.daysAgo(item.since) < 1 ? t.newToday : f(t.waitsForVisit, this.since(item.since));
      case 'MissedVisit':
        return f(t.visitMissed, this.day(item.scheduledAt));
      case 'CompleteVisit':
        return f(t.visitYours, this.when(item.scheduledAt));
      case 'WriteQuote':
        return t.writeYours;
      case 'ReworkQuote':
        return t.rework;
      case 'FinishDraft':
        return t.draft;
      case 'ReviewQuote':
        return f(t.review, who);
      case 'SendQuote':
        return t.approved;
      case 'FollowUp':
        return f(t.noAnswer, this.since(item.since));
      case 'CreateProject':
        return t.saidYes;
      case 'CompleteProject':
        return t.projectPaid;
      case 'SendInvoice':
        return f(t.invoiceDraft, amount);
      case 'RecordPayment':
        return f(t.invoiceOverdue, amount, this.since(item.dueDate));
    }

    switch (item.station) {
      case 'New':
        return t.newToday;
      case 'Visit':
        return item.scheduledAt ? f(t.visitPlanned, who, this.when(item.scheduledAt)) : t.noVisitYet;
      case 'Quote':
        return item.turn === 'Team' ? f(t.writes, who) : t.withOffice;
      case 'Deciding':
        return f(t.hasQuote, this.since(item.since));
      case 'Site':
        return item.kind === 'Angebot' ? t.saidYes : item.isOnHold ? t.projectHold : f(t.project, amount);
      case 'Invoice':
        return f(t.invoiceOpen, amount, this.date(item.dueDate));
    }
  }

  /** Everything a mark says with its colour, size and picture, for somebody who hears it. */
  label(item: BoardItemDto): string {
    return [item.customerName, this.turn(item.turn), this.reason(item)].join(', ');
  }

  /** "heute um 11:00", "am Do 18. um 10:00". */
  when(local: string | null): string {
    return local ? this.i18n.format(this.t().board.atTime, this.day(local), this.format(local, this.t().formats.time)) : '';
  }

  /** "heute", "gestern", "am Do 18." */
  day(local: string | null): string {
    if (!local) {
      return '';
    }
    const t = this.t().board;
    const days = this.daysAgo(local);
    if (days === 0) return t.todayTag;
    if (days === 1) return t.yesterday;
    if (days === -1) return t.tomorrow;
    return this.i18n.format(t.onDay, days > 6 ? this.date(local) : this.format(local, t.dayFormat));
  }

  date(value: string | null): string {
    return value ? this.format(value, this.t().formats.date) : '';
  }

  /** "seit 4 Tagen", "seit gestern". */
  since(instant: string | null): string {
    const t = this.t().board.reason;
    const days = this.daysAgo(instant);
    return days < 1 ? t.sinceToday : days === 1 ? t.sinceOneDay : this.i18n.format(t.sinceDays, days);
  }

  private age(instant: string): string {
    const t = this.t().board;
    const days = this.daysAgo(instant);
    return days < 1 ? t.todayTag : days === 1 ? t.oneDay : this.i18n.format(t.days, days);
  }

  private visitTag({ scheduledAt, isVisitToday }: BoardItemDto): string {
    return isVisitToday
      ? this.todayAt(scheduledAt!)
      : this.daysAgo(scheduledAt) === 1
        ? this.t().board.yesterday
        : this.format(scheduledAt!, this.dayPattern(scheduledAt!));
  }

  private todayAt(local: string): string {
    return `${this.t().board.todayTag} ${this.format(local, this.t().formats.time)}`;
  }

  /** "Do 31." says which day only within a week of today; further away the month belongs to it. */
  private dayPattern(local: string): string {
    return Math.abs(this.daysAgo(local)) < 7 ? this.t().board.dayFormat : this.t().board.dayMonthFormat;
  }

  /** Calendar days, not periods of 24 hours: yesterday evening is yesterday. */
  private daysAgo(value: string | null): number {
    if (!value) {
      return 0;
    }
    const day = addDays(new Date(value), 0).getTime();
    return Math.round((addDays(new Date(), 0).getTime() - day) / 86_400_000);
  }

  private format(value: string | Date, pattern: string): string {
    return formatDate(value, pattern, this.i18n.locale());
  }

  /** An amount to the cent, as the document will show it. */
  money(value: number): string {
    return formatCurrency(value, this.i18n.locale(), '€', 'EUR', '1.2-2');
  }

  weekday(day: Date): string {
    return isoDate(day) === isoDate(new Date()) ? this.t().board.today : this.format(day, this.t().board.dayFormat);
  }
}
