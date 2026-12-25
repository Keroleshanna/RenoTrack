import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { ApiError } from '../../core/api/api-error';
import { I18n } from '../../core/i18n/i18n';
import { Auth } from '../../core/auth/auth';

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
  imports: [ReactiveFormsModule],
  template: `
    <div class="login">
      <form class="card" [formGroup]="form" (ngSubmit)="submit()">
        <div class="card__brand">
          <span class="card__mark" aria-hidden="true">R</span>
          <span class="card__wordmark">{{ t().app.name }}</span>
        </div>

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
    /* Navy page with a soft orange glow: the brand, before anything else on screen. */
    .login {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: var(--rt-space-6);
      background:
        radial-gradient(circle at 85% 10%, rgb(239 125 26 / 28%), transparent 40%),
        radial-gradient(circle at 10% 90%, rgb(111 134 170 / 25%), transparent 45%),
        var(--rt-brand);
    }
    .card {
      display: flex;
      flex-direction: column;
      width: 100%;
      max-width: 400px;
      padding: var(--rt-space-8);
      background: var(--rt-surface-raised);
      border-radius: var(--rt-radius-lg);
      box-shadow: 0 30px 60px rgb(0 0 0 / 30%);
    }
    .card__brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: var(--rt-space-6);
    }
    .card__mark {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 13px;
      background: linear-gradient(135deg, var(--rt-accent), #f5a04a);
      color: var(--rt-on-accent);
      font-size: 18px;
      font-weight: 800;
      box-shadow: 0 6px 14px rgb(239 125 26 / 30%);
    }
    .card__wordmark {
      font-size: 17px;
      font-weight: 800;
      letter-spacing: -0.01em;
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
      padding: 11px var(--rt-space-3);
      border: 1px solid var(--rt-border-field);
      border-radius: var(--rt-radius-md);
      font: inherit;
    }
    .field input:focus {
      outline: none;
      border-color: var(--rt-brand);
      box-shadow: 0 0 0 4px rgb(27 47 78 / 12%);
    }
    .field__error {
      color: var(--rt-danger);
      font-size: 12px;
    }
    .card__error {
      margin: 0 0 var(--rt-space-4);
      padding: var(--rt-space-3);
      background: var(--rt-danger-bg);
      border-radius: var(--rt-radius-md);
      color: var(--rt-danger);
      font-size: 13px;
    }
    .card__submit {
      height: 46px;
      background: var(--rt-accent);
      border: 0;
      border-radius: var(--rt-radius-md);
      box-shadow: 0 8px 18px rgb(239 125 26 / 32%);
      color: var(--rt-on-accent);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .card__submit:hover:not(:disabled) {
      background: var(--rt-accent-strong);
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
