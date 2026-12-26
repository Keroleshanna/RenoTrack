import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { generateTemporaryPassword, staffAccountErrorKey } from './staff-passwords';
import { TemporaryPasswordField } from './temporary-password-field';

/** A new Inspector account. The role is the endpoint's, so the form has no role field at all. */
@Component({
  selector: 'app-create-inspector-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Dialog, TemporaryPasswordField],
  template: `
    <app-dialog
      [open]="opened()"
      [heading]="t().users.createTitle"
      [description]="t().users.createBody"
      (closed)="close()"
    >
      <form [formGroup]="form" novalidate>
        <div class="rt-field">
          <label class="rt-field__label" for="user-name">{{ t().users.name }}</label>
          <input id="user-name" type="text" class="rt-input" formControlName="name" autocomplete="off" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
        </div>
        <div class="rt-field">
          <label class="rt-field__label" for="user-email">{{ t().users.email }}</label>
          <input id="user-email" type="email" class="rt-input" formControlName="email" autocomplete="off" />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
        </div>
        <app-temporary-password-field fieldId="user-password" [control]="form.controls.temporaryPassword" />
      </form>

      @if (dialogError(); as key) {
        <p class="dialog-error" role="alert">{{ t().users.errors[key] }}</p>
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="close()">{{ t().actions.cancel }}</button>
        <button type="button" class="rt-button rt-button--primary" [disabled]="busy()" (click)="create()">
          {{ t().actions.create }}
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
export class CreateInspectorDialog {
  private readonly api = inject(RenoTrackApi);
  private readonly notifier = inject(Notifier);

  /** The list is out of date: the action succeeded, or the account has moved on since it was read. */
  readonly changed = output<void>();

  protected readonly t = inject(I18n).t;
  protected readonly opened = signal(false);
  protected readonly busy = signal(false);
  protected readonly dialogError = signal<ReturnType<typeof staffAccountErrorKey> | null>(null);

  protected readonly form = new FormGroup({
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

  open(): void {
    this.dialogError.set(null);
    this.form.reset({ name: '', email: '', temporaryPassword: generateTemporaryPassword() });
    this.opened.set(true);
  }

  protected close(): void {
    this.opened.set(false);
    // The temporary password is forgotten as soon as the dialog closes.
    this.form.reset();
    this.dialogError.set(null);
  }

  protected create(): void {
    if (this.form.invalid || this.busy()) {
      this.form.markAllAsTouched();
      return;
    }

    this.busy.set(true);
    this.dialogError.set(null);
    const { name, email, temporaryPassword } = this.form.getRawValue();

    this.api.createInspectorAccount({ name, email, temporaryPassword }).subscribe({
      next: () => {
        this.busy.set(false);
        this.close();
        this.notifier.success(this.t().users.created);
        this.changed.emit();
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
        this.close();
        this.notifier.error(this.t().users.errors[key]);
        this.changed.emit();
      },
    });
  }
}
