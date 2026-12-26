import {
  ChangeDetectionStrategy,
  Component,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Observable } from 'rxjs';

import { StaffAccountDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { WorkspaceChrome } from '../workspaces/workspace-chrome';
import { CreateInspectorDialog } from './create-inspector-dialog';
import { OpenWork, OpenWorkState } from './open-work';
import { ResetPasswordDialog } from './reset-password-dialog';
import { staffAccountErrorKey } from './staff-passwords';
import {
  StaffAccountCapabilities,
  canManageStaffAccounts,
  staffAccountCapabilitiesFor,
} from './user-capabilities';

type LoadState = 'loading' | 'error' | 'ready';

/**
 * `/benutzer` — Admin management of Inspector accounts (`PermissionMatrix.md` §8, D117).
 *
 * **Inspectors only.** Admin accounts are listed so the office sees who holds access, but carry no
 * controls: they are provisioned and reset only through the console tool. Which buttons a row shows
 * comes from `user-capabilities.ts`, which mirrors the server's refusal table exactly.
 *
 * **Every write re-reads the list** (D81) — success and refusal alike. A 409 or 404 means the account
 * moved on since it was read (someone else deactivated it, reset it, or it no longer exists), and the
 * honest response is to show what is true now.
 *
 * **Temporary passwords are generated, shown once, and forgotten.** The Admin must pass the password
 * on, so it is visible in the dialog — and only there. It is cleared from the form when the dialog
 * closes, never logged, and never part of an error message.
 *
 * **Deactivation is confirmed with the Inspector's open work** (D83): what they still have assigned
 * stays assigned, and the Admin should decide knowing that. The counts are read on demand rather
 * than with the list, so the list stays one request.
 */
@Component({
  selector: 'app-users-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CreateInspectorDialog, DatePipe, Dialog, OpenWork, ResetPasswordDialog, WorkspaceChrome],
  template: `
    <app-workspace-chrome
      [title]="t().users.title"
      [subtitle]="t().users.subtitle"
      [headlineLabel]="t().users.count"
      [headlineValue]="accounts().length.toString()"
      [state]="chromeState()"
      [errorMessage]="loadError()"
      [paged]="false"
      (reload)="load()"
    >
      @if (canManage()) {
        <button
          chromeActions
          type="button"
          class="rt-button rt-button--primary"
          (click)="createDialog.open()"
        >
          {{ t().users.newInspector }}
        </button>
      }

      <div class="rt-table-wrap">
        <table class="rt-table rt-table--cards">
          <thead>
            <tr>
              <th>{{ t().users.columns.name }}</th>
              <th>{{ t().users.columns.role }}</th>
              <th>{{ t().users.columns.status }}</th>
              <th class="rt-numeric">{{ t().users.columns.created }}</th>
              <th><span class="rt-visually-hidden">{{ t().actions.actionsColumn }}</span></th>
            </tr>
          </thead>
          <tbody>
            @for (row of rows(); track row.account.id) {
              <tr>
                <td>
                  <span class="rt-table__primary">{{ row.account.name }}</span>
                  <span class="rt-table__secondary">{{ row.account.email }}</span>
                </td>
                <td [attr.data-label]="t().users.columns.role">{{ t().users.role[row.account.role] }}</td>
                <td [attr.data-label]="t().users.columns.status">
                  <span class="rt-table__primary">
                    {{ row.account.isActive ? t().users.active : t().users.inactive }}
                  </span>
                  @if (row.account.mustChangePassword) {
                    <span class="rt-table__secondary">{{ t().users.mustChange }}</span>
                  }
                </td>
                <td class="rt-numeric rt-when" [attr.data-label]="t().users.columns.created">
                  {{ row.account.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
                <td>
                  <div class="actions">
                    @if (row.caps.canResetPassword) {
                      <button type="button" class="rt-button rt-button--small" (click)="resetDialog.open(row.account)">
                        {{ t().users.resetPassword }}
                      </button>
                    }
                    @if (row.caps.canDeactivate) {
                      <button type="button" class="rt-button rt-button--small" (click)="openDeactivate(row.account)">
                        {{ t().users.deactivate }}
                      </button>
                    }
                    @if (row.caps.canReactivate) {
                      <button type="button" class="rt-button rt-button--small" (click)="openReactivate(row.account)">
                        {{ t().users.reactivate }}
                      </button>
                    }
                    @if (row.caps.canRemove) {
                      <button type="button" class="rt-button rt-button--small rt-button--danger" (click)="openRemove(row.account)">
                        {{ t().users.remove }}
                      </button>
                    }
                    @if (row.account.role === 'Admin') {
                      <span class="rt-caption">{{ t().users.toolManaged }}</span>
                    }
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </app-workspace-chrome>

    <app-create-inspector-dialog #createDialog (changed)="load()" />

    <!-- Deactivate: confirmed with the open work, because assigned work stays assigned (D83). -->
    <app-dialog
      [open]="deactivateOpen()"
      [heading]="t().users.deactivateTitle"
      [description]="t().users.deactivateBody"
      (closed)="deactivateOpen.set(false)"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>
      <app-open-work [work]="openWork()" [withAngebote]="true" />

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="deactivateOpen.set(false)">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--danger" [disabled]="busy()" (click)="deactivate()">
          {{ t().users.deactivate }}
        </button>
      </ng-container>
    </app-dialog>

    <!-- Remove: refused while open Leads or site visits would be left with an owner nobody sees. -->
    <app-dialog
      [open]="removeOpen()"
      [heading]="t().users.removeTitle"
      [description]="t().users.removeBody"
      (closed)="removeOpen.set(false)"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>
      <app-open-work [work]="openWork()" />
      @if (removeBlocked()) {
        <p class="dialog-error" role="alert">{{ t().users.removeBlocked }}</p>
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="removeOpen.set(false)">{{ t().actions.cancel }}</button>
        <button
          type="button"
          class="rt-button rt-button--danger"
          [disabled]="busy() || removeBlocked()"
          (click)="remove()"
        >
          {{ t().users.remove }}
        </button>
      </ng-container>
    </app-dialog>

    <app-dialog
      [open]="reactivateOpen()"
      [heading]="t().users.reactivateTitle"
      [description]="t().users.reactivateBody"
      (closed)="reactivateOpen.set(false)"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="reactivateOpen.set(false)">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--primary" [disabled]="busy()" (click)="reactivate()">
          {{ t().users.reactivate }}
        </button>
      </ng-container>
    </app-dialog>

    <app-reset-password-dialog #resetDialog (changed)="load()" />
  `,
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-2);
      justify-content: flex-end;
      align-items: center;
    }
    .dialog-error {
      margin: 0;
      padding: var(--rt-space-3);
      background: var(--rt-overdue-soft);
      border: 1px solid var(--rt-overdue-soft);
      border-radius: var(--rt-radius-md);
      color: var(--rt-error);
      font-size: 15px;
    }
  `,
})
export class UsersPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly notifier = inject(Notifier);
  private readonly i18n = inject(I18n);
  private readonly errors = inject(ErrorMessages);

  protected readonly loadError = signal('');

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly state = signal<LoadState>('loading');
  protected readonly accounts = signal<readonly StaffAccountDto[]>([]);

  protected readonly busy = signal(false);

  protected readonly deactivateOpen = signal(false);
  protected readonly reactivateOpen = signal(false);
  protected readonly removeOpen = signal(false);

  protected readonly target = signal<StaffAccountDto | null>(null);
  protected readonly openWork = signal<OpenWorkState>(null);

  /** Open Leads or site visits must be handed over first; the server refuses the same (409). */
  protected readonly removeBlocked = computed(() => {
    const work = this.openWork();
    return !!work && work !== 'unavailable' && (work.openLeads > 0 || work.openInspections > 0);
  });

  protected readonly canManage = computed(() => canManageStaffAccounts(this.auth.role()));

  protected readonly rows = computed<
    readonly { account: StaffAccountDto; caps: StaffAccountCapabilities }[]
  >(() =>
    this.accounts().map((account) => ({
      account,
      caps: staffAccountCapabilitiesFor(this.auth.role(), account),
    })),
  );

  protected readonly chromeState = computed(() => {
    const state = this.state();
    if (state !== 'ready') {
      return state;
    }
    return this.accounts().length ? ('ready' as const) : ('empty' as const);
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.state.set('loading');
    this.api.staffAccounts().subscribe({
      next: (accounts) => {
        this.accounts.set(accounts);
        this.state.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.state.set('error');
      },
    });
  }

  // ---- Deactivate / reactivate ----------------------------------------------------------------

  protected openDeactivate(account: StaffAccountDto): void {
    this.deactivateOpen.set(true);
    this.readOpenWork(account);
  }

  protected deactivate(): void {
    const account = this.target();
    if (account) {
      this.run(this.deactivateOpen, this.api.deactivateStaffAccount(account.id), () => this.t().users.deactivated);
    }
  }

  protected openRemove(account: StaffAccountDto): void {
    this.removeOpen.set(true);
    this.readOpenWork(account);
  }

  protected remove(): void {
    const account = this.target();
    if (account && !this.removeBlocked()) {
      this.run(this.removeOpen, this.api.removeStaffAccount(account.id), ({ deleted }) =>
        deleted ? this.t().users.removedDeleted : this.t().users.removedHidden,
      );
    }
  }

  protected openReactivate(account: StaffAccountDto): void {
    this.target.set(account);
    this.reactivateOpen.set(true);
  }

  protected reactivate(): void {
    const account = this.target();
    if (account) {
      this.run(this.reactivateOpen, this.api.reactivateStaffAccount(account.id), () => this.t().users.reactivated);
    }
  }

  // ---- Shared ---------------------------------------------------------------------------------

  /** Failing to read it is no reason to refuse the action: the counts inform, and the server decides. */
  private readOpenWork(account: StaffAccountDto): void {
    this.target.set(account);
    this.openWork.set(null);
    this.api.inspectorOpenWork(account.id).subscribe({
      next: (work) => this.openWork.set(work),
      error: () => this.openWork.set('unavailable'),
    });
  }

  /**
   * One confirmed action. The dialog closes and the list is read again either way: after a refusal the
   * account has moved on since the list was read.
   */
  private run<T>(open: WritableSignal<boolean>, action: Observable<T>, done: (result: T) => string): void {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    const close = (): void => {
      this.busy.set(false);
      open.set(false);
      this.load();
    };
    action.subscribe({
      next: (result) => {
        close();
        this.notifier.success(done(result));
      },
      error: (error: unknown) => {
        close();
        this.notifier.error(this.t().users.errors[staffAccountErrorKey(error, 'other')]);
      },
    });
  }
}
