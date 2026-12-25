import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import { RenoTrackApi } from '../../core/api/renotrack-api';
import {
  INVOICE_STATUSES,
  InvoiceListItemDto,
  InvoiceStatusDto,
  PagedResult,
  ReceivablesSummaryDto,
} from '../../core/api/contracts';
import { isoDate } from '../../core/format/calendar';
import { Dialog } from '../../shared/ui/dialog';
import { DocumentDownload, fileNameFromContentDisposition } from '../../shared/ui/document-download';
import { Notifier } from '../../shared/ui/notifier';
import { ReceivablesPanel } from '../../shared/ui/receivables-panel';
import { StatusChip } from '../../shared/ui/status-chip';
import { FilterOption, WorkspaceChrome } from './workspace-chrome';
import { ListQuery, WorkspacePage } from './workspace-page';

/**
 * The Rechnungen workspace — receivables, not a CRUD table.
 *
 * **Admin only.** `PermissionMatrix.md` §5 makes every Invoice action Admin-`F`, so the route is
 * role-guarded and the navigation link is omitted for Bauleitung. The endpoint refuses them
 * regardless — the guard is a courtesy (CLAUDE.md §23).
 *
 * The receivables above the table are the point: a list says which invoices exist, the split says what
 * they mean. Which invoice is overdue is the server's answer.
 */
@Component({
  selector: 'app-invoices-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CurrencyPipe,
    DatePipe,
    ReactiveFormsModule,
    RouterLink,
    Dialog,
    ReceivablesPanel,
    StatusChip,
    WorkspaceChrome,
  ],
  templateUrl: './invoices-page.html',
  styles: `
    :host {
      display: block;
      max-width: var(--rt-content-max);
      margin: 0 auto;
    }
    .money {
      margin-bottom: var(--rt-space-5);
    }
    .strong {
      font-weight: 650;
    }
    .range {
      display: grid;
      gap: var(--rt-space-4);
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    }
    .row-link {
      color: var(--rt-brand);
      font-weight: 600;
      text-decoration: none;
    }
    .row-link:hover {
      text-decoration: underline;
    }
  `,
})
export class InvoicesPage extends WorkspacePage<InvoiceListItemDto> {
  private readonly api = inject(RenoTrackApi);
  private readonly notifier = inject(Notifier);
  private readonly download = inject(DocumentDownload);

  protected override readonly flags = ['overdue'];

  protected readonly receivables = signal<ReceivablesSummaryDto | null>(null);
  protected readonly receivablesFailed = signal(false);

  protected readonly filters = computed<readonly FilterOption[]>(() => [
    { value: null, label: this.t().filters.allStatuses },
    { value: 'overdue', label: this.t().receivables.overdue },
    ...INVOICE_STATUSES.map((status) => ({
      value: status,
      label: this.t().invoices.status[status],
    })),
  ]);

  protected readonly exportOpen = signal(false);
  protected readonly exporting = signal(false);

  /** The current quarter so far: what a bookkeeper usually asks for. */
  protected readonly exportRange = new FormGroup({
    from: new FormControl(isoDate(startOfQuarter(new Date())), { nonNullable: true }),
    to: new FormControl(isoDate(new Date()), { nonNullable: true }),
  });

  constructor() {
    super();
    this.initialise();

    this.api.receivables().subscribe({
      next: (summary) => this.receivables.set(summary),
      // The list is useful without the figures, so the page stays; but it says that they are missing.
      error: () => this.receivablesFailed.set(true),
    });
  }

  protected fetch({ status, flag, searchTerm, page }: ListQuery): Observable<PagedResult<InvoiceListItemDto>> {
    return this.api.invoices({
      status: (status as InvoiceStatusDto | null) ?? undefined,
      overdue: flag === 'overdue' || undefined,
      searchTerm,
      page,
      pageSize: this.pageSize,
    });
  }

  protected exportRangeValid(): boolean {
    const { from, to } = this.exportRange.getRawValue();
    return from !== '' && to !== '' && from <= to;
  }

  protected export(): void {
    this.exportRange.markAllAsTouched();
    if (!this.exportRangeValid()) {
      return;
    }

    const { from, to } = this.exportRange.getRawValue();
    this.exporting.set(true);
    this.api.invoiceExport(from, to).subscribe({
      next: (response) => {
        this.exporting.set(false);
        this.exportOpen.set(false);
        this.download.save(
          response.body!,
          fileNameFromContentDisposition(response.headers.get('Content-Disposition'), `Rechnungen_${from}_${to}.csv`),
        );
      },
      error: (error: unknown) => {
        this.exporting.set(false);
        this.notifier.error(this.errors.for(error));
      },
    });
  }
}

function startOfQuarter(date: Date): Date {
  return new Date(date.getFullYear(), Math.floor(date.getMonth() / 3) * 3, 1);
}
