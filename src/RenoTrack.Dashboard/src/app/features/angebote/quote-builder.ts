import { formatCurrency } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, of, switchMap } from 'rxjs';

import {
  AngebotDetailDto,
  CatalogItemDto,
  ItemDto,
  SECTION_TITLE_MAX,
  SectionDetailDto,
  VAT_PERCENT,
} from '../../core/api/contracts';
import { ApiError } from '../../core/api/api-error';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { notBlank } from '../../core/forms/not-blank';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { Icon } from '../../shared/ui/icons';
import { MoreMenu } from '../../shared/ui/more-menu';
import { AngebotActions, LeadContact } from './angebot-actions';
import { capabilitiesFor } from './angebot-capabilities';
import { CatalogTiles } from './catalog-tiles';
import { LineDialog, LineValue } from './line-dialog';
import { LineChange, QuoteLine } from './quote-line';

/** What waits to be saved, in the order it was done. */
type Job =
  | { readonly kind: 'line'; readonly itemId: number; readonly change: LineChange }
  | { readonly kind: 'tile'; readonly sectionId: number; readonly tile: CatalogItemDto };

/** What a confirmation is about to delete: a whole section, or one line. */
interface Removal {
  readonly section: SectionDetailDto;
  readonly item: ItemDto | null;
}

/**
 * Writes a quote as the one page it is (Wireframe D1, D164): every section with its lines, the totals at
 * the foot. The Catalog opens inside the section that is being written.
 *
 * ## It saves itself, one write after the other
 *
 * Every write carries the version of the document as last read (D115), so two at once would refuse each
 * other. What is done while one is under way waits in a queue, and after each write the document is read
 * again. No total is computed here: the server's stays on screen, faded, until the new one arrives (D81).
 *
 * A write that did not get through keeps what was typed and can be repeated. One that was refused
 * because the document had moved on throws the queue away and shows the current document.
 *
 * The {@link ActionRunner} is the page's own, so that one action at a time holds for the whole quote.
 */
@Component({
  selector: 'app-quote-builder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, AngebotActions, CatalogTiles, Dialog, Icon, LineDialog, MoreMenu, QuoteLine],
  templateUrl: './quote-builder.html',
  styleUrl: './quote-builder.scss',
})
export class QuoteBuilder {
  readonly angebot = input.required<AngebotDetailDto>();
  readonly leadContact = input<LeadContact | null>(null);
  readonly authorName = input<string | null>(null);

  /** The document as it is after a write. */
  readonly updated = output<AngebotDetailDto>();
  /** It moved on, or could not be read back: the page has to read it. */
  readonly changed = output<void>();

  private readonly actions = inject(ActionRunner);
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly percent = VAT_PERCENT;
  protected readonly titleMax = SECTION_TITLE_MAX;
  protected readonly capabilities = computed(() => capabilitiesFor(this.auth.role(), this.angebot().status));

  // ---- Sections ----------------------------------------------------------------------------------

  /**
   * The section whose Catalog is open. It stays open while the document is read again, and opens by
   * itself where the next thing can only be a service: in a new section, and in a quote with one empty one.
   */
  protected readonly pickingId = linkedSignal<readonly SectionDetailDto[], number | null>({
    source: () => this.angebot().sections,
    computation: (sections, before) => {
      const added = before && sections.length > before.source.length
        ? sections.find(({ id }) => !before.source.some((known) => known.id === id))
        : undefined;
      const kept = sections.find(({ id }) => id === before?.value);
      const only = !before && sections.length === 1 && !sections[0].items.length ? sections[0] : undefined;
      return (added ?? kept ?? only)?.id ?? null;
    },
  });

  protected readonly sectionDialogOpen = signal(false);
  /** The section being renamed, or null while adding one. */
  protected readonly renaming = signal<SectionDetailDto | null>(null);
  protected readonly sectionForm = new FormGroup({
    title: new FormControl('', { nonNullable: true, validators: [Validators.required, notBlank] }),
  });

  // ---- Saving ------------------------------------------------------------------------------------

  private readonly jobs = signal<readonly Job[]>([]);
  protected readonly failed = signal(false);
  private readonly savedOnce = signal(false);
  /** Raised to throw away everything typed, after a refusal. */
  protected readonly generation = signal(0);
  protected readonly focusItem = signal<number | null>(null);
  private readonly lines = viewChildren(QuoteLine);
  private readonly picker = viewChild(CatalogTiles, { read: ElementRef<HTMLElement> });

  protected readonly saving = computed(() => this.jobs().length > 0 && !this.failed());
  protected readonly state = computed(() => {
    const t = this.t().builder;
    return this.failed() ? t.notSaved : this.saving() ? t.saving : this.savedOnce() ? t.saved : '';
  });
  /** Why the quote cannot be handed over yet; the button says it. */
  protected readonly blocked = computed(() => {
    const t = this.t().builder;
    if (this.lines().some((line) => line.invalid())) return t.incomplete;
    if (this.failed()) return t.notSaved;
    return this.saving() || this.lines().some((line) => line.dirty()) ? t.saving : null;
  });

  // ---- Dialogs -----------------------------------------------------------------------------------

  protected readonly lineDialogOpen = signal(false);
  protected readonly editing = signal<ItemDto | null>(null);
  /** Where a new line goes. */
  private readonly lineSectionId = signal<number | null>(null);
  protected readonly removing = signal<Removal | null>(null);

  constructor() {
    guardUnsavedChanges(() => this.jobs().length > 0);

    // The next one goes as soon as nothing else runs, whatever that was.
    effect(() => {
      const [job] = this.jobs();
      if (job && !this.failed() && !this.busy()) {
        untracked(() => this.save(job));
      }
    });
  }

  // ---- Catalog -----------------------------------------------------------------------------------

  protected togglePicker({ id }: SectionDetailDto): void {
    const opening = this.pickingId() !== id;
    this.pickingId.set(opening ? id : null);
    if (opening) {
      // It opens below the lines, where the bar at the foot would hide it.
      setTimeout(() => this.picker()?.nativeElement.scrollIntoView({ block: 'center' }));
    }
  }

  /** Which services of the Catalog a section holds already. */
  protected usedIn({ items }: SectionDetailDto): ReadonlySet<number> {
    return new Set(items.flatMap(({ catalogItemId }) => (catalogItemId === null ? [] : [catalogItemId])));
  }

  /** Adds the service once. Pressed again it leads to its line, and it never takes anything away. */
  protected press(section: SectionDetailDto, tile: CatalogItemDto): void {
    const line = section.items.find(({ catalogItemId }) => catalogItemId === tile.id);
    if (line) {
      // Through null, so that pressing the same tile twice focuses twice.
      this.focusItem.set(null);
      setTimeout(() => this.focusItem.set(line.id));
    } else if (!this.jobs().some((job) => job.kind === 'tile' && job.tile.id === tile.id && job.sectionId === section.id)) {
      this.queue({ kind: 'tile', sectionId: section.id, tile });
    }
  }

  // ---- Lines -------------------------------------------------------------------------------------

  protected changeLine({ id: itemId }: ItemDto, change: LineChange): void {
    // Only the last word on a line counts; one that is already on its way is followed by a new one.
    this.jobs.update((jobs) =>
      jobs.filter((job, index) => (index === 0 && this.busy()) || job.kind !== 'line' || job.itemId !== itemId),
    );
    this.queue({ kind: 'line', itemId, change });
  }

  protected openLineDialog(section: SectionDetailDto, item: ItemDto | null): void {
    this.lineSectionId.set(section.id);
    this.editing.set(item);
    this.lineDialogOpen.set(true);
  }

  protected saveLine(line: LineValue): void {
    const { id, version } = this.angebot();
    const item = this.editing();
    const t = this.t().angebotDetail;

    this.write(
      item
        ? this.api.updateItem(id, version, item.id, line)
        : this.api.addItem(id, version, { sectionId: this.lineSectionId()!, catalogItemId: null, ...line }),
      item ? t.itemUpdated : t.itemAdded,
      () => this.lineDialogOpen.set(false),
    );
  }

  /** FR-4.10. Offered on lines written by hand, because a Catalog line is in the Catalog already. */
  protected saveToCatalog(item: ItemDto): void {
    this.write(this.api.saveItemAsCatalogItem(item.id), this.t().angebotDetail.savedToCatalog);
  }

  protected retry(): void {
    this.failed.set(false);
  }

  // ---- Writing sections --------------------------------------------------------------------------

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
    const position = this.positionOf(section) + by;
    this.write(
      this.api.updateSection(id, version, section.id, { title: section.title, position }),
      this.t().angebotDetail.sectionMoved,
    );
  }

  // ---- Removal -----------------------------------------------------------------------------------

  /** Asks first when there is work to lose. An empty section is removed at once. */
  protected remove(section: SectionDetailDto, item: ItemDto | null): void {
    this.removing.set({ section, item });
    if (!item && section.items.length === 0) {
      this.confirmRemoval();
    }
  }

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

  protected money(value: number): string {
    return formatCurrency(value, this.i18n.locale(), '€', 'EUR', '1.2-2');
  }

  /** Counted from 1, as the server does. By id, because the document may have been read again since. */
  private positionOf(section: SectionDetailDto): number {
    return this.angebot().sections.findIndex(({ id }) => id === section.id) + 1;
  }

  private queue(job: Job): void {
    this.jobs.update((jobs) => [...jobs, job]);
    // A new attempt includes what did not get through before.
    this.failed.set(false);
  }

  private save(job: Job): void {
    const known = new Set(this.angebot().sections.flatMap(({ items }) => items.map(({ id }) => id)));

    const request = this.requestFor(job);
    if (!request) {
      this.jobs.update((jobs) => jobs.filter((waiting) => waiting !== job));
      return;
    }

    this.actions.run(
      request.pipe(switchMap(() => this.api.angebot(this.angebot().id).pipe(catchError(() => of(null))))),
      {
        done: (angebot) => {
          this.savedOnce.set(true);
          if (angebot) {
            this.updated.emit(angebot);
          } else {
            this.changed.emit();
          }
          if (job.kind === 'tile' && angebot) {
            const added = angebot.sections.flatMap(({ items }) => items).find(({ id }) => !known.has(id));
            this.focusItem.set(added?.id ?? null);
          }
          this.jobs.update((jobs) => jobs.filter((waiting) => waiting !== job));
        },
        refused: (error: ApiError) => {
          if (['conflict', 'notFound', 'forbidden', 'gone'].includes(error.kind)) {
            this.startOver();
          } else {
            this.failed.set(true);
          }
          return false;
        },
        conflict: this.t().angebotDetail.conflictReloaded,
      },
    );
  }

  /** Null when the line is gone in the meantime: then there is nothing left to save. */
  private requestFor(job: Job): Observable<unknown> | null {
    const { id, version, sections } = this.angebot();

    if (job.kind === 'tile') {
      return this.api.addItem(id, version, {
        sectionId: job.sectionId,
        catalogItemId: job.tile.id,
        description: job.tile.title,
        specification: job.tile.defaultSpecification,
        unitCode: job.tile.defaultUnit,
        quantity: 1,
        unitPrice: job.tile.suggestedUnitPrice,
        vatRate: 'Standard',
      });
    }
    const item = sections.flatMap(({ items }) => items).find((line) => line.id === job.itemId);
    return item
      ? this.api.updateItem(id, version, item.id, {
          description: item.description,
          specification: item.specification,
          unitCode: item.unit,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          vatRate: item.vatRate,
          ...job.change,
        })
      : null;
  }

  /** What was typed was typed against a document that no longer exists. */
  private startOver(): void {
    this.jobs.set([]);
    this.failed.set(false);
    this.generation.update((generation) => generation + 1);
    this.changed.emit();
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
