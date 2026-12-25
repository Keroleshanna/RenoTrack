import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';

import { InspectionPhotoDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';

/** An object URL once fetched; `failed` if this one picture could not be loaded. */
type Picture = string | 'loading' | 'failed';

/**
 * The photos of one site visit: a grid of thumbnails, and a full-screen viewer to page through
 * them with the arrows, the keyboard or a swipe.
 *
 * **Pictures are fetched, not linked.** An `<img src="/api/…">` could not send the session token,
 * so each picture is loaded through the API as a blob and shown from an object URL. The URLs are
 * revoked when the list is replaced and when the page is left, so nothing stays in memory.
 *
 * **Each picture is fetched once, when it is about to be seen.** A visit easily has forty photos, and
 * fetching all of them at full size on opening the page, then all again after every upload, is what
 * made this screen unusable on a phone (review finding H11). The list is re-read whenever `photoCount`
 * changes; pictures already here stay.
 */
@Component({
  selector: 'app-photo-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
    @switch (state()) {
      @case ('loading') {
        @if (photoCount() > 0) {
          <div class="grid" aria-hidden="true">
            @for (n of placeholders(); track n) {
              <span class="thumb thumb--loading"></span>
            }
          </div>
        }
      }
      @case ('error') {
        <p class="rt-caption rt-muted">{{ t().inspectionDetail.gallery.loadFailed }}</p>
      }
      @default {
        @if (photos().length) {
          <ul class="grid" role="list">
            @for (photo of photos(); track photo.id; let i = $index) {
              <li [attr.data-photo]="photo.id" #tile>
                <button
                  type="button"
                  class="thumb"
                  [attr.aria-label]="i18n.format(t().inspectionDetail.gallery.open, i + 1)"
                  (click)="open(i)"
                >
                  @if (urlOf(photo.id); as url) {
                    <img [src]="url" alt="" (error)="onBroken(photo.id)" />
                  } @else if (pictures()[photo.id] === 'failed') {
                    <span class="thumb__missing" aria-hidden="true">?</span>
                  }
                </button>
              </li>
            }
          </ul>
        } @else {
          <p class="rt-caption rt-muted">{{ t().inspectionDetail.gallery.none }}</p>
        }
      }
    }

    @if (current(); as photo) {
      <div
        #viewer
        class="viewer"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="t().inspectionDetail.gallery.viewer"
        tabindex="-1"
        (keydown)="onKey($event)"
        (click)="onBackdrop($event)"
        (touchstart)="touchStart($event)"
        (touchend)="touchEnd($event)"
      >
        <header class="viewer__bar">
          <span class="viewer__position">
            {{ i18n.format(t().inspectionDetail.gallery.position, (index() ?? 0) + 1, photos().length) }}
          </span>
          <span class="viewer__meta">
            {{ photo.uploadedAt | date: t().formats.dateTime : undefined : locale() }}
            @if (photo.caption) {
              · {{ photo.caption }}
            }
          </span>
          <button
            type="button"
            class="viewer__button"
            [attr.aria-label]="t().inspectionDetail.gallery.close"
            (click)="close()"
          >
            ✕
          </button>
        </header>

        <div class="viewer__stage">
          @if (photos().length > 1) {
            <button
              type="button"
              class="viewer__button viewer__nav viewer__nav--prev"
              [attr.aria-label]="t().inspectionDetail.gallery.previous"
              (click)="step(-1)"
            >
              ‹
            </button>
          }

          @if (urlOf(photo.id); as url) {
            <img
              class="viewer__image"
              [src]="url"
              [alt]="photo.caption ?? ''"
              (error)="onBroken(photo.id)"
            />
          } @else if (pictures()[photo.id] !== 'failed') {
            <p class="viewer__missing" role="status">{{ t().states.loading }}</p>
          } @else {
            <p class="viewer__missing">{{ t().inspectionDetail.gallery.loadFailed }}</p>
          }

          @if (photos().length > 1) {
            <button
              type="button"
              class="viewer__button viewer__nav viewer__nav--next"
              [attr.aria-label]="t().inspectionDetail.gallery.next"
              (click)="step(1)"
            >
              ›
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: var(--rt-space-4);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
      gap: var(--rt-space-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .thumb {
      display: block;
      width: 100%;
      aspect-ratio: 1;
      padding: 0;
      overflow: hidden;
      border: 1px solid var(--rt-border);
      border-radius: var(--rt-radius-md);
      background: var(--rt-surface-sunken);
      cursor: zoom-in;
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .thumb:focus-visible {
      outline: 2px solid var(--rt-accent);
      outline-offset: 2px;
    }
    .thumb--loading {
      cursor: default;
    }
    .thumb__missing {
      display: grid;
      place-items: center;
      height: 100%;
      color: var(--rt-text-muted);
    }
    .viewer {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: flex;
      flex-direction: column;
      background: rgb(0 0 0 / 92%);
      color: #fff;
      outline: none;
    }
    .viewer__bar {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      padding: var(--rt-space-3) var(--rt-space-4);
    }
    .viewer__position {
      font-weight: 600;
    }
    .viewer__meta {
      flex: 1;
      opacity: 0.8;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .viewer__stage {
      position: relative;
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 0;
      padding: 0 var(--rt-space-2) var(--rt-space-4);
    }
    .viewer__image {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      user-select: none;
    }
    .viewer__missing {
      opacity: 0.8;
    }
    .viewer__button {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: var(--rt-radius-pill);
      background: rgb(255 255 255 / 14%);
      color: #fff;
      font-size: 1.25rem;
      line-height: 1;
      cursor: pointer;
    }
    .viewer__button:hover,
    .viewer__button:focus-visible {
      background: rgb(255 255 255 / 28%);
    }
    .viewer__nav {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      font-size: 2rem;
    }
    .viewer__nav--prev {
      left: var(--rt-space-3);
    }
    .viewer__nav--next {
      right: var(--rt-space-3);
    }
  `,
})
export class PhotoGallery {
  private readonly api = inject(RenoTrackApi);
  protected readonly i18n = inject(I18n);

  readonly inspectionId = input.required<number>();
  /** The count the page already knows; a change means a photo was added, so the list reloads. */
  readonly photoCount = input.required<number>();

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly photos = signal<readonly InspectionPhotoDto[]>([]);
  protected readonly pictures = signal<Readonly<Record<number, Picture>>>({});
  protected readonly index = signal<number | null>(null);

  protected readonly current = computed(() => {
    const i = this.index();
    return i === null ? null : (this.photos()[i] ?? null);
  });

  protected readonly placeholders = computed(() =>
    Array.from({ length: Math.min(this.photoCount(), 8) }, (_, n) => n),
  );

  private readonly viewer = viewChild<ElementRef<HTMLElement>>('viewer');
  private readonly tiles = viewChildren<ElementRef<HTMLElement>>('tile');
  private readonly destroyRef = inject(DestroyRef);
  private listing: Subscription | null = null;
  private touchX: number | null = null;
  private returnFocus: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const id = this.inspectionId();
      this.photoCount();
      untracked(() => this.load(id));
    });

    // Focus moves into the viewer when it opens, so the arrow keys work at once.
    effect(() => {
      this.viewer()?.nativeElement.focus();
    });

    // A tile asks for its picture shortly before it scrolls into view.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            observer.unobserve(entry.target);
            this.fetch(Number((entry.target as HTMLElement).dataset['photo']));
          }
        }
      },
      { rootMargin: '300px' },
    );
    effect(() => this.tiles().forEach((tile) => observer.observe(tile.nativeElement)));

    // The one in the viewer and its neighbours, so paging does not wait at every step.
    effect(() => {
      const index = this.index();
      const photos = this.photos();
      if (index !== null && photos.length) {
        const near = [0, 1, -1].map((step) => photos[(index + step + photos.length) % photos.length]);
        untracked(() => near.forEach((photo) => this.fetch(photo.id)));
      }
    });

    this.destroyRef.onDestroy(() => {
      observer.disconnect();
      Object.keys(this.pictures()).forEach((id) => this.release(Number(id)));
    });
  }

  protected urlOf(id: number): string | null {
    const picture = this.pictures()[id];
    return picture && picture !== 'loading' && picture !== 'failed' ? picture : null;
  }

  /** The bytes arrived but are no picture this browser can draw. */
  protected onBroken(id: number): void {
    this.release(id);
    this.settle(id, 'failed');
  }

  protected open(i: number): void {
    this.returnFocus = document.activeElement as HTMLElement | null;
    this.index.set(i);
  }

  protected close(): void {
    this.index.set(null);
    this.returnFocus?.focus();
  }

  /** Next or previous, wrapping round at either end. */
  protected step(delta: number): void {
    const count = this.photos().length;
    const i = this.index();
    if (i === null || count === 0) {
      return;
    }
    this.index.set((i + delta + count) % count);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') {
      this.step(1);
    } else if (event.key === 'ArrowLeft') {
      this.step(-1);
    } else if (event.key === 'Escape') {
      this.close();
    } else {
      return;
    }
    event.preventDefault();
  }

  /** A click on the dark area around the picture closes the viewer; a click on the picture does not. */
  protected onBackdrop(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (target.classList.contains('viewer__stage') || target.classList.contains('viewer')) {
      this.close();
    }
  }

  protected touchStart(event: TouchEvent): void {
    this.touchX = event.touches[0]?.clientX ?? null;
  }

  /** A horizontal swipe of more than 50 px pages, like on the phone's own gallery. */
  protected touchEnd(event: TouchEvent): void {
    const start = this.touchX;
    const end = event.changedTouches[0]?.clientX;
    this.touchX = null;
    if (start === null || end === undefined || Math.abs(end - start) < 50) {
      return;
    }
    this.step(end < start ? 1 : -1);
  }

  private load(id: number): void {
    this.listing?.unsubscribe();

    this.listing = this.api
      .inspectionPhotos(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (photos) => {
          this.photos.set(photos);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }

  private fetch(id: number): void {
    if (this.pictures()[id]) {
      return;
    }
    this.settle(id, 'loading');

    this.api
      .inspectionPhotoFile(this.inspectionId(), id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => this.settle(id, URL.createObjectURL(blob)),
        // One missing picture shows as a placeholder; the rest of the gallery still loads.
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
