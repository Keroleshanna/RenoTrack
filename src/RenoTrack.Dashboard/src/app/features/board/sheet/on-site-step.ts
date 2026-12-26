import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Observable, of, switchMap } from 'rxjs';

import { INSPECTION_NOTES_MAX } from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { I18n } from '../../../core/i18n/i18n';
import { inspectionPhotos } from '../../../shared/photos/photo-source';
import { PhotoUpload } from '../../../shared/photos/photo-upload';
import { ActionRunner } from '../../../shared/ui/action-runner';
import { ConfirmButton } from '../../../shared/ui/confirm-button';
import { SheetData } from './sheet-data';

/** The Bauleitung on site: photos, a note, and the visit is done. Afterwards the quote is one press away. */
@Component({
  selector: 'app-on-site-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ConfirmButton, PhotoUpload],
  providers: [ActionRunner],
  template: `
    <div class="rt-step">
      @if (open(); as visit) {
        <app-photo-upload [source]="photos()!" [immediate]="true" [disabled]="busy()" />

        <label class="rt-field">
          <span class="rt-step__label">{{ t().leadDetail.notes }}</span>
          <textarea class="rt-textarea" rows="4" [attr.maxlength]="notesMax" [value]="note()" (input)="note.set($any($event.target).value)"></textarea>
        </label>

        <p class="rt-step__hint">
          {{ t().sheet.visitDoneHint }}
          <a class="link" [routerLink]="['/leads', visit.leadId, 'notizen']">{{ t().sheet.notebook }}</a>
        </p>

        <div class="rt-step__buttons">
          <app-confirm-button
            [label]="t().sheet.visitDone"
            [question]="t().sheet.visitDoneConfirm"
            [busy]="busy()"
            [disabled]="unsent()"
            [about]="note()"
            (confirmed)="complete()"
          />
          @if (noteChanged()) {
            <button type="button" class="rt-button rt-button--tall" [disabled]="busy()" (click)="saveNote()">
              {{ t().sheet.saveNote }}
            </button>
          }
        </div>
      } @else {
        <div class="rt-step__buttons">
          <button type="button" class="rt-button rt-button--primary rt-button--tall rt-button--wide" [disabled]="busy()" (click)="write()">
            {{ busy() ? t().sheet.working : t().sheet.writeQuote }}
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    .link {
      color: var(--rt-ink);
      font-weight: 700;
    }
  `,
})
export class OnSiteStep {
  readonly data = input.required<SheetData>();
  readonly finished = output<void>();

  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly router = inject(Router);
  protected readonly t = inject(I18n).t;
  protected readonly notesMax = INSPECTION_NOTES_MAX;
  private readonly upload = viewChild(PhotoUpload);

  protected readonly open = computed(() => {
    const { visit } = this.data();
    return visit && !visit.completedAt ? visit : null;
  });
  protected readonly photos = computed(() => {
    const visit = this.open();
    return visit ? inspectionPhotos(this.api, visit.id) : null;
  });

  protected readonly busy = computed(() => this.actions.busy() || !!this.upload()?.progress());
  /** Photos still waiting to be sent. Once the visit is done they could not be added any more (BR-10). */
  protected readonly unsent = computed(() => (this.upload()?.pending().length ?? 0) > 0);

  private readonly stored = linkedSignal(() => this.open()?.notes ?? '');
  protected readonly note = linkedSignal(() => this.open()?.notes ?? '');
  protected readonly noteChanged = computed(() => this.note().trim() !== this.stored().trim());

  protected saveNote(): void {
    const sent = this.note();
    this.actions.run(this.storeNote(sent), {
      success: this.t().inspectionDetail.notesSaved,
      done: () => this.stored.set(sent),
      conflict: this.t().inspectionDetail.conflictReloaded,
    });
  }

  /** A note still in the field is saved first: afterwards it could not be saved at all (BR-10). */
  protected complete(): void {
    const visit = this.open()!;
    const note: Observable<unknown> = this.noteChanged() ? this.storeNote(this.note()) : of(null);

    this.actions.run(note.pipe(switchMap(() => this.api.completeInspection(visit.id))), {
      success: this.t().inspectionDetail.completed,
      close: () => this.finished.emit(),
      conflict: this.t().inspectionDetail.conflictReloaded,
    });
  }

  protected write(): void {
    const { lead, visit } = this.data();
    this.actions.run(this.api.createAngebot(lead.id, visit?.id ?? null), {
      success: this.t().leadDetail.angebotCreated,
      done: ({ id }) => void this.router.navigate(['/angebote', id]),
      refused: (error) => {
        if (error.kind === 'conflict') {
          this.finished.emit();
        }
        return false;
      },
    });
  }

  private storeNote(text: string) {
    return this.api.updateInspectionNotes(this.open()!.id, text.trim() || null);
  }
}
