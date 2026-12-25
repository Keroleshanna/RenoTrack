import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { InspectionDetailDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';

/** The site visits of one enquiry, in the customer's file (D139). */
@Component({
  selector: 'app-lead-visits',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink],
  template: `
    <header class="rt-panel__head">
      <h2 class="rt-subtitle">{{ t().leadDetail.visits }}</h2>
    </header>

    @if (visits(); as all) {
      @for (visit of all; track visit.id) {
        <a class="visit" [routerLink]="['/besichtigungen', visit.id]">
          <span class="visit__when">
            {{ visit.scheduledAt | date: t().formats.dateTime : undefined : locale() }}
          </span>
          <span>{{ visit.inspectorName }}</span>
          <span class="rt-muted">
            {{ visit.photoCount }}
            {{ visit.photoCount === 1 ? t().inspections.photo : t().inspections.photos }}
          </span>
          <span class="visit__state">
            {{ visit.completedAt ? t().inspections.done : t().inspections.open }}
          </span>
        </a>
      } @empty {
        <p class="rt-caption">{{ t().leadDetail.noVisits }}</p>
      }
    } @else {
      <p class="rt-notice">{{ t().leadDetail.partFailed }}</p>
    }
  `,
  styles: `
    .visit {
      display: grid;
      grid-template-columns: minmax(150px, auto) 1fr auto auto;
      gap: var(--rt-space-2) var(--rt-space-5);
      padding: var(--rt-space-3) var(--rt-space-2);
      border-radius: var(--rt-radius-sm);
      color: inherit;
      font-size: 13.5px;
      text-decoration: none;
    }

    .visit:hover {
      background: var(--rt-surface-sunken);
    }

    .visit__when {
      color: var(--rt-brand);
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }

    .visit__state {
      font-weight: 650;
    }

    @media (max-width: 599px) {
      .visit {
        grid-template-columns: 1fr auto;
      }
    }
  `,
})
export class LeadVisits {
  /** Null when they could not be read. */
  readonly visits = input.required<readonly InspectionDetailDto[] | null>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
}
