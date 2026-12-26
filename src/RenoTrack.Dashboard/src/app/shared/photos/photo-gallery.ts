import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';

import { InspectionPhotoDto } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';
import { PhotoPictures } from './photo-pictures';
import { PhotoSource } from './photo-source';
import { PhotoViewer } from './photo-viewer';

/**
 * The photos of one visit or one notebook: a grid of thumbnails, and a full-screen viewer behind each of them.
 *
 * **The grid loads thumbnails, each once and when it is about to be seen** (D144). A visit easily has
 * forty photos, and fetching all of them at full size on opening the page is what made this screen
 * unusable on a phone (review finding H11). The list is re-read whenever `photoCount` changes; pictures
 * already here stay.
 */
@Component({
  selector: 'app-photo-gallery',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PhotoViewer],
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
              <li class="tile" [attr.data-photo]="photo.id" #tile>
                <button
                  type="button"
                  class="thumb"
                  [attr.aria-label]="i18n.format(t().inspectionDetail.gallery.open, i + 1)"
                  (click)="open(i)"
                >
                  @if (thumbnails.urlOf(photo.id); as url) {
                    <img [src]="url" alt="" (error)="thumbnails.broken(photo.id)" />
                  } @else if (thumbnails.failed(photo.id)) {
                    <span class="thumb__missing" aria-hidden="true">?</span>
                  }
                </button>
                @if (removable()) {
                  <button
                    type="button"
                    class="tile__remove"
                    [attr.aria-label]="i18n.format(t().inspectionDetail.gallery.remove, i + 1)"
                    (click)="removed.emit(photo)"
                  >
                    ✕
                  </button>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="rt-caption rt-muted">{{ t().inspectionDetail.gallery.none }}</p>
        }
      }
    }

    @if (index() !== null) {
      <app-photo-viewer [source]="source()" [photos]="photos()" [(index)]="index" />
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
    .tile {
      position: relative;
    }
    .tile__remove {
      position: absolute;
      top: 4px;
      right: 4px;
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border: 0;
      border-radius: var(--rt-radius-pill);
      background: rgb(18 34 58 / 78%);
      color: #fff;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    .tile__remove:focus-visible {
      outline: 2px solid var(--rt-accent);
      outline-offset: 2px;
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
  `,
})
export class PhotoGallery {
  protected readonly i18n = inject(I18n);

  readonly source = input.required<PhotoSource>();
  /** Offers to remove each photo. Asking first, and doing it, is the page's part. */
  readonly removable = input(false);
  readonly removed = output<InspectionPhotoDto>();

  /** The count the page already knows; a change means a photo was added, so the list reloads. */
  readonly photoCount = input.required<number>();

  protected readonly t = this.i18n.t;

  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly photos = signal<readonly InspectionPhotoDto[]>([]);
  protected readonly index = signal<number | null>(null);

  protected readonly placeholders = computed(() =>
    Array.from({ length: Math.min(this.photoCount(), 8) }, (_, n) => n),
  );

  protected readonly thumbnails = new PhotoPictures((id) => this.source().thumbnail(id));
  private readonly tiles = viewChildren<ElementRef<HTMLElement>>('tile');
  private readonly destroyRef = inject(DestroyRef);
  private listing: Subscription | null = null;

  constructor() {
    effect(() => {
      const source = this.source();
      this.photoCount();
      untracked(() => this.load(source));
    });

    // A tile asks for its picture shortly before it scrolls into view.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            observer.unobserve(entry.target);
            this.thumbnails.fetch(Number((entry.target as HTMLElement).dataset['photo']));
          }
        }
      },
      { rootMargin: '300px' },
    );
    effect(() => this.tiles().forEach((tile) => observer.observe(tile.nativeElement)));

    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  protected open(i: number): void {
    this.index.set(i);
  }

  private load(source: PhotoSource): void {
    this.listing?.unsubscribe();

    this.listing = source
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (photos) => {
          this.photos.set(photos);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }
}
