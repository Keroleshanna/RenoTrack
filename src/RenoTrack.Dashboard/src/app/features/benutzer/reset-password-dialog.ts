import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { StaffAccountDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { generateTemporaryPassword, staffAccountErrorKey } from './staff-passwords';
import { TemporaryPasswordField } from './temporary-password-field';

/** A new temporary password for one account, shown once and forgotten when the dialog closes. */
@Component({
  selector: 'app-reset-password-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Dialog, TemporaryPasswordField],
  template: `
    <app-dialog
      [open]="opened()"
      [heading]="t().users.resetTitle"
      [description]="t().users.resetBody"
      (closed)="close()"
    >
      <p class="rt-body">{{ target()?.name }} · {{ target()?.email }}</p>
      <form [formGroup]="form" novalidate>
        <app-temporary-password-field fieldId="reset-password" [control]="form.controls.temporaryPassword" />
      </form>

      @if (dialogError(); as key) {
        <p class="dialog-error" role="alert">{{ t().users.errors[key] }}</p>
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="close()">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--danger" [disabled]="busy()" (click)="reset()">
          {{ t().users.resetPassword }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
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
export class ResetPasswordDialog {
  private readonly api = inject(RenoTrackApi);
  private readonly notifier = inject(Notifier);

  /** The list is out of date: the action succeeded, or the account has moved on since it was read. */
  readonly changed = output<void>();

  protected readonly t = inject(I18n).t;
  protected readonly opened = signal(false);
  protected readonly busy = signal(false);
  protected readonly target = signal<StaffAccountDto | null>(null);
  protected readonly dialogError = signal<ReturnType<typeof staffAccountErrorKey> | null>(null);

  protected readonly form = new FormGroup({
    temporaryPassword: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  open(account: StaffAccountDto): void {
    this.target.set(account);
    this.dialogError.set(null);
    this.form.reset({ temporaryPassword: generateTemporaryPassword() });
    this.opened.set(true);
  }

  protected close(): void {
    this.opened.set(false);
    this.form.reset();
    this.dialogError.set(null);
  }

  protected reset(): void {
    const account = this.target();
    if (!account || this.busy()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.busy.set(true);
    this.dialogError.set(null);
    const { temporaryPassword } = this.form.getRawValue();

    this.api.resetStaffPassword(account.id, { temporaryPassword }).subscribe({
      next: () => {
        this.busy.set(false);
        this.close();
        this.notifier.success(this.t().users.resetDone);
        this.changed.emit();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const key = staffAccountErrorKey(error, 'other');
        if (key === 'policy') {
          this.dialogError.set(key);
          return;
        }
        this.close();
        this.notifier.error(this.t().users.errors[key]);
        this.changed.emit();
      },
    });
  }
}
