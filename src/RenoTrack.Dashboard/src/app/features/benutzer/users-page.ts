import {
  ChangeDetectionStrategy,
  Component,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { InspectorOpenWorkDto, StaffAccountDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { WorkspaceChrome } from '../workspaces/workspace-chrome';
import { generateTemporaryPassword, staffAccountErrorKey } from './staff-passwords';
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
  imports: [DatePipe, ReactiveFormsModule, Dialog, WorkspaceChrome],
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
          (click)="openCreate()"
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
                <td class="rt-numeric" [attr.data-label]="t().users.columns.created">
                  {{ row.account.createdAt | date: t().formats.date : undefined : locale() }}
                </td>
                <td>
                  <div class="actions">
                    @if (row.caps.canResetPassword) {
                      <button type="button" class="rt-button rt-button--small" (click)="openReset(row.account)">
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

    <!-- Create: the role is the endpoint's, so the form has no role field at all. -->
    <app-dialog
      [open]="createOpen()"
      [heading]="t().users.createTitle"
      [description]="t().users.createBody"
      (closed)="closeCreate()"
    >
      <form [formGroup]="createForm" novalidate>
        <div class="rt-field">
          <label class="rt-field__label" for="user-name">{{ t().users.name }}</label>
          <input id="user-name" type="text" class="rt-input" formControlName="name" autocomplete="off" />
          @if (createForm.controls.name.touched && createForm.controls.name.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
        </div>
        <div class="rt-field">
          <label class="rt-field__label" for="user-email">{{ t().users.email }}</label>
          <input id="user-email" type="email" class="rt-input" formControlName="email" autocomplete="off" />
          @if (createForm.controls.email.touched && createForm.controls.email.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
        </div>
        <div class="rt-field">
          <label class="rt-field__label" for="user-password">{{ t().users.temporaryPassword }}</label>
          <div class="password">
            <input
              id="user-password"
              type="text"
              class="rt-input password__value"
              formControlName="temporaryPassword"
              autocomplete="off"
              spellcheck="false"
              aria-describedby="user-password-hint"
            />
            <button type="button" class="rt-button rt-button--small" (click)="regenerate(createForm.controls.temporaryPassword)">
              {{ t().users.generate }}
            </button>
          </div>
          <span id="user-password-hint" class="rt-caption">{{ t().users.policy }} {{ t().users.passwordHandover }}</span>
        </div>
      </form>

      @if (dialogError(); as key) {
        <p class="dialog-error" role="alert">{{ t().users.errors[key] }}</p>
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="closeCreate()">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--primary" [disabled]="busy()" (click)="create()">
          {{ t().actions.create }}
        </button>
      </ng-container>
    </app-dialog>

    <!-- Deactivate: confirmed with the open work, because assigned work stays assigned (D83). -->
    <app-dialog
      [open]="deactivateOpen()"
      [heading]="t().users.deactivateTitle"
      [description]="t().users.deactivateBody"
      (closed)="deactivateOpen.set(false)"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>
      <div class="open-work" aria-live="polite">
        <p class="rt-label">{{ t().users.openWorkTitle }}</p>
        @switch (openWorkState()) {
          @case ('loading') {
            <p class="rt-caption">{{ t().users.openWorkLoading }}</p>
          }
          @case ('error') {
            <p class="rt-caption">{{ t().users.openWorkUnavailable }}</p>
          }
          @case ('ready') {
            @if (openWork(); as work) {
              <dl class="open-work__list">
                <dt>{{ t().users.openLeads }}</dt>
                <dd>{{ work.openLeads }}</dd>
                <dt>{{ t().users.openInspections }}</dt>
                <dd>{{ work.openInspections }}</dd>
                <dt>{{ t().users.activeAngebote }}</dt>
                <dd>{{ work.activeAngebote }}</dd>
              </dl>
            }
          }
        }
      </div>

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
      <div class="open-work" aria-live="polite">
        <p class="rt-label">{{ t().users.openWorkTitle }}</p>
        @switch (openWorkState()) {
          @case ('loading') {
            <p class="rt-caption">{{ t().users.openWorkLoading }}</p>
          }
          @case ('error') {
            <p class="rt-caption">{{ t().users.openWorkUnavailable }}</p>
          }
          @case ('ready') {
            @if (openWork(); as work) {
              <dl class="open-work__list">
                <dt>{{ t().users.openLeads }}</dt>
                <dd>{{ work.openLeads }}</dd>
                <dt>{{ t().users.openInspections }}</dt>
                <dd>{{ work.openInspections }}</dd>
              </dl>
            }
          }
        }
      </div>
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

    <app-dialog
      [open]="resetOpen()"
      [heading]="t().users.resetTitle"
      [description]="t().users.resetBody"
      (closed)="closeReset()"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>
      <form [formGroup]="resetForm" novalidate>
        <div class="rt-field">
          <label class="rt-field__label" for="reset-password">{{ t().users.temporaryPassword }}</label>
          <div class="password">
            <input
              id="reset-password"
              type="text"
              class="rt-input password__value"
              formControlName="temporaryPassword"
              autocomplete="off"
              spellcheck="false"
              aria-describedby="reset-password-hint"
            />
            <button type="button" class="rt-button rt-button--small" (click)="regenerate(resetForm.controls.temporaryPassword)">
              {{ t().users.generate }}
            </button>
          </div>
          <span id="reset-password-hint" class="rt-caption">{{ t().users.policy }} {{ t().users.passwordHandover }}</span>
        </div>
      </form>

      @if (dialogError(); as key) {
        <p class="dialog-error" role="alert">{{ t().users.errors[key] }}</p>
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="closeReset()">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--danger" [disabled]="busy()" (click)="reset()">
          {{ t().users.resetPassword }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--rt-space-2);
      justify-content: flex-end;
      align-items: center;
    }
    .password {
      display: flex;
      gap: var(--rt-space-2);
      align-items: center;
    }
    .password__value {
      flex: 1;
      min-width: 0;
      font-family: var(--rt-font-mono, ui-monospace, monospace);
      letter-spacing: 0.04em;
    }
    .open-work__list {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--rt-space-1) var(--rt-space-4);
      margin: var(--rt-space-2) 0 0;
    }
    .open-work__list dd {
      margin: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }
    .dialog-error {
      margin: 0;
      padding: var(--rt-space-3);
      background: var(--rt-danger-bg);
      border: 1px solid var(--rt-danger-bg);
      border-radius: var(--rt-radius-md);
      color: var(--rt-danger);
      font-size: 13px;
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
  protected readonly dialogError = signal<ReturnType<typeof staffAccountErrorKey> | null>(null);

  protected readonly createOpen = signal(false);
  protected readonly deactivateOpen = signal(false);
  protected readonly reactivateOpen = signal(false);
  protected readonly resetOpen = signal(false);
  protected readonly removeOpen = signal(false);

  protected readonly target = signal<StaffAccountDto | null>(null);
  protected readonly openWork = signal<InspectorOpenWorkDto | null>(null);
  protected readonly openWorkState = signal<LoadState>('loading');

  /** Open Leads or site visits must be handed over first; the server refuses the same (409). */
  protected readonly removeBlocked = computed(() => {
    const work = this.openWork();
    return this.openWorkState() === 'ready' && !!work && (work.openLeads > 0 || work.openInspections > 0);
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

  protected readonly createForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    temporaryPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  protected readonly resetForm = new FormGroup({
    temporaryPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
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

  protected regenerate(control: FormControl<string>): void {
    control.setValue(generateTemporaryPassword());
  }

  // ---- Create ---------------------------------------------------------------------------------

  protected openCreate(): void {
    this.dialogError.set(null);
    this.createForm.reset({ name: '', email: '', temporaryPassword: generateTemporaryPassword() });
    this.createOpen.set(true);
  }

  protected closeCreate(): void {
    this.createOpen.set(false);
    // The temporary password is forgotten as soon as the dialog closes.
    this.createForm.reset();
    this.dialogError.set(null);
  }

  protected create(): void {
    if (this.createForm.invalid || this.busy()) {
      this.createForm.markAllAsTouched();
      return;
    }

    this.busy.set(true);
    this.dialogError.set(null);
    const { name, email, temporaryPassword } = this.createForm.getRawValue();

    this.api.createInspectorAccount({ name, email, temporaryPassword }).subscribe({
      next: () => {
        this.busy.set(false);
        this.closeCreate();
        this.notifier.success(this.t().users.created);
        this.load();
      },
      // Stays open on a refusal the Admin can fix (a taken address, a refused password) — the
      // fields are theirs to correct. Anything else closes, because a retry would meet it again.
      error: (error: unknown) => {
        this.busy.set(false);
        const key = staffAccountErrorKey(error, 'create');
        if (key === 'duplicate' || key === 'policy' || key === 'email') {
          this.dialogError.set(key);
          return;
        }
        this.closeCreate();
        this.notifier.error(this.t().users.errors[key]);
        this.load();
      },
    });
  }

  // ---- Deactivate / reactivate ----------------------------------------------------------------

  protected openDeactivate(account: StaffAccountDto): void {
    this.target.set(account);
    this.openWork.set(null);
    this.openWorkState.set('loading');
    this.deactivateOpen.set(true);

    this.api.inspectorOpenWork(account.id).subscribe({
      next: (work) => {
        this.openWork.set(work);
        this.openWorkState.set('ready');
      },
      // Not a reason to refuse the action: the counts inform the decision, they do not gate it.
      error: () => this.openWorkState.set('error'),
    });
  }

  protected deactivate(): void {
    const account = this.target();
    if (!account || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.api.deactivateStaffAccount(account.id).subscribe({
      next: () => this.finish(this.deactivateOpen, this.t().users.deactivated),
      error: (error: unknown) => this.refuse(this.deactivateOpen, error),
    });
  }

  protected openRemove(account: StaffAccountDto): void {
    this.target.set(account);
    this.openWork.set(null);
    this.openWorkState.set('loading');
    this.removeOpen.set(true);

    this.api.inspectorOpenWork(account.id).subscribe({
      next: (work) => {
        this.openWork.set(work);
        this.openWorkState.set('ready');
      },
      // The server checks again anyway; unknown counts do not block the attempt.
      error: () => this.openWorkState.set('error'),
    });
  }

  protected remove(): void {
    const account = this.target();
    if (!account || this.busy() || this.removeBlocked()) {
      return;
    }
    this.busy.set(true);
    this.api.removeStaffAccount(account.id).subscribe({
      next: (result) =>
        this.finish(
          this.removeOpen,
          result.deleted ? this.t().users.removedDeleted : this.t().users.removedHidden,
        ),
      error: (error: unknown) => this.refuse(this.removeOpen, error),
    });
  }

  protected openReactivate(account: StaffAccountDto): void {
    this.target.set(account);
    this.reactivateOpen.set(true);
  }

  protected reactivate(): void {
    const account = this.target();
    if (!account || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.api.reactivateStaffAccount(account.id).subscribe({
      next: () => this.finish(this.reactivateOpen, this.t().users.reactivated),
      error: (error: unknown) => this.refuse(this.reactivateOpen, error),
    });
  }

  // ---- Reset ----------------------------------------------------------------------------------

  protected openReset(account: StaffAccountDto): void {
    this.target.set(account);
    this.dialogError.set(null);
    this.resetForm.reset({ temporaryPassword: generateTemporaryPassword() });
    this.resetOpen.set(true);
  }

  protected closeReset(): void {
    this.resetOpen.set(false);
    this.resetForm.reset();
    this.dialogError.set(null);
  }

  protected reset(): void {
    const account = this.target();
    if (!account || this.busy()) {
      return;
    }
    if (this.resetForm.invalid) {
      this.resetForm.markAllAsTouched();
      return;
    }

    this.busy.set(true);
    this.dialogError.set(null);
    const { temporaryPassword } = this.resetForm.getRawValue();

    this.api.resetStaffPassword(account.id, { temporaryPassword }).subscribe({
      next: () => {
        this.busy.set(false);
        this.closeReset();
        this.notifier.success(this.t().users.resetDone);
        this.load();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const key = staffAccountErrorKey(error, 'other');
        if (key === 'policy') {
          this.dialogError.set(key);
          return;
        }
        this.closeReset();
        this.notifier.error(this.t().users.errors[key]);
        this.load();
      },
    });
  }

  // ---- Shared ---------------------------------------------------------------------------------

  private finish(open: WritableSignal<boolean>, message: string): void {
    this.busy.set(false);
    open.set(false);
    this.notifier.success(message);
    this.load();
  }

  /** A refusal closes the dialog and re-reads: the account moved on since the list was read. */
  private refuse(open: WritableSignal<boolean>, error: unknown): void {
    this.busy.set(false);
    open.set(false);
    this.notifier.error(this.t().users.errors[staffAccountErrorKey(error, 'other')]);
    this.load();
  }
}
