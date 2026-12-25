import { Injectable, inject } from '@angular/core';

import { Auth } from '../auth/auth';

const PREFIX = 'renotrack.draft.';

/**
 * Keeps unsaved text across a reload, a crash of the tab, or an expired session.
 *
 * `sessionStorage`, so a draft lives and dies with the tab like the session itself (D73), and the key
 * carries the user's id, so on a shared device nobody is shown someone else's text.
 */
@Injectable({ providedIn: 'root' })
export class DraftStore {
  private readonly auth = inject(Auth);

  read(name: string): string | null {
    return this.withStorage((storage) => storage.getItem(this.key(name)));
  }

  write(name: string, text: string): void {
    this.withStorage((storage) => storage.setItem(this.key(name), text));
  }

  clear(name: string): void {
    this.withStorage((storage) => storage.removeItem(this.key(name)));
  }

  private key(name: string): string {
    return `${PREFIX}${this.auth.user?.()?.userId ?? 0}.${name}`;
  }

  /** Storage can be full or blocked. A draft is a safety net; losing it must not break the form. */
  private withStorage<T>(use: (storage: Storage) => T): T | null {
    try {
      return use(sessionStorage);
    } catch {
      return null;
    }
  }
}
