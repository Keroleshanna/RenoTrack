import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';

import { Auth } from '../../core/auth/auth';
import { I18n } from '../../core/i18n/i18n';
import { Notifier } from '../../shared/ui/notifier';
import { StaffAccountErrorKey, staffAccountErrorKey } from '../benutzer/staff-passwords';

/**
 * `/konto/passwort` — the signed-in user changes their own password (D117).
 *
 * **Two ways in, one screen.** An account carrying the forced-change flag is sent here from every
 * other route and cannot leave until the change succeeds — the server refuses every business
 * endpoint meanwhile, so this is the only screen that works. Any other user opens it voluntarily.
 *
 * **The policy is the server's.** The form checks only what a form can know on its own — every field
 * filled, the two new entries equal — and states the policy as a hint. Length and character classes
 * are refused by the server and *reported* (CLAUDE.md §23), never pre-empted by a second copy here.
 *
 * **No password outlives the request.** The form is reset on success and on failure alike; nothing is
 * logged, stored or echoed, and an error shows a dictionary message chosen by field key, never text
 * from the server.
 */
@Component({
  selector: 'app-password-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <section class="page">
      <header class="page__head">
        <h1 class="rt-display">{{ forced() ? t().account.forcedTitle : t().account.title }}</h1>
        <p class="rt-body rt-muted">{{ forced() ? t().account.forcedBody : t().account.subtitle }}</p>
      </header>

      <form class="rt-panel" [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <div class="rt-field">
          <label class="rt-field__label" for="current-password">{{ t().account.currentPassword }}</label>
          <input
            id="current-password"
            type="password"
            class="rt-input"
            formControlName="currentPassword"
            autocomplete="current-password"
          />
          @if (form.controls.currentPassword.touched && form.controls.currentPassword.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="new-password">{{ t().account.newPassword }}</label>
          <input
            id="new-password"
            type="password"
            class="rt-input"
            formControlName="newPassword"
            autocomplete="new-password"
            aria-describedby="password-policy"
          />
          @if (form.controls.newPassword.touched && form.controls.newPassword.invalid) {
            <span class="rt-field__error">{{ t().users.required }}</span>
          }
          <span id="password-policy" class="rt-caption">{{ t().users.policy }}</span>
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="confirm-password">{{ t().account.confirmPassword }}</label>
          <input
            id="confirm-password"
            type="password"
            class="rt-input"
            formControlName="confirmPassword"
            autocomplete="new-password"
          />
          @if (form.controls.confirmPassword.touched && form.hasError('mismatch')) {
            <span class="rt-field__error">{{ t().account.mismatch }}</span>
          }
        </div>

        @if (errorKey(); as key) {
          <p class="page__error" role="alert">{{ t().users.errors[key] }}</p>
        }

        <div class="page__actions">
          <button type="submit" class="rt-button rt-button--primary" [disabled]="pending()">
            {{ pending() ? t().account.submitting : t().account.submit }}
          </button>
        </div>
      </form>
    </section>
  `,
  styles: `
    .page {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-6);
      max-width: 520px;
      margin: 0 auto;
    }
    .page__head {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
    }
    .page__head p {
      margin: 0;
    }
    form {
      gap: var(--rt-space-4);
    }
    .page__error {
      margin: 0;
      padding: var(--rt-space-3);
      background: var(--rt-status-lost-bg);
      border: 1px solid var(--rt-status-lost-border);
      border-radius: var(--rt-radius-md);
      color: var(--rt-status-lost-fg);
      font-size: 13px;
    }
    .page__actions {
      display: flex;
      justify-content: flex-end;
    }
  `,
})
export class PasswordPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);

  protected readonly t = inject(I18n).t;

  /** Read from the session, so the screen explains itself for a forced change. */
  protected readonly forced = computed(() => this.auth.mustChangePassword());

  protected readonly pending = signal(false);
  protected readonly errorKey = signal<StaffAccountErrorKey | null>(null);

  protected readonly form = new FormGroup(
    {
      currentPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      newPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
      confirmPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required],
      }),
    },
    { validators: [entriesMatch] },
  );

  protected submit(): void {
    if (this.form.invalid || this.pending()) {
      this.form.markAllAsTouched();
      return;
    }

    this.pending.set(true);
    this.errorKey.set(null);

    const { currentPassword, newPassword } = this.form.getRawValue();

    this.auth.changeOwnPassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.pending.set(false);
        this.form.reset();
        this.notifier.success(this.t().account.changed);
        void this.router.navigateByUrl('/cockpit');
      },
      error: (error: unknown) => {
        this.pending.set(false);
        // Every field is cleared: a refused password must not sit in the DOM waiting to be resent.
        this.form.reset();
        this.errorKey.set(staffAccountErrorKey(error, 'change'));
      },
    });
  }
}

function entriesMatch(group: AbstractControl): ValidationErrors | null {
  const value = group.value as { newPassword?: string; confirmPassword?: string };
  return value.newPassword === value.confirmPassword ? null : { mismatch: true };
}
