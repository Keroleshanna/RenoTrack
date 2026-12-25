import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiError, ApiErrorKind } from '../../core/api/api-error';
import { ErrorMessages } from '../../core/api/error-messages';
import { Notifier } from './notifier';

export interface ActionOptions<T> {
  /** What to tell the user once it worked. */
  readonly success?: string;
  /** Closes the dialog the action was started from. */
  readonly close?: () => void;
  /** Reads the record again: after success, and after a refusal, because then it has moved on (D81). */
  readonly reload?: () => void;
  readonly done?: (result: T) => void;
  /** Said for a conflict the server gives no cause for. */
  readonly conflict?: string;
  /** Lets a screen answer one particular refusal itself. Return true when it has. */
  readonly refused?: (error: ApiError) => boolean;
}

/** Refusals that the same click would meet again. Everything else is worth another try. */
const TERMINAL: readonly ApiErrorKind[] = ['conflict', 'notFound', 'forbidden', 'gone'];

/**
 * Runs a screen's write actions one at a time and reports how each one ended.
 *
 * **What was typed survives a failure that is not about it.** After a lost connection or a server fault
 * the dialog stays open, so the user can press the button again. After a refusal it closes and the
 * record is read again: the text was written against a state that no longer exists, and a dialog left
 * open would cover the message that says why (CLAUDE.md §23).
 *
 * Provided per screen, because `busy` is about that screen.
 */
@Injectable()
export class ActionRunner {
  private readonly errors = inject(ErrorMessages);
  private readonly notifier = inject(Notifier);
  private left = false;

  private readonly running = signal(false);
  readonly busy = this.running.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.left = true));
  }

  run<T>(request: Observable<T>, options: ActionOptions<T> = {}): void {
    if (this.running()) {
      return;
    }
    this.running.set(true);

    // Not unsubscribed when the user leaves, because that would abort the write half-way. They still
    // read how it ended, but the screen that is gone does not react: no reload, no navigation.
    request.subscribe({
      next: (result) => {
        this.running.set(false);
        if (options.success) {
          this.notifier.success(options.success);
        }
        if (this.left) {
          return;
        }
        options.close?.();
        options.done?.(result);
        options.reload?.();
      },
      error: (error: unknown) => {
        this.running.set(false);

        if (error instanceof ApiError && !this.left) {
          if (options.refused?.(error)) {
            return;
          }
          if (TERMINAL.includes(error.kind)) {
            options.close?.();
            options.reload?.();
          }
        }
        this.notifier.error(
          options.conflict && error instanceof ApiError && error.kind === 'conflict' && !error.code
            ? options.conflict
            : this.errors.for(error),
        );
      },
    });
  }
}
