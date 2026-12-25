import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';

import { InspectorOpenWorkDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';

/** What somebody still has assigned, or why that is not known: `null` while it is being read. */
export type OpenWorkState = InspectorOpenWorkDto | 'unavailable' | null;

/** The work an Inspector still has, shown before their account is deactivated or removed (D83). */
@Component({
  selector: 'app-open-work',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div aria-live="polite">
      <p class="rt-label">{{ t().users.openWorkTitle }}</p>
      @if (work(); as work) {
        @if (work === 'unavailable') {
          <p class="rt-caption">{{ t().users.openWorkUnavailable }}</p>
        } @else {
          <dl class="list">
            <dt>{{ t().users.openLeads }}</dt>
            <dd>{{ work.openLeads }}</dd>
            <dt>{{ t().users.openInspections }}</dt>
            <dd>{{ work.openInspections }}</dd>
            @if (withAngebote()) {
              <dt>{{ t().users.activeAngebote }}</dt>
              <dd>{{ work.activeAngebote }}</dd>
            }
          </dl>
        }
      } @else {
        <p class="rt-caption">{{ t().users.openWorkLoading }}</p>
      }
    </div>
  `,
  styles: `
    .list {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--rt-space-1) var(--rt-space-4);
      margin: var(--rt-space-2) 0 0;
    }
    .list dd {
      margin: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
  `,
})
export class OpenWork {
  readonly work = input.required<OpenWorkState>();
  readonly withAngebote = input(false);

  protected readonly t = inject(I18n).t;
}
