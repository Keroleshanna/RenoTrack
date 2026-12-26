import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';

import { AMOUNT_MAX, ItemDto, QUANTITY_MAX, VAT_RATES, VatRateDto } from '../../core/api/contracts';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { decimalText, hasCentsAtMost, parseDecimal } from '../../core/format/decimal';
import { I18n } from '../../core/i18n/i18n';
import { Icon } from '../../shared/ui/icons';
import { UnitLabelPipe } from '../../shared/ui/unit-label';
import { BoardText } from '../board/board-text';

/** What can be changed in the row itself. */
export type LineChange = Partial<Pick<ItemDto, 'quantity' | 'unitPrice' | 'vatRate'>>;

/** The server's item and how often everything typed was thrown away; either starts a field anew. */
interface Source {
  readonly item: ItemDto;
  readonly generation: number;
}

/**
 * One line of a quote being written: the numbers are typed where they stand.
 *
 * A finished field is handed over when it is left. A field that is still being typed in survives the
 * re-reading of the document that another field's saving causes.
 */
@Component({
  selector: 'app-quote-line',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, UnitLabelPipe],
  template: `
    <div class="line">
      <div class="what">
        <button type="button" class="name" [title]="t().builder.text" (click)="edited.emit()">{{ item().description }}</button>
        @if (item().specification) {
          <span class="specification">{{ item().specification }}</span>
        }
        @if (canSaveToCatalog() && !item().catalogItemId) {
          @if (item().savedToCatalog) {
            <span class="specification">{{ t().angebotDetail.inCatalog }}</span>
          } @else {
            <button type="button" class="keep" [disabled]="busy()" (click)="kept.emit()">{{ t().angebotDetail.saveToCatalog }}</button>
          }
        }
      </div>

      <span class="field">
        <input
          #amount
          class="rt-input number"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [class.number--wrong]="quantity() === null"
          [attr.aria-label]="i18n.format(t().builder.quantity, item().description)"
          [attr.aria-invalid]="quantity() === null"
          [value]="quantityText()"
          (input)="quantityText.set($any($event.target).value)"
          (change)="save()"
          (keydown.enter)="$any($event.target).blur()"
        />
        <span class="unit">{{ item().unit | unitLabel: t() }}</span>
      </span>

      <span class="field">
        <input
          class="rt-input number number--price"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [class.number--wrong]="price() === null"
          [attr.aria-label]="i18n.format(t().builder.price, item().description)"
          [attr.aria-invalid]="price() === null"
          [value]="priceText()"
          (input)="priceText.set($any($event.target).value)"
          (change)="save()"
          (keydown.enter)="$any($event.target).blur()"
        />
        <span aria-hidden="true">€</span>
      </span>

      <select
        class="rt-select vat"
        [attr.aria-label]="i18n.format(t().builder.vat, item().description)"
        [value]="vat()"
        (change)="vat.set($any($event.target).value); save()"
      >
        @for (rate of rates; track rate.value) {
          <option [value]="rate.value" [selected]="rate.value === vat()">{{ rate.percent }} %</option>
        }
      </select>

      <strong class="total" [class.total--old]="dirty()">{{ text.money(item().lineTotal) }}</strong>

      <button type="button" class="remove" [disabled]="busy()" [attr.aria-label]="i18n.format(t().builder.removeLine, item().description)" (click)="removed.emit()">
        <app-icon name="close" />
      </button>
    </div>
    @if (invalid()) {
      <p class="rt-field__error" role="alert">
        {{ quantity() === null ? t().angebotDetail.quantityInvalid : t().angebotDetail.priceInvalid }}
      </p>
    }
  `,
  styleUrl: './quote-line.scss',
})
export class QuoteLine {
  readonly item = input.required<ItemDto>();
  readonly generation = input(0);
  readonly busy = input(false);
  readonly canSaveToCatalog = input(false);
  /** True for the line that was just added, or whose tile was pressed. */
  readonly focused = input(false);

  readonly changed = output<LineChange>();
  readonly edited = output<void>();
  readonly removed = output<void>();
  readonly kept = output<void>();

  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;
  protected readonly rates = VAT_RATES;
  private readonly amount = viewChild.required<ElementRef<HTMLInputElement>>('amount');

  private readonly source = computed<Source>(() => ({ item: this.item(), generation: this.generation() }));
  protected readonly quantityText = this.field('quantity');
  protected readonly priceText = this.field('unitPrice');
  protected readonly vat = linkedSignal<Source, VatRateDto>({
    source: this.source,
    computation: ({ item, generation }, before) =>
      before && before.source.generation === generation && before.value !== before.source.item.vatRate
        ? before.value
        : item.vatRate,
  });

  protected readonly quantity = computed(() => within(this.quantityText(), 0.01, QUANTITY_MAX));
  protected readonly price = computed(() => within(this.priceText(), 0, AMOUNT_MAX));

  readonly invalid = computed(() => this.quantity() === null || this.price() === null);
  readonly dirty = computed(() => {
    const { quantity, unitPrice, vatRate } = this.item();
    return this.quantity() !== quantity || this.price() !== unitPrice || this.vat() !== vatRate;
  });

  constructor() {
    guardUnsavedChanges(() => this.dirty());

    effect(() => {
      if (this.focused()) {
        const field = this.amount().nativeElement;
        untracked(() =>
          // After the row is laid out, so that it can be scrolled into view.
          setTimeout(() => {
            field.focus();
            field.select();
          }),
        );
      }
    });
  }

  /** Nothing is sent while a number is wrong: the line would be saved with half of what was meant. */
  protected save(): void {
    if (this.dirty() && !this.invalid()) {
      this.changed.emit({ quantity: this.quantity()!, unitPrice: this.price()!, vatRate: this.vat() });
    }
  }

  private field(name: 'quantity' | 'unitPrice') {
    return linkedSignal<Source, string>({
      source: this.source,
      computation: ({ item, generation }, before) =>
        before && before.source.generation === generation && parseDecimal(before.value) !== before.source.item[name]
          ? before.value
          : name === 'unitPrice' ? priceText(item.unitPrice) : decimalText(item[name]),
    });
  }
}

/** A price always shows its cents, so that the prices of a section stand under each other. */
function priceText(value: number): string {
  return hasCentsAtMost(value) ? decimalText(value.toFixed(2)) : decimalText(value);
}

/** The number, or null when it is none, has a third decimal, or is out of the server's range. */
function within(text: string, min: number, max: number): number | null {
  const value = parseDecimal(text);
  return value !== null && value >= min && value <= max && hasCentsAtMost(value) ? value : null;
}
