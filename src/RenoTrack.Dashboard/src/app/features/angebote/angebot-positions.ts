import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';

import { AngebotDetailDto, ItemDto, VAT_PERCENT, VatRateDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { EmptyState } from '../../shared/ui/state-panels';
import { UnitLabelPipe } from '../../shared/ui/unit-label';
import { capabilitiesFor } from './angebot-capabilities';

/**
 * The sections and lines of a quote that is no longer being written, laid out as the customer reads them.
 * Writing is `quote-builder`'s part. No total is computed here: the server's are shown (D81).
 */
@Component({
  selector: 'app-angebot-positions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DecimalPipe, EmptyState, UnitLabelPipe],
  templateUrl: './angebot-positions.html',
  styleUrl: './angebot-positions.scss',
})
export class AngebotPositions {
  readonly angebot = input.required<AngebotDetailDto>();
  readonly changed = output<void>();

  private readonly actions = inject(ActionRunner);
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly busy = this.actions.busy;
  protected readonly capabilities = computed(() => capabilitiesFor(this.auth.role(), this.angebot().status));

  /** FR-4.10. Offered on lines written by hand, because a Catalog line is in the Catalog already. */
  protected saveToCatalog(item: ItemDto): void {
    this.actions.run(this.api.saveItemAsCatalogItem(item.id), {
      success: this.t().angebotDetail.savedToCatalog,
      reload: () => this.changed.emit(),
      conflict: this.t().angebotDetail.conflictReloaded,
    });
  }

  protected vatPercent(rate: VatRateDto): number {
    return VAT_PERCENT[rate];
  }
}
