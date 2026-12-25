import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { ReceivablesSummaryDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { SegmentedBar } from '../charts/charts';

/**
 * What customers owe, and what this year brought in (D125). Shown in the Cockpit and above the invoices.
 *
 * The bar splits one total, the open amount, into what is not due yet and what is overdue. The year's
 * figures stand below it as text, because they answer a different question and do not add up with it.
 */
@Component({
  selector: 'app-receivables-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedBar],
  template: `
    <header class="rt-panel__head">
      <div>
        <h2 class="rt-subtitle">{{ t().receivables.heading }}</h2>
        <p class="rt-panel__sub">{{ t().receivables.subheading }}</p>
      </div>
      <div class="rt-panel__aside">
        <span class="rt-label">{{ t().receivables.open }}</span>
        <span class="rt-panel__aside-value">{{ euros(summary().openGross) }}</span>
      </div>
    </header>

    @if (summary().openCount) {
      <app-segmented-bar [segments]="segments()" [caption]="t().receivables.heading" />
    } @else {
      <p class="rt-body rt-muted">{{ t().receivables.nothingOpen }}</p>
    }

    <dl class="figures">
      @for (figure of figures(); track figure.label) {
        <div>
          <dt class="rt-caption">{{ figure.label }}</dt>
          <dd>{{ figure.value }}</dd>
        </div>
      }
    </dl>
  `,
  styles: `
    :host {
      display: block;
    }
    .figures {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: var(--rt-space-3) var(--rt-space-4);
      margin: var(--rt-space-5) 0 0;
      padding-top: var(--rt-space-4);
      border-top: 1px solid var(--rt-border);
    }
    .figures dd {
      margin: 2px 0 0;
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ReceivablesPanel {
  readonly summary = input.required<ReceivablesSummaryDto>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;

  protected readonly segments = computed(() => {
    const { openGross, overdueGross } = this.summary();
    const t = this.t().receivables;
    const notDue = openGross - overdueGross;

    return [
      { id: 'open', label: t.notDue, value: notDue, formatted: this.euros(notDue), color: '--rt-money-open' },
      {
        id: 'overdue',
        label: t.overdue,
        value: overdueGross,
        formatted: this.euros(overdueGross),
        color: '--rt-money-overdue',
      },
    ];
  });

  protected readonly figures = computed(() => {
    const summary = this.summary();
    const t = this.t().receivables;
    const year = (label: string) => this.i18n.format(label, summary.year);

    return [
      { label: year(t.issued), value: this.euros(summary.issuedGross) },
      { label: year(t.paid), value: this.euros(summary.paidGross) },
      ...(summary.voidedGross ? [{ label: year(t.voided), value: this.euros(summary.voidedGross) }] : []),
      ...(summary.draftCount
        ? [{ label: this.i18n.format(t.drafts, summary.draftCount), value: this.euros(summary.draftGross) }]
        : []),
    ];
  });

  protected euros(value: number): string {
    return this.i18n.wholeEuros(value);
  }
}
