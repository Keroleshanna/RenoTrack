import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  model,
  untracked,
  viewChild,
} from '@angular/core';

import { InspectionPhotoDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { PhotoPictures } from './photo-pictures';

/**
 * One photo at full size on the whole screen, paged with the arrows, the keyboard or a swipe. Only what
 * is looked at is fetched, together with its two neighbours.
 */
@Component({
  selector: 'app-photo-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  template: `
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

          @if (pictures.urlOf(photo.id); as url) {
            <img
              class="viewer__image"
              [src]="url"
              [alt]="photo.caption ?? ''"
              (error)="pictures.broken(photo.id)"
            />
          } @else if (!pictures.failed(photo.id)) {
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
export class PhotoViewer {
  private readonly api = inject(RenoTrackApi);
  protected readonly i18n = inject(I18n);

  readonly inspectionId = input.required<number>();
  readonly photos = input.required<readonly InspectionPhotoDto[]>();
  /** Which photo is shown; null closes the viewer. */
  readonly index = model.required<number | null>();

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly pictures = new PhotoPictures((id) => this.api.inspectionPhotoFile(this.inspectionId(), id));

  protected readonly current = computed(() => {
    const i = this.index();
    return i === null ? null : (this.photos()[i] ?? null);
  });

  private readonly viewer = viewChild<ElementRef<HTMLElement>>('viewer');
  private readonly returnFocus = document.activeElement as HTMLElement | null;
  private touchX: number | null = null;

  constructor() {
    // Focus moves into the viewer when it opens, so the arrow keys work at once.
    effect(() => {
      this.viewer()?.nativeElement.focus();
    });

    // The one in the viewer and its neighbours, so paging does not wait at every step.
    effect(() => {
      const index = this.index();
      const photos = this.photos();
      if (index !== null && photos.length) {
        const near = [0, 1, -1].map((step) => photos[(index + step + photos.length) % photos.length]);
        untracked(() => near.forEach((photo) => this.pictures.fetch(photo.id)));
      }
    });

    inject(DestroyRef).onDestroy(() => this.returnFocus?.focus());
  }

  protected close(): void {
    this.index.set(null);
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
}
