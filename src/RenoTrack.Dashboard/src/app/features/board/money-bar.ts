import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ReceivablesSummaryDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';

/** What came in, what is still to come and what is late. Each part opens the invoices it counts. */
@Component({
  selector: 'app-money-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <section class="money" [attr.aria-label]="t().board.money">
      @for (part of parts(); track part.id) {
        <a [class]="'part part--' + part.id" [style.flex-grow]="part.weight" routerLink="/rechnungen" [queryParams]="part.query">
          <strong class="figure">{{ part.figure }}</strong>
          <span>{{ part.label }}</span>
        </a>
      }
    </section>
  `,
  styles: `
    .money {
      display: flex;
      gap: calc(6 * var(--u));
    }
    .part {
      display: flex;
      flex: 1 1 calc(130 * var(--u));
      flex-direction: column;
      justify-content: center;
      min-height: calc(64 * var(--u));
      padding: calc(5 * var(--u)) calc(22 * var(--u));
      border-radius: calc(12 * var(--u));
      background: var(--rt-surface);
      color: var(--rt-ink);
      font-size: calc(16 * var(--u));
      font-weight: 600;
      line-height: 1.2;
      text-decoration: none;
      white-space: nowrap;
    }
    .part:first-child {
      border-top-left-radius: calc(32 * var(--u));
      border-bottom-left-radius: calc(32 * var(--u));
    }
    .part:last-child {
      border-top-right-radius: calc(32 * var(--u));
      border-bottom-right-radius: calc(32 * var(--u));
    }
    .part:hover {
      text-decoration: underline;
    }
    .part--paid {
      background: var(--rt-road);
      color: var(--rt-on-dark);
    }
    .part--late {
      background: var(--rt-overdue-soft);
      color: var(--rt-error);
    }
    .figure {
      font-size: calc(24 * var(--u));
      font-weight: 800;
    }
    @media (max-width: 899px) {
      .money {
        flex-wrap: wrap;
      }
    }
  `,
})
export class MoneyBar {
  readonly receivables = input.required<ReceivablesSummaryDto>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;

  protected readonly parts = computed(() => {
    const { paidGross, openGross, overdueGross } = this.receivables();
    const t = this.t().board;
    // The open sum contains the late one, as in the panel above the list of invoices.
    const toCome = openGross - overdueGross;
    const all = paidGross + openGross || 1;
    const part = (id: string, value: number, label: string, query: Readonly<Record<string, string>>) => ({
      id,
      label,
      query,
      figure: this.i18n.wholeEuros(value),
      weight: 0.4 + (value / all) * 3,
    });

    return [
      part('paid', paidGross, t.paid, { status: 'Paid' }),
      part('open', toCome, t.toCome, { status: 'Sent' }),
      ...(overdueGross > 0 ? [part('late', overdueGross, t.overdue, { overdue: 'true' })] : []),
    ];
  });
}
