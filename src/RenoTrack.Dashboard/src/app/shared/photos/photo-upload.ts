import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { ApiError } from '../../core/api/api-error';
import { PHOTO_CAPTION_MAX } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';
import { UnreadablePhotoError, preparePhoto } from '../../core/media/prepare-photo';
import { Notifier } from '../ui/notifier';
import { PhotoSource } from './photo-source';

interface PendingPhoto {
  readonly file: File;
  /** An object URL of the original, so the user sees what is about to be sent. */
  readonly preview: string;
  caption: string;
}

/**
 * Chooses, captions and uploads the photos of a visit or a notebook.
 *
 * A photo waits here with its caption until the user sends it, or goes off at once with `immediate`.
 * Either way, whatever fails to arrive stays in the list to be sent again.
 */
@Component({
  selector: 'app-photo-upload',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="upload">
      <!--
        Two inputs, because they are two different actions on a phone. The library picker is
        multiple and carries no capture, so the OS offers the gallery; the camera one
        carries capture="environment", which is what makes a tap open the rear camera
        directly instead of a chooser. One input cannot be both — capture suppresses the
        gallery, which is exactly what someone selecting five existing photos does not want.
      -->
      <label class="rt-button upload__pick">
        {{ t().inspectionDetail.choosePhotos }}
        <input
          class="rt-visually-hidden"
          type="file"
          accept="image/*"
          multiple
          (change)="chooseFiles($event)"
        />
      </label>

      <label class="rt-button upload__pick">
        {{ t().inspectionDetail.takePhoto }}
        <input
          class="rt-visually-hidden"
          type="file"
          accept="image/*"
          capture="environment"
          (change)="chooseFiles($event)"
        />
      </label>

      @if (pending().length) {
        <p class="rt-caption upload__pending">
          {{ pendingLabel() }}
        </p>

        <ul class="pending" role="list">
          @for (photo of pending(); track photo.preview; let n = $index) {
            <li class="pending__item">
              <img class="pending__preview" [src]="photo.preview" alt="" />
              <input
                class="rt-input"
                [attr.maxlength]="captionMax"
                [value]="photo.caption"
                [attr.aria-label]="i18n.format(t().inspectionDetail.captionFor, n + 1)"
                [placeholder]="t().inspectionDetail.caption"
                (input)="setCaption(photo, $event)"
              />
              <button
                type="button"
                class="rt-button rt-button--small"
                [disabled]="disabled() || progress() !== null"
                (click)="dropPhoto(photo)"
              >
                {{ t().actions.remove }}
              </button>
            </li>
          }
        </ul>

        <button
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="disabled() || progress() !== null"
          (click)="upload()"
        >
          {{ t().inspectionDetail.addPhoto }}
        </button>
      }

      @if (progress(); as progress) {
        <p class="rt-caption upload__pending" role="status">{{ progress }}</p>
      }
    </div>
  `,
  styles: `
    .upload {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      flex-wrap: wrap;
    }
    .upload .rt-input {
      flex: 1 1 240px;
    }
    .pending {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-2);
      width: 100%;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .pending__item {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
    }
    .pending__preview {
      flex: none;
      width: 56px;
      height: 56px;
      object-fit: cover;
      border-radius: var(--rt-radius-sm);
      background: var(--rt-surface-sunken);
    }
    @media (max-width: 599px) {
      .upload .rt-button,
      .upload .rt-input {
        width: 100%;
      }
      .upload .rt-button {
        min-height: 44px;
      }
      .pending__item {
        flex-wrap: wrap;
      }
    }
  `,
})
export class PhotoUpload {
  readonly source = input.required<PhotoSource>();
  /** Sends every photo as soon as it is taken, without waiting for a caption: the notebook on site. */
  readonly immediate = input(false);
  /** Another action is running on the page. */
  readonly disabled = input(false);

  /** A batch has finished, whatever its outcome: the count on screen must match the server's. */
  readonly finished = output<void>();

  private readonly errors = inject(ErrorMessages);
  private readonly notifier = inject(Notifier);

  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly captionMax = PHOTO_CAPTION_MAX;

  /** Chosen but not yet stored. Read by the page too, because completing the visit would strand them. */
  readonly pending = signal<readonly PendingPhoto[]>([]);

  /** E.g. "3 of 5" while a batch is on its way, otherwise null. */
  readonly progress = signal<string | null>(null);

  protected readonly pendingLabel = computed(() =>
    this.i18n.format(this.t().inspectionDetail.photosSelected, this.pending().length),
  );

  constructor() {
    guardUnsavedChanges(() => this.pending().length > 0);
    inject(DestroyRef).onDestroy(() => this.pending().forEach(({ preview }) => URL.revokeObjectURL(preview)));
  }

  protected chooseFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = [...(input.files ?? [])].map((file) => ({
      file,
      preview: URL.createObjectURL(file),
      caption: '',
    }));
    // Added to what is already waiting: taking three pictures one after the other is the normal case
    // on site, and each used to replace the one before.
    this.pending.update((waiting) => [...waiting, ...chosen]);

    // Cleared so choosing the same file twice in a row still fires `change` — a camera capture
    // often produces the identical name each time.
    input.value = '';

    if (this.immediate()) {
      void this.upload();
    }
  }

  protected setCaption(photo: PendingPhoto, event: Event): void {
    photo.caption = (event.target as HTMLInputElement).value;
  }

  protected dropPhoto(photo: PendingPhoto): void {
    URL.revokeObjectURL(photo.preview);
    this.pending.update((waiting) => waiting.filter((other) => other !== photo));
  }

  /**
   * Uploads every selected photo, scaled down first (`preparePhoto`).
   *
   * **Sequential, not parallel.** The endpoint writes a file and commits a row per call; firing ten
   * at once from a phone on site invites timeouts and interleaves failures unhelpfully. One at a
   * time also makes the progress count honest.
   *
   * **Partial failure is reported as partial**, not as total success or total failure: whatever
   * uploaded stays uploaded — each call is its own transaction — so the user is told how many
   * arrived, why the others did not, and the rest stay in the list to retry.
   */
  protected async upload(): Promise<void> {
    if (this.pending().length === 0 || this.progress() !== null) {
      return;
    }

    let uploaded = 0;
    let reason = '';
    const tried = new Set<PendingPhoto>();

    // Asked again after every photo: another one may have been taken while this one was on its way.
    for (let photo = this.nextOf(tried); photo; photo = this.nextOf(tried)) {
      tried.add(photo);
      this.progress.set(
        this.i18n.format(this.t().inspectionDetail.uploading, tried.size, uploaded + this.pending().length),
      );

      try {
        const file = await preparePhoto(photo.file);
        await firstValueFrom(
          this.source().upload(file, photo.caption.trim() || null),
        );
        uploaded++;
        this.dropPhoto(photo);
      } catch (error) {
        reason = this.uploadFailure(error);
      }
    }

    this.progress.set(null);

    if (uploaded > 0) {
      this.notifier.success(this.i18n.format(this.t().inspectionDetail.photosUploaded, uploaded));
    }
    if (uploaded < tried.size) {
      const failed = tried.size - uploaded;
      this.notifier.error(
        `${this.i18n.format(this.t().inspectionDetail.photosFailed, failed)} ${reason}`,
      );
    }

    this.finished.emit();
  }

  private nextOf(tried: ReadonlySet<PendingPhoto>): PendingPhoto | undefined {
    return this.pending().find((photo) => !tried.has(photo));
  }

  private uploadFailure(error: unknown): string {
    const unreadable =
      error instanceof UnreadablePhotoError ||
      (error instanceof ApiError && error.kind === 'validation');
    return unreadable ? this.t().inspectionDetail.photoFormat : this.errors.for(error);
  }
}
