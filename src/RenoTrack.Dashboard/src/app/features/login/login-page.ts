import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { ApiError } from '../../core/api/api-error';
import { I18n } from '../../core/i18n/i18n';
import { Auth } from '../../core/auth/auth';
import { Brand } from '../../shared/ui/brand';

/**
 * Sign-in.
 *
 * **Every failure renders the same message**, exactly as the API returns the same 401 for an unknown
 * email, a wrong password, an inactive account and a lockout alike. Distinguishing them here would
 * rebuild client-side the account-enumeration oracle the backend deliberately refuses to be
 * (CLAUDE.md §22) — the fact that a client *could* tell them apart from a richer response is
 * precisely why the response is not richer.
 *
 * **No role selector.** Role comes from the token's claim, which is the only place it could
 * legitimately come from.
 */
@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Brand],
  template: `
    <div class="login">
      <form class="card" [formGroup]="form" (ngSubmit)="submit()">
        <app-brand class="card__brand" />

        <h1 class="rt-title">{{ t().login.title }}</h1>
        <p class="rt-body rt-muted card__subtitle">{{ t().login.subtitle }}</p>

        <label class="field">
          <span class="rt-label">{{ t().login.email }}</span>
          <input type="email" formControlName="email" autocomplete="username" />
          @if (form.controls.email.touched && form.controls.email.invalid) {
            <span class="field__error">{{ t().login.emailRequired }}</span>
          }
        </label>

        <label class="field">
          <span class="rt-label">{{ t().login.password }}</span>
          <input type="password" formControlName="password" autocomplete="current-password" />
          @if (form.controls.password.touched && form.controls.password.invalid) {
            <span class="field__error">{{ t().login.passwordRequired }}</span>
          }
        </label>

        @if (failure(); as message) {
          <p class="card__error" role="alert">{{ message }}</p>
        }

        <button type="submit" class="card__submit" [disabled]="pending()">
          {{ pending() ? t().login.signingIn : t().login.submit }}
        </button>
      </form>
    </div>
  `,
  styles: `
    /* The road's green: the brand, before anything else on screen. */
    .login {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: var(--rt-space-6);
      background: var(--rt-road);
    }
    .card {
      display: flex;
      flex-direction: column;
      width: 100%;
      max-width: 430px;
      padding: 34px;
      background: var(--rt-surface);
      border-radius: var(--rt-radius-sheet);
    }
    .card__brand {
      margin-bottom: var(--rt-space-6);
      font-size: 18px;
    }
    .card__subtitle {
      margin: var(--rt-space-2) 0 var(--rt-space-6);
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      margin-bottom: var(--rt-space-4);
    }
    .field input {
      min-height: 52px;
      padding: 0 20px;
      border: 2px solid var(--rt-field-border);
      border-radius: 26px;
      font: inherit;
      font-size: 17px;
    }
    .field__error {
      color: var(--rt-error);
      font-size: 14px;
    }
    .card__error {
      margin: 0 0 var(--rt-space-4);
      padding: var(--rt-space-3);
      background: var(--rt-overdue-soft);
      border-radius: var(--rt-radius-md);
      color: var(--rt-error);
      font-size: 15px;
    }
    .card__submit {
      height: 60px;
      margin-top: var(--rt-space-2);
      background: var(--rt-yours);
      border: 0;
      border-radius: 30px;
      color: var(--rt-ink);
      font: inherit;
      font-size: 19px;
      font-weight: 800;
      cursor: pointer;
    }
    .card__submit:hover:not(:disabled) {
      background: var(--rt-yours-strong);
    }
    .card__submit:disabled {
      opacity: 0.6;
      cursor: default;
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly t = inject(I18n).t;

  protected readonly pending = signal(false);
  protected readonly failure = signal<string | null>(null);

  protected readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected submit(): void {
    if (this.form.invalid || this.pending()) {
      this.form.markAllAsTouched();
      return;
    }

    this.pending.set(true);
    this.failure.set(null);

    const { email, password } = this.form.getRawValue();

    this.auth.login(email, password).subscribe({
      next: () => {
        this.pending.set(false);
        // `weiter` is set by the guard when a deep link was interrupted, so signing in resumes it
        // rather than always landing on the cockpit.
        const target = this.route.snapshot.queryParamMap.get('weiter') ?? '/cockpit';
        void this.router.navigateByUrl(target);
      },
      error: (error: unknown) => {
        this.pending.set(false);
        this.failure.set(this.messageFor(error));
      },
    });
  }

  /**
   * Every 401 reads the same, on purpose (see above). A server that cannot be reached and a limit on
   * attempts say nothing about the account, so naming them gives nothing away, and calling either a
   * wrong password sends people off to reset one that was right.
   */
  private messageFor(error: unknown): string {
    const kind = error instanceof ApiError ? error.kind : 'server';
    if (kind === 'offline' || kind === 'server') {
      return this.t().login.unavailable;
    }
    return kind === 'rateLimited' ? this.t().errors.rateLimited : this.t().login.failed;
  }
}
