import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';

import { BackupStatusDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Notifier } from '../../shared/ui/notifier';
import { WorkspaceChrome } from '../workspaces/workspace-chrome';

type LoadState = 'loading' | 'error' | 'ready';

/**
 * `/sicherung` — the Admin's "Jetzt sichern" button and the list of the newest backups. Admin only.
 *
 * **No confirmation, on purpose.** A backup only ever adds a file; nothing in the data changes, so
 * there is nothing a mistaken click could break. The button is disabled while one runs, and the
 * server refuses a second one anyway.
 *
 * An old backup is said to be old here and in the Cockpit, and a new one that SQL Server cannot read
 * back is said to be unusable (D136): a backup nobody checked is a hope, not a backup.
 *
 * Backups made by the weekly script land in the same folder with the same names, so this list
 * shows those too — "Letzte Sicherung" is the truth, whichever way it was made.
 */
@Component({
  selector: 'app-backup-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, WorkspaceChrome],
  template: `
    <app-workspace-chrome
      [title]="t().backup.title"
      [subtitle]="t().backup.subtitle"
      [headlineLabel]="t().backup.last"
      [headlineValue]="lastLabel()"
      [state]="chromeState()"
      [errorMessage]="loadError()"
      [paged]="false"
      [emptyTitle]="emptyTitle()"
      [emptyBody]="t().backup.hint"
      (reload)="load()"
    >
      @if (status()?.configured) {
        <button
          chromeActions
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="running()"
          (click)="backUpNow()"
        >
          {{ running() ? t().backup.running : t().backup.backUpNow }}
        </button>
      }

      @if (status()?.isOverdue) {
        <p class="rt-notice" role="status">{{ t().backup.overdue }}</p>
      }
      @if (status()?.verified === false) {
        <p class="rt-notice rt-notice--danger" role="alert">{{ t().backup.notVerified }}</p>
      }

      <div class="rt-table-wrap">
        <table class="rt-table rt-table--cards">
          <thead>
            <tr>
              <th>{{ t().backup.columns.file }}</th>
              <th class="rt-numeric">{{ t().backup.columns.created }}</th>
              <th class="rt-numeric">{{ t().backup.columns.size }}</th>
            </tr>
          </thead>
          <tbody>
            @for (entry of status()?.recent ?? []; track entry.fileName) {
              <tr>
                <td>{{ entry.fileName }}</td>
                <td class="rt-numeric rt-when" [attr.data-label]="t().backup.columns.created">{{ entry.createdAt | date: t().formats.dateTime : undefined : locale() }}</td>
                <td class="rt-numeric" [attr.data-label]="t().backup.columns.size">{{ megabytes(entry.sizeBytes) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <p class="rt-caption hint">{{ t().backup.hint }}</p>
    </app-workspace-chrome>
  `,
  styles: `
    .rt-notice {
      margin-bottom: var(--rt-space-4);
    }
    .hint {
      margin-top: var(--rt-space-3);
    }
  `,
})
export class BackupPage {
  private readonly api = inject(RenoTrackApi);
  private readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);
  private readonly errors = inject(ErrorMessages);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly state = signal<LoadState>('loading');
  protected readonly status = signal<BackupStatusDto | null>(null);
  protected readonly running = signal(false);
  protected readonly loadError = signal('');

  protected readonly chromeState = computed(() => {
    const state = this.state();
    if (state !== 'ready') {
      return state;
    }
    return this.status()?.recent.length ? ('ready' as const) : ('empty' as const);
  });

  /** With no backup folder there is no button, and the empty state says why. */
  protected readonly emptyTitle = computed(() =>
    this.status()?.configured ? this.t().backup.never : this.t().backup.notConfigured,
  );

  protected readonly lastLabel = computed(() => {
    const last = this.status()?.recent[0];
    if (!last) {
      return this.t().backup.never;
    }
    const format = new Intl.DateTimeFormat(this.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    return format.format(new Date(last.createdAt));
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.api.backupStatus().subscribe({
      next: (status) => {
        this.status.set(status);
        this.state.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.state.set('error');
      },
    });
  }

  protected backUpNow(): void {
    if (this.running()) {
      return;
    }
    this.running.set(true);
    this.api.backUpNow().subscribe({
      next: (status) => {
        this.status.set(status);
        this.running.set(false);
        if (status.verified !== false) {
          this.notifier.success(this.t().backup.done);
        }
      },
      error: (error: unknown) => {
        this.running.set(false);
        this.notifier.error(this.errors.for(error));
        this.load();
      },
    });
  }

  protected megabytes(bytes: number): string {
    return `${new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 1 }).format(bytes / 1_048_576)} MB`;
  }
}
