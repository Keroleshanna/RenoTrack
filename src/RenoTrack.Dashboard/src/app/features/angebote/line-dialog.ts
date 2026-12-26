import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import {
  AMOUNT_MAX,
  ITEM_DESCRIPTION_MAX,
  ITEM_SPECIFICATION_MAX,
  ItemDto,
  QUANTITY_MAX,
  STANDARD_UNITS,
  UNIT_MAX,
  VAT_RATES,
  VatRateDto,
} from '../../core/api/contracts';
import { notBlank } from '../../core/forms/not-blank';
import { maxDecimals, moneyValidators } from '../../core/forms/number-validators';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { UnitLabelPipe } from '../../shared/ui/unit-label';

export interface LineValue {
  readonly description: string;
  readonly specification: string | null;
  readonly unitCode: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly vatRate: VatRateDto;
}

/**
 * A line with all its fields: to write one by hand, and to change what a line says and its unit.
 *
 * A line that came from the Catalog is as free to edit as any other, because the copy is independent
 * once it exists (BR-8).
 */
@Component({
  selector: 'app-line-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Dialog, UnitLabelPipe],
  templateUrl: './line-dialog.html',
  styles: `
    .form,
    .grid {
      display: grid;
      gap: var(--rt-space-4);
    }
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .unit-toggle {
      justify-self: start;
      align-self: flex-start;
    }
    @media (max-width: 599px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class LineDialog {
  readonly open = input.required<boolean>();
  /** The line being changed, or null to write a new one. */
  readonly item = input<ItemDto | null>(null);
  readonly busy = input(false);

  readonly saved = output<LineValue>();
  readonly closed = output<void>();

  protected readonly t = inject(I18n).t;
  protected readonly units = STANDARD_UNITS;
  protected readonly vatRates = VAT_RATES;
  protected readonly limits = {
    description: ITEM_DESCRIPTION_MAX,
    specification: ITEM_SPECIFICATION_MAX,
    unit: UNIT_MAX,
  };

  /** The unit is typed rather than chosen from the standard ones. */
  protected readonly customUnit = signal(false);

  protected readonly form = new FormGroup({
    description: new FormControl('', { nonNullable: true, validators: [Validators.required, notBlank] }),
    specification: new FormControl('', { nonNullable: true }),
    unitCode: new FormControl<string>('m2', { nonNullable: true, validators: [Validators.required, notBlank] }),
    quantity: new FormControl<number | null>(1, {
      validators: [Validators.required, Validators.min(0.01), Validators.max(QUANTITY_MAX), maxDecimals(2)],
    }),
    // Empty rather than 0: a price nobody entered must not become a line that costs nothing.
    unitPrice: new FormControl<number | null>(null, { validators: [...moneyValidators(0), Validators.max(AMOUNT_MAX)] }),
    vatRate: new FormControl<VatRateDto>('Standard', { nonNullable: true }),
  });

  constructor() {
    effect(() => {
      if (this.open()) {
        untracked(() => this.fill(this.item()));
      }
    });
  }

  protected toggleCustomUnit(custom: boolean): void {
    this.customUnit.set(custom);
    this.form.patchValue({ unitCode: custom ? '' : 'm2' });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    this.saved.emit({
      description: value.description.trim(),
      specification: value.specification.trim() || null,
      unitCode: value.unitCode.trim(),
      quantity: value.quantity!,
      unitPrice: value.unitPrice!,
      vatRate: value.vatRate,
    });
  }

  protected invalid(control: keyof typeof this.form.controls): boolean {
    const { touched, invalid } = this.form.controls[control];
    return touched && invalid;
  }

  private fill(item: ItemDto | null): void {
    this.form.reset({
      description: item?.description ?? '',
      specification: item?.specification ?? '',
      unitCode: item?.unit ?? 'm2',
      quantity: item?.quantity ?? 1,
      unitPrice: item?.unitPrice ?? null,
      vatRate: item?.vatRate ?? 'Standard',
    });
    // Typed rather than chosen, so that correcting the text does not rewrite the unit.
    this.customUnit.set(!!item && !(STANDARD_UNITS as readonly string[]).includes(item.unit));
  }
}
