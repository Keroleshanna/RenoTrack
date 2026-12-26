import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { BOARD_STATIONS, BoardItemDto, ProjectInvoiceDto } from '../../../core/api/contracts';
import { ErrorMessages } from '../../../core/api/error-messages';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { Auth } from '../../../core/auth/auth';
import { I18n } from '../../../core/i18n/i18n';
import { PhotoGallery } from '../../../shared/photos/photo-gallery';
import { inspectionPhotos } from '../../../shared/photos/photo-source';
import { ContactActions } from '../../../shared/ui/contact-actions';
import { Dialog } from '../../../shared/ui/dialog';
import { Icon } from '../../../shared/ui/icons';
import { ErrorState, Skeleton } from '../../../shared/ui/state-panels';
import { BoardText, STATION_ICONS } from '../board-text';
import { InvoiceStep } from './invoice-step';
import { OnSiteStep } from './on-site-step';
import { ProjectStep } from './project-step';
import { QuoteStep } from './quote-step';
import { SheetData, SheetLoader, stationOf } from './sheet-data';
import { VisitStep } from './visit-step';

/** Statuses a visit can still be worked on in. */
const BEFORE_QUOTE = ['New', 'InspectionScheduled'];

/**
 * One customer and their next step, over the board (D162).
 *
 * It holds what this step needs and nothing else. Everything rarer is one link away, on the record's own
 * page, so no function of the Dashboard is lost behind it.
 */
@Component({
  selector: 'app-customer-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ContactActions,
    Dialog,
    ErrorState,
    Icon,
    InvoiceStep,
    OnSiteStep,
    PhotoGallery,
    ProjectStep,
    QuoteStep,
    Skeleton,
    VisitStep,
  ],
  templateUrl: './customer-sheet.html',
  styleUrl: './customer-sheet.scss',
})
export class CustomerSheet {
  /** Whose sheet it is, as in the address; null keeps it closed. */
  readonly key = input.required<string | null>();
  /** The mark that was pressed, for the reason the server gave. Absent when the address was opened. */
  readonly item = input<BoardItemDto | null>(null);

  readonly closed = output<void>();
  /** Something was written, or had moved on: the sheet is over and the board is out of date. */
  readonly finished = output<void>();
  readonly opened = output<string>();

  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);
  protected readonly text = inject(BoardText);
  protected readonly t = this.i18n.t;

  protected readonly data = signal<SheetData | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly photosOpen = signal(false);

  private readonly requests = new Subject<string>();
  protected readonly isAdmin = computed(() => this.auth.role() === 'admin');

  protected readonly name = computed(
    () => this.data()?.project?.customerName ?? this.data()?.lead.name ?? this.item()?.customerName ?? this.t().states.loading,
  );
  protected readonly station = computed(() => {
    const data = this.data();
    return data ? stationOf(data) : (this.item()?.station ?? null);
  });
  protected readonly turn = computed(() => this.item()?.turn ?? 'Team');
  protected readonly icon = computed(() => {
    const item = this.item();
    const station = this.station();
    return item ? this.text.icon(item) : station ? STATION_ICONS[station] : 'customer';
  });

  protected readonly reason = computed(() => {
    const item = this.item();
    if (item) {
      return this.text.reason(item);
    }
    const data = this.data();
    if (!data) return '';
    if (data.invoice) return this.t().invoices.status[data.invoice.status];
    if (data.project) return this.t().projects.status[data.project.status];
    return data.angebot ? this.t().angebote.status[data.angebot.status] : this.t().leadStatus[data.lead.status];
  });

  protected readonly steps = computed(() => {
    const now = BOARD_STATIONS.indexOf(this.station() ?? 'New');
    // The office's money is no step of the Bauleitung's (PermissionMatrix.md §5).
    return BOARD_STATIONS.slice(0, this.isAdmin() ? 6 : 5).map((name, index) => ({
      name,
      icon: STATION_ICONS[name],
      state: index < now ? 'done' : index === now ? 'now' : 'later',
    }));
  });

  /** The record's own page, with everything that does not fit here. */
  protected readonly details = computed(() => {
    const data = this.data();
    if (!data) return null;
    if (data.project) return ['/projekte', data.project.id];
    if (data.angebot) return ['/angebote', data.angebot.id];
    return !this.isAdmin() && data.visit ? ['/besichtigungen', data.visit.id] : ['/leads', data.lead.id];
  });

  /** Which part of the work is shown. */
  protected readonly part = computed(() => {
    const data = this.data();
    if (!data) return null;
    if (data.invoice) return 'invoice';
    if (data.project || (data.angebot?.status === 'CustomerApproved' && this.isAdmin())) return 'project';
    if (data.angebot) return 'quote';
    if (data.lead.status === 'InspectionDone') return this.isAdmin() ? null : 'onSite';
    if (!BEFORE_QUOTE.includes(data.lead.status)) return null;
    if (this.isAdmin()) return 'visit';
    return data.visit && !data.visit.completedAt ? 'onSite' : null;
  });

  /** The on-site step has the note and the photos itself, as something to work on. */
  protected readonly note = computed(() => {
    const visit = this.data()?.visit;
    return visit && (visit.completedAt || this.isAdmin()) && (visit.notes || visit.photoCount) ? visit : null;
  });
  protected readonly photos = computed(() => {
    const visit = this.note();
    return visit?.photoCount ? inspectionPhotos(this.api, visit.id) : null;
  });

  constructor() {
    const loader = inject(SheetLoader);

    this.requests
      .pipe(
        switchMap((key) =>
          loader.load(key).pipe(
            map((data) => ({ data, error: null })),
            catchError((error: unknown) => of({ data: null, error: this.errors.for(error) })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ data, error }) => {
        if (this.key()) {
          this.data.set(data);
          this.error.set(error);
        }
      });

    effect(() => {
      const key = this.key();
      untracked(() => {
        this.data.set(null);
        this.photosOpen.set(false);
        this.load(key);
      });
    });
  }

  protected load(key = this.key()): void {
    this.error.set(null);
    if (key) {
      this.requests.next(key);
    }
  }

  protected openInvoice(invoice: ProjectInvoiceDto): void {
    this.opened.emit(`rechnung-${this.data()!.project!.id}-${invoice.id}`);
  }
}
