import { CurrencyPipe, DecimalPipe, formatCurrency } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';

import {
  AMOUNT_MAX,
  AngebotDetailDto,
  CatalogItemDto,
  ITEM_DESCRIPTION_MAX,
  ITEM_SPECIFICATION_MAX,
  ItemDto,
  QUANTITY_MAX,
  SECTION_TITLE_MAX,
  STANDARD_UNITS,
  SectionDetailDto,
  UNIT_MAX,
  VAT_PERCENT,
  VAT_RATES,
  VatRateDto,
} from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { maxDecimals, moneyValidators } from '../../core/forms/number-validators';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { EmptyState } from '../../shared/ui/state-panels';
import { UnitLabelPipe } from '../../shared/ui/unit-label';
import { capabilitiesFor } from './angebot-capabilities';
import { CatalogPicker } from './catalog-picker';

/** What a confirmation is about to delete: a whole section, or one line. */
interface Removal {
  readonly section: SectionDetailDto;
  readonly item: ItemDto | null;
}

/**
 * The quote's sections and lines, and everything that edits them (Wireframe D1).
 *
 * Every write carries the version of the document as it was last read (D115), and the document is read
 * again afterwards. No total is computed here: the server's are shown (D81).
 *
 * The {@link ActionRunner} is the page's own, so that one action at a time holds for the whole quote and
 * not only for this part of it.
 */
@Component({
  selector: 'app-angebot-positions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DecimalPipe, ReactiveFormsModule, CatalogPicker, Dialog, EmptyState, UnitLabelPipe],
  templateUrl: './angebot-positions.html',
  styleUrl: './angebot-positions.scss',
})
export class AngebotPositions {
  readonly angebot = input.required<AngebotDetailDto>();

  /** The document was written, or a write was refused because it had moved on: read it again. */
  readonly changed = output<void>();

  private readonly actions = inject(ActionRunner);
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly busy = this.actions.busy;
  protected readonly capabilities = computed(() => capabilitiesFor(this.auth.role(), this.angebot().status));

  protected readonly units = STANDARD_UNITS;
  protected readonly vatRates = VAT_RATES;
  protected readonly limits = {
    title: SECTION_TITLE_MAX,
    description: ITEM_DESCRIPTION_MAX,
    specification: ITEM_SPECIFICATION_MAX,
    unit: UNIT_MAX,
  };

  protected readonly sectionDialogOpen = signal(false);
  /** The section being renamed, or `null` while adding one. */
  protected readonly renaming = signal<SectionDetailDto | null>(null);
  protected readonly itemDialogSection = signal<SectionDetailDto | null>(null);
  /** The line being corrected, or `null` while adding one. */
  protected readonly editingItem = signal<ItemDto | null>(null);
  protected readonly pickerOpen = signal(false);
  protected readonly removing = signal<Removal | null>(null);
  /** The unit is typed rather than chosen from the standard ones. */
  protected readonly customUnit = signal(false);

  protected readonly sectionForm = new FormGroup({
    title: new FormControl('', { nonNullable: true, validators: [Validators.required, notBlank] }),
  });

  /**
   * `catalogItemId` decides which of FR-4.9's two modes the request uses. With it set, the server takes
   * description, specification and unit from the Catalog, so those three are locked: text typed into them
   * would be lost without a word.
   */
  protected readonly itemForm = new FormGroup({
    catalogItemId: new FormControl<number | null>(null),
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

  // ---- Sections ----------------------------------------------------------------------------------

  protected openSectionDialog(section: SectionDetailDto | null): void {
    this.renaming.set(section);
    this.sectionForm.reset({ title: section?.title ?? '' });
    this.sectionDialogOpen.set(true);
  }

  protected saveSection(): void {
    if (this.sectionForm.invalid) {
      this.sectionForm.markAllAsTouched();
      return;
    }

    const { id, version, sections } = this.angebot();
    const title = this.sectionForm.getRawValue().title.trim();
    const section = this.renaming();
    const t = this.t().angebotDetail;

    this.write(
      section
        ? this.api.updateSection(id, version, section.id, { title, position: this.positionOf(section) })
        : // Behind the last one. Not the number of sections: after a removal that number is taken.
          this.api.addSection(id, version, title, Math.max(0, ...sections.map((s) => s.sortOrder)) + 1),
      section ? t.sectionUpdated : t.sectionAdded,
      () => this.sectionDialogOpen.set(false),
    );
  }

  protected moveSection(section: SectionDetailDto, by: -1 | 1): void {
    const { id, version } = this.angebot();

    this.write(
      this.api.updateSection(id, version, section.id, {
        title: section.title,
        position: this.positionOf(section) + by,
      }),
      this.t().angebotDetail.sectionMoved,
    );
  }

  /** Asks first when there is work to lose. An empty section is removed at once. */
  protected removeSection(section: SectionDetailDto): void {
    this.removing.set({ section, item: null });
    if (section.items.length === 0) {
      this.confirmRemoval();
    }
  }

  // ---- Lines -------------------------------------------------------------------------------------

  protected openItemDialog(section: SectionDetailDto): void {
    this.editingItem.set(null);
    this.itemForm.reset({
      catalogItemId: null,
      description: '',
      specification: '',
      unitCode: 'm2',
      quantity: 1,
      unitPrice: null,
      vatRate: 'Standard',
    });
    this.lockCatalogFields(false);
    this.customUnit.set(false);
    this.itemDialogSection.set(section);
  }

  /**
   * Opens the same dialog to correct an existing line. A line that came from the Catalog is as free to
   * edit as any other, because the copy is independent once it exists (BR-8).
   */
  protected openEditItem(section: SectionDetailDto, item: ItemDto): void {
    this.itemForm.reset({
      catalogItemId: item.catalogItemId,
      description: item.description,
      specification: item.specification ?? '',
      unitCode: item.unit,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      vatRate: item.vatRate,
    });
    this.lockCatalogFields(false);
    // Typed rather than chosen, so that correcting the price does not rewrite the unit.
    this.customUnit.set(!isStandardUnit(item.unit));
    this.editingItem.set(item);
    this.itemDialogSection.set(section);
  }

  /** The price is a suggestion and may be changed; the rest comes from the Catalog as it is. */
  protected useCatalogItem(item: CatalogItemDto): void {
    this.itemForm.patchValue({
      catalogItemId: item.id,
      description: item.title,
      specification: item.defaultSpecification ?? '',
      unitCode: item.defaultUnit,
      unitPrice: item.suggestedUnitPrice,
    });
    this.lockCatalogFields(true);
    this.customUnit.set(!isStandardUnit(item.defaultUnit));
    this.pickerOpen.set(false);
  }

  /** Keeps what the Catalog filled in as a starting point the user may now change. */
  protected clearCatalogLink(): void {
    this.itemForm.patchValue({ catalogItemId: null });
    this.lockCatalogFields(false);
  }

  protected toggleCustomUnit(custom: boolean): void {
    this.customUnit.set(custom);
    this.itemForm.patchValue({ unitCode: custom ? '' : 'm2' });
  }

  protected closeItemDialog(): void {
    this.itemDialogSection.set(null);
    this.editingItem.set(null);
  }

  protected saveItem(): void {
    const section = this.itemDialogSection();
    if (!section) {
      return;
    }
    if (this.itemForm.invalid) {
      this.itemForm.markAllAsTouched();
      return;
    }

    const { id, version } = this.angebot();
    const value = this.itemForm.getRawValue();
    const line = {
      description: value.description.trim(),
      specification: value.specification.trim() || null,
      unitCode: value.unitCode.trim(),
      quantity: value.quantity!,
      unitPrice: value.unitPrice!,
      vatRate: value.vatRate,
    };
    const editing = this.editingItem();
    const t = this.t().angebotDetail;

    this.write(
      editing
        ? this.api.updateItem(id, version, editing.id, line)
        : this.api.addItem(id, version, { sectionId: section.id, catalogItemId: value.catalogItemId, ...line }),
      editing ? t.itemUpdated : t.itemAdded,
      () => this.closeItemDialog(),
    );
  }

  protected removeItem(section: SectionDetailDto, item: ItemDto): void {
    this.removing.set({ section, item });
  }

  /** FR-4.10. Offered on lines written by hand, because a Catalog line is in the Catalog already. */
  protected saveToCatalog(item: ItemDto): void {
    this.write(this.api.saveItemAsCatalogItem(item.id), this.t().angebotDetail.savedToCatalog);
  }

  // ---- Removal -----------------------------------------------------------------------------------

  /** Says what goes and what it is worth, because nothing brings it back. */
  protected removalText(): string {
    const removal = this.removing();
    if (!removal) {
      return '';
    }

    const { section, item } = removal;
    const t = this.t().angebotDetail;
    return item
      ? this.i18n.format(t.removeItemBody, item.description, this.money(item.lineTotal))
      : this.i18n.format(t.removeSectionBody, section.title, section.items.length, this.money(section.subtotal));
  }

  protected confirmRemoval(): void {
    const removal = this.removing();
    if (!removal) {
      return;
    }

    const { id, version } = this.angebot();
    const t = this.t().angebotDetail;
    this.write(
      removal.item
        ? this.api.removeItem(id, version, removal.item.id)
        : this.api.removeSection(id, version, removal.section.id),
      removal.item ? t.itemRemoved : t.sectionRemoved,
      () => this.removing.set(null),
    );
  }

  // ---- Helpers -----------------------------------------------------------------------------------

  protected vatPercent(rate: VatRateDto): number {
    return VAT_PERCENT[rate];
  }

  protected invalid(control: keyof typeof this.itemForm.controls): boolean {
    const { touched, invalid } = this.itemForm.controls[control];
    return touched && invalid;
  }

  /** Counted from 1, as the server does. By id, because the document may have been read again since. */
  private positionOf(section: SectionDetailDto): number {
    return this.angebot().sections.findIndex((candidate) => candidate.id === section.id) + 1;
  }

  private lockCatalogFields(locked: boolean): void {
    const { description, specification, unitCode } = this.itemForm.controls;
    for (const control of [description, specification, unitCode]) {
      if (locked) {
        control.disable();
      } else {
        control.enable();
      }
    }
  }

  private money(value: number): string {
    return formatCurrency(value, this.locale(), '€', 'EUR', '1.2-2');
  }

  private write(request: Observable<unknown>, success: string, close?: () => void): void {
    this.actions.run(request, {
      success,
      close,
      reload: () => this.changed.emit(),
      conflict: this.t().angebotDetail.conflictReloaded,
    });
  }
}

/** The server trims before it checks, so a field holding only spaces is an empty one. */
function notBlank(control: { value: string }): { required: true } | null {
  return control.value.trim() ? null : { required: true };
}

function isStandardUnit(unit: string): boolean {
  return (STANDARD_UNITS as readonly string[]).includes(unit);
}
