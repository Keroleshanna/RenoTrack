import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, of, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { ErrorMessages } from '../../core/api/error-messages';
import { INSPECTION_NOTES_MAX, InspectionDetailDto, UserSummaryDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { Auth } from '../../core/auth/auth';
import { DraftStore } from '../../core/forms/draft-store';
import { isPast } from '../../core/format/calendar';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';
import { PhotoGallery } from '../../shared/photos/photo-gallery';
import { inspectionPhotos } from '../../shared/photos/photo-source';
import { PhotoUpload } from '../../shared/photos/photo-upload';
import { ActionRunner } from '../../shared/ui/action-runner';
import { ContactActions } from '../../shared/ui/contact-actions';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { NotebookDialog } from '../notizen/notebook-dialog';
import { InspectionCapabilities, inspectionCapabilitiesFor } from './inspection-capabilities';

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
  imports: [DatePipe, ReactiveFormsModule, RouterLink, ContactActions, Dialog, ErrorState, NotebookDialog, PhotoGallery, PhotoUpload, Skeleton],
  providers: [ActionRunner],
  templateUrl: './inspection-detail-page.html',
  styleUrl: './inspection-detail-page.scss',
})
export class InspectionDetailPage {
  private readonly actions = inject(ActionRunner);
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

  protected readonly photos = inspectionPhotos(this.api, this.id);

  protected readonly inspection = signal<InspectionDetailDto | null>(null);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');

  private readonly upload = viewChild(PhotoUpload);
  protected readonly busy = computed(() => this.actions.busy() || !!this.upload()?.progress());

  /** Photos chosen but not sent. Once the visit is complete they could not be added any more (BR-10). */
  protected readonly unsentPhotos = computed(() => this.upload()?.pending().length ?? 0);

  protected readonly notebookOpen = signal(false);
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
  /** Set once a time in the past has been pointed out, so the next press means it. */
  protected readonly pastConfirmed = signal(false);

  protected readonly rescheduleForm = new FormGroup({
    scheduledAt: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly notesMax = INSPECTION_NOTES_MAX;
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
    guardUnsavedChanges(() => this.notesForm.dirty);

    this.notesForm.controls.notes.valueChanges.pipe(takeUntilDestroyed()).subscribe((text) => {
      if (this.notesForm.dirty) {
        this.drafts.write(this.draftName, text);
      }
    });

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
        this.loadError.set(this.errorMessages.for(error));
        this.loadState.set('error');
      },
    });
  }

  protected reload(): void {
    this.api.inspection(this.id).subscribe({
      next: (inspection) => this.show(inspection),
      error: (error: unknown) => this.notifier.error(this.errorMessages.for(error)),
    });
  }

  protected saveNotes(): void {
    const sent = this.notesForm.getRawValue().notes;
    this.perform(this.storeNotes(), this.t().inspectionDetail.notesSaved, () => {
      // Text added while the request was on its way is still unsaved.
      if (this.notesForm.getRawValue().notes === sent) {
        this.notesSettled();
      }
    });
  }

  private storeNotes(): Observable<unknown> {
    const notes = this.notesForm.getRawValue().notes.trim();
    return this.api.updateInspectionNotes(this.id, notes.length ? notes : null);
  }

  /** Adds the notebook's text below what is already written. It is saved like anything typed here. */
  protected takeText(text: string): void {
    const written = this.notesForm.getRawValue().notes.trimEnd();
    const notes = written ? `${written}\n\n${text}` : text;

    if (notes.length > INSPECTION_NOTES_MAX) {
      this.notifier.error(this.i18n.format(this.t().notebook.textTooLong, INSPECTION_NOTES_MAX));
      return;
    }

    this.notesForm.markAsDirty();
    this.notesForm.setValue({ notes });
    this.notebookOpen.set(false);
    this.notifier.success(this.t().notebook.textTaken);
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
    this.pastConfirmed.set(false);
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

    // A slipped year is the likelier cause than a visit that really was in the past.
    if (isPast(scheduledAt) && !this.pastConfirmed()) {
      this.pastConfirmed.set(true);
      return;
    }

    this.actions.run(this.api.rescheduleInspection(this.id, scheduledAt, shown), {
      success: this.t().inspectionDetail.rescheduled,
      close: () => this.rescheduleOpen.set(false),
      reload: () => this.reload(),
      conflict: this.t().inspectionDetail.conflictReloaded,
    });
  }

  private perform(request: Observable<unknown>, success: string, close?: () => void): void {
    this.actions.run(request, { success, close, reload: () => this.reload() });
  }
}

/** `yyyy-MM-ddTHH:mm`, cut from the text: an appointment has no zone, so nothing may convert it. */
function toInputValue(scheduledAt: string): string {
  return scheduledAt.slice(0, 16);
}
