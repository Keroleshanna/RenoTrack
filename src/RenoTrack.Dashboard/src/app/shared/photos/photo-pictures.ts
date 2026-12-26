import { DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';

/** An object URL once fetched; `failed` if this one picture could not be loaded. */
type Picture = string | 'loading' | 'failed';

/**
 * Pictures fetched with the session, each at most once, and shown from object URLs.
 *
 * **Fetched, not linked:** an `<img src="/api/…">` could not send the session token. The URLs are revoked
 * when the component that made this is destroyed, so no picture of a customer's home stays in memory.
 *
 * Made in a component's field initialiser, whose lifetime it shares.
 */
export class PhotoPictures {
  private readonly destroyRef = inject(DestroyRef);
  private readonly pictures = signal<Readonly<Record<number, Picture>>>({});

  constructor(private readonly load: (photoId: number) => Observable<Blob>) {
    this.destroyRef.onDestroy(() => Object.keys(this.pictures()).forEach((id) => this.release(Number(id))));
  }

  urlOf(id: number): string | null {
    const picture = this.pictures()[id];
    return picture && picture !== 'loading' && picture !== 'failed' ? picture : null;
  }

  failed(id: number): boolean {
    return this.pictures()[id] === 'failed';
  }

  /** The bytes arrived but are no picture this browser can draw. */
  broken(id: number): void {
    this.release(id);
    this.settle(id, 'failed');
  }

  fetch(id: number): void {
    if (this.pictures()[id]) {
      return;
    }
    this.settle(id, 'loading');

    this.load(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => this.settle(id, URL.createObjectURL(blob)),
        // One missing picture shows as a placeholder; the others still load.
        error: () => this.settle(id, 'failed'),
      });
  }

  private settle(id: number, picture: Picture): void {
    this.pictures.update((current) => ({ ...current, [id]: picture }));
  }

  private release(id: number): void {
    const url = this.urlOf(id);
    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}
