import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

/**
 * Knows whether anything on screen holds input that has not been saved, and asks before it is lost.
 *
 * Everything with input registers a question ("are you dirty?") rather than reporting a state, so
 * nothing has to be kept in step: the answer is read at the moment someone tries to leave.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly checks = new Set<() => boolean>();
  private answer: ((leave: boolean) => void) | null = null;

  /** Whether the question is on screen. Rendered once, by the application root. */
  readonly asking = signal(false);

  constructor() {
    // Closing the tab or reloading it. The browser shows its own wording; a page cannot choose it.
    globalThis.addEventListener?.('beforeunload', (event) => {
      if (this.any()) {
        event.preventDefault();
      }
    });
  }

  register(isDirty: () => boolean): () => void {
    this.checks.add(isDirty);
    return () => this.checks.delete(isDirty);
  }

  any(): boolean {
    return [...this.checks].some((isDirty) => isDirty());
  }

  /** Resolves to whether the user may leave; asks only when something would be lost. */
  async confirmLeave(): Promise<boolean> {
    if (!this.any()) {
      return true;
    }

    // A screen that has just saved closes its dialog and navigates in the same breath. The dialog
    // learns that it is closed when the screen is next rendered, so ask it again after that.
    await new Promise((rendered) => setTimeout(rendered));
    if (!this.any()) {
      return true;
    }

    // A second attempt while the question is open replaces the first, which then did not happen.
    this.answer?.(false);
    this.asking.set(true);
    return new Promise((resolve) => (this.answer = resolve));
  }

  decide(leave: boolean): void {
    this.asking.set(false);
    this.answer?.(leave);
    this.answer = null;
  }
}

/** Registers for the lifetime of the calling component. Call from an injection context. */
export function guardUnsavedChanges(isDirty: () => boolean): void {
  inject(DestroyRef).onDestroy(inject(UnsavedChanges).register(isDirty));
}

/**
 * On every screen, because any dialog may hold input.
 *
 * Never holds back the way to the sign-in screen: there the session is already over, and the user
 * cannot save from the screen they are on.
 */
export const unsavedChangesGuard: CanDeactivateFn<unknown> = (_component, _route, _state, next) =>
  next.url.startsWith('/anmelden') || inject(UnsavedChanges).confirmLeave();
