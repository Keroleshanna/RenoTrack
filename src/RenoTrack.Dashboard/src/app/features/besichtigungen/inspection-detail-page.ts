import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, firstValueFrom, of, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ApiError } from '../../core/api/api-error';
import { ErrorMessages } from '../../core/api/error-messages';
import { InspectionDetailDto, UserSummaryDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { DraftStore } from '../../core/forms/draft-store';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';
import { UnreadablePhotoError, preparePhoto } from '../../core/media/prepare-photo';
import { ContactActions } from '../../shared/ui/contact-actions';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { InspectionCapabilities, inspectionCapabilitiesFor } from './inspection-capabilities';
import { PhotoGallery } from './photo-gallery';

interface PendingPhoto {
  readonly file: File;
  /** An object URL of the original, so the user sees what is about to be sent. */
  readonly preview: string;
  caption: string;
}

/**
 * Wireframe **C3** — the on-site screen, and the one screen in this application that is genuinely
 * mobile-first (SRS §2.4 calls it out for this screen and no other).
 *
 * ## Why this screen had to exist for the rest to work
 *
 * Completing a site visit is what moves a Lead to `InspectionDone`, and `InspectionDone` is FR-4.1's
 * precondition for writing a quote. Without it the Angebot builder is unreachable through the
 * Dashboard: an Inspector could see their appointments and never turn one into work.
 *
 * ## Everything here is irreversible in one direction
 *
 * BR-10 makes a completed Inspection immutable — no later photo, no corrected note. So completion is
 * confirmed before it runs, and once it has run every control disappears rather than being offered
 * and refused.
 *
 * ## Photos are uploaded here and shown in the gallery below the count
 *
 * The pictures come from `GET /api/v1/inspections/{id}/photos` and are fetched one by one with
 * the session token (`PhotoGallery`), so the office can page through what was photographed on
 * site. The gallery reloads whenever the count changes, so a fresh upload appears at once.
 *
 * ## Notes typed here are never overwritten by a re-read
 *
 * Every write on this page re-reads the visit (D81), and an upload in the middle of writing notes used
 * to put the server's old text back into the field (review finding C2). A re-read now leaves a field
 * alone that the user has changed, and what they typed is also kept as a draft until it is saved.
 */
@Component({
  selector: 'app-inspection-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, ReactiveFormsModule, RouterLink, ContactActions, Dialog, ErrorState, PhotoGallery, Skeleton],
  templateUrl: './inspection-detail-page.html',
  styleUrl: './inspection-detail-page.scss',
})
export class InspectionDetailPage {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  private readonly notifier = inject(Notifier);
  private readonly errorMessages = inject(ErrorMessages);
  private readonly drafts = inject(DraftStore);
  private readonly route = inject(ActivatedRoute);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly id = Number(this.route.snapshot.paramMap.get('id'));

  protected readonly inspection = signal<InspectionDetailDto | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);

  protected readonly confirmingComplete = signal(false);
  protected readonly reassignOpen = signal(false);

  /** Candidates for reassignment. Only fetched for an Admin, who is the only role that may. */
  protected readonly inspectors = signal<readonly UserSummaryDto[]>([]);

  protected readonly reassignForm = new FormGroup({
    inspectorId: new FormControl<number | null>(null, { validators: [Validators.required] }),
  });

  protected readonly reopenOpen = signal(false);

  protected readonly rescheduleOpen = signal(false);
  protected readonly rescheduleUnchanged = signal(false);

  protected readonly rescheduleForm = new FormGroup({
    scheduledAt: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  /** Photos chosen for upload, held until the user confirms — never uploaded on selection. */
  protected readonly pendingPhotos = signal<readonly PendingPhoto[]>([]);

  /** Progress while a batch is in flight, e.g. "3 of 5". Null when nothing is uploading. */
  protected readonly uploadProgress = signal<string | null>(null);

  protected readonly pendingLabel = computed(() =>
    this.i18n.format(this.t().inspectionDetail.photosSelected, this.pendingPhotos().length),
  );

  protected readonly notesForm = new FormGroup({
    notes: new FormControl('', { nonNullable: true }),
  });

  protected readonly capabilities = computed<InspectionCapabilities>(() => {
    const inspection = this.inspection();

    // No role until the visit is loaded: nothing is offered on a record nobody has read yet.
    return inspection
      ? inspectionCapabilitiesFor(this.auth.role(), inspection.completedAt, inspection.leadStatus)
      : inspectionCapabilitiesFor(null, null, 'New');
  });

  /** Set when unsaved text from an earlier visit to this page was put back into the field. */
  protected readonly draftRestored = signal(false);

  constructor() {
    guardUnsavedChanges(() => this.notesForm.dirty || this.pendingPhotos().length > 0);

    this.notesForm.controls.notes.valueChanges.pipe(takeUntilDestroyed()).subscribe((text) => {
      if (this.notesForm.dirty) {
        this.drafts.write(this.draftName, text);
      }
    });
    inject(DestroyRef).onDestroy(() => this.forgetPhotos(this.pendingPhotos()));

    this.load();
  }

  private get draftName(): string {
    return `inspection-notes.${this.id}`;
  }

  /** Takes over what the server holds, except where the user has typed something else. */
  private show(inspection: InspectionDetailDto): void {
    this.inspection.set(inspection);

    if (!this.notesForm.dirty) {
      this.notesForm.reset({ notes: inspection.notes ?? '' }, { emitEvent: false });
    }
  }

  private restoreDraft(): void {
    const draft = this.drafts.read(this.draftName);
    const stored = this.notesForm.getRawValue().notes;

    if (draft === null || draft === stored || !this.capabilities().canEditNotes) {
      this.drafts.clear(this.draftName);
      return;
    }
    this.notesForm.setValue({ notes: draft }, { emitEvent: false });
    this.notesForm.markAsDirty();
    this.draftRestored.set(true);
  }

  protected discardDraft(): void {
    this.notesSettled();
    this.show(this.inspection()!);
  }

  /** The text in the field is no longer unsaved: it was saved, or given up. */
  private notesSettled(): void {
    this.drafts.clear(this.draftName);
    this.draftRestored.set(false);
    this.notesForm.markAsPristine();
  }

  protected load(): void {
    this.loadState.set('loading');

    this.api.inspection(this.id).subscribe({
      next: (inspection) => {
        this.show(inspection);
        this.restoreDraft();
        this.loadState.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.messageFor(error));
        this.loadState.set('error');
      },
    });
  }

  private reload(): void {
    this.api.inspection(this.id).subscribe({
      next: (inspection) => this.show(inspection),
      error: (error: unknown) => this.notifier.error(this.messageFor(error)),
    });
  }

  protected saveNotes(): void {
    this.perform(this.storeNotes(), this.t().inspectionDetail.notesSaved, () =>
      this.notesSettled(),
    );
  }

  private storeNotes(): Observable<unknown> {
    const notes = this.notesForm.getRawValue().notes.trim();
    return this.api.updateInspectionNotes(this.id, notes.length ? notes : null);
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
    this.pendingPhotos.update((waiting) => [...waiting, ...chosen]);

    // Cleared so choosing the same file twice in a row still fires `change` — a camera capture
    // often produces the identical name each time.
    input.value = '';
  }

  protected setCaption(photo: PendingPhoto, event: Event): void {
    photo.caption = (event.target as HTMLInputElement).value;
  }

  protected dropPhoto(photo: PendingPhoto): void {
    this.forgetPhotos([photo]);
    this.pendingPhotos.update((waiting) => waiting.filter((other) => other !== photo));
  }

  private forgetPhotos(photos: readonly PendingPhoto[]): void {
    photos.forEach((photo) => URL.revokeObjectURL(photo.preview));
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
  protected async uploadPhotos(): Promise<void> {
    const photos = this.pendingPhotos();
    if (photos.length === 0 || this.busy()) {
      return;
    }

    this.busy.set(true);

    let uploaded = 0;
    let reason = '';

    for (const [index, photo] of photos.entries()) {
      this.uploadProgress.set(
        this.i18n.format(this.t().inspectionDetail.uploading, index + 1, photos.length),
      );

      try {
        const file = await preparePhoto(photo.file);
        await firstValueFrom(
          this.api.uploadInspectionPhoto(this.id, file, photo.caption.trim() || null),
        );
        uploaded++;
        this.dropPhoto(photo);
      } catch (error) {
        reason = this.uploadFailure(error);
      }
    }

    this.busy.set(false);
    this.uploadProgress.set(null);

    if (uploaded > 0) {
      this.notifier.success(this.i18n.format(this.t().inspectionDetail.photosUploaded, uploaded));
    }
    if (uploaded < photos.length) {
      const failed = photos.length - uploaded;
      this.notifier.error(
        `${this.i18n.format(this.t().inspectionDetail.photosFailed, failed)} ${reason}`,
      );
    }

    // Always, even when everything failed: the count on screen must match the server's.
    this.reload();
  }

  private uploadFailure(error: unknown): string {
    const unreadable =
      error instanceof UnreadablePhotoError ||
      (error instanceof ApiError && error.kind === 'validation');
    return unreadable ? this.t().inspectionDetail.photoFormat : this.messageFor(error);
  }

  protected reopen(): void {
    this.perform(this.api.reopenInspection(this.id), this.t().inspectionDetail.reopened, () =>
      this.reopenOpen.set(false),
    );
  }

  /**
   * Completes the visit, saving notes still in the field first: once it is complete they could no
   * longer be saved at all (BR-10).
   */
  protected complete(): void {
    const request = this.notesForm.dirty
      ? this.storeNotes().pipe(switchMap(() => this.api.completeInspection(this.id)))
      : this.api.completeInspection(this.id);

    this.perform(request, this.t().inspectionDetail.completed, () => {
      this.notesSettled();
      this.confirmingComplete.set(false);
    });
  }

  protected openReassign(): void {
    // Pre-selected with whoever currently holds it, so the list starts from the truth.
    this.reassignForm.reset({ inspectorId: this.inspection()?.inspectorId ?? null });

    if (!this.inspectors().length) {
      this.api
        .staff('Inspector')
        .pipe(catchError(() => of([])))
        .subscribe((staff) => this.inspectors.set(staff.filter((user) => user.isActive)));
    }

    this.reassignOpen.set(true);
  }

  protected reassign(): void {
    if (this.reassignForm.invalid) {
      this.reassignForm.markAllAsTouched();
      return;
    }

    this.perform(
      this.api.reassignInspection(this.id, this.reassignForm.getRawValue().inspectorId!),
      this.t().inspectionDetail.reassigned,
      () => this.reassignOpen.set(false),
    );
  }

  protected openReschedule(): void {
    this.rescheduleForm.reset({ scheduledAt: toInputValue(this.inspection()!.scheduledAt) });
    this.rescheduleUnchanged.set(false);
    this.rescheduleOpen.set(true);
  }

  /**
   * Moves the visit (D121). The time is sent as the control produced it, a local wall-clock time, and
   * the appointment this screen showed goes along unchanged. A 409 means the visit moved on since it
   * was read, so the dialog closes and the current state is loaded before the Admin decides again.
   */
  protected reschedule(): void {
    const shown = this.inspection()!.scheduledAt;
    const { scheduledAt } = this.rescheduleForm.getRawValue();

    this.rescheduleUnchanged.set(scheduledAt === toInputValue(shown));
    if (this.rescheduleForm.invalid || this.rescheduleUnchanged()) {
      this.rescheduleForm.markAllAsTouched();
      return;
    }

    this.busy.set(true);

    this.api.rescheduleInspection(this.id, scheduledAt, shown).subscribe({
      next: () => {
        this.busy.set(false);
        this.rescheduleOpen.set(false);
        this.notifier.success(this.t().inspectionDetail.rescheduled);
        this.reload();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.rescheduleOpen.set(false);

        if (error instanceof ApiError && error.kind === 'conflict') {
          this.notifier.error(this.t().inspectionDetail.conflictReloaded);
          this.reload();
          return;
        }
        this.notifier.error(this.messageFor(error));
      },
    });
  }

  private perform(
    request: Observable<unknown>,
    successMessage: string,
    onSuccess?: () => void,
  ): void {
    this.busy.set(true);

    request.subscribe({
      next: () => {
        this.busy.set(false);
        onSuccess?.();
        this.notifier.success(successMessage);
        this.reload();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.notifier.error(this.messageFor(error));
      },
    });
  }

  private messageFor(error: unknown): string {
    return this.errorMessages.for(error);
  }
}

/** `yyyy-MM-ddTHH:mm`, cut from the text: an appointment has no zone, so nothing may convert it. */
function toInputValue(scheduledAt: string): string {
  return scheduledAt.slice(0, 16);
}
