import { CurrencyPipe, DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AngebotHeaderDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { StatusChip } from '../../shared/ui/status-chip';

/** The quotes written for one enquiry, in the customer's file (D139). */
@Component({
  selector: 'app-lead-angebote',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DatePipe, RouterLink, StatusChip],
  template: `
    <header class="rt-panel__head">
      <div>
        <h2 class="rt-subtitle">{{ t().leadDetail.angebote }}</h2>
        <p class="rt-panel__sub">{{ t().leadDetail.angeboteHint }}</p>
      </div>
    </header>

    @if (angebote() === null) {
      <p class="rt-notice">{{ t().leadDetail.partFailed }}</p>
    } @else if (angebote()?.length === 0) {
      <p class="rt-caption">{{ t().leadDetail.noAngebote }}</p>
    } @else {
      <div class="rt-table-wrap">
        <table class="rt-table rt-table--cards">
          <thead>
            <tr>
              <th>{{ t().angebote.columns.number }}</th>
              <th>{{ t().angebote.columns.status }}</th>
              <th class="rt-numeric">{{ t().angebote.columns.gross }}</th>
              <th class="rt-numeric">{{ t().angebote.columns.created }}</th>
            </tr>
          </thead>
          <tbody>
            @for (angebot of angebote(); track angebot.id) {
              <tr>
                <td>
                  <a [routerLink]="['/angebote', angebot.id]">{{ angebot.angebotNumber }}</a>
                </td>
                <td [attr.data-label]="t().angebote.columns.status"><app-status-chip kind="angebot" [value]="angebot.status" /></td>
                <td class="rt-numeric strong" [attr.data-label]="t().angebote.columns.gross">
                  {{ angebot.grossTotal | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
                </td>
                <td class="rt-numeric rt-when" [attr.data-label]="t().angebote.columns.created">
                  {{ angebot.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    .strong {
      font-weight: 650;
    }

    .rt-table a {
      color: var(--rt-road);
      font-weight: 600;
      text-decoration: none;
    }

    .rt-table a:hover {
      text-decoration: underline;
    }
  `,
})
export class LeadAngebote {
  /** Null when they could not be read. */
  readonly angebote = input.required<readonly AngebotHeaderDto[] | null>();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
}
