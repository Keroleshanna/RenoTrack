import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';

import { InspectionPhotoDto, LeadDto, NOTEBOOK_TEXT_MAX } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';
import { PhotoGallery } from '../../shared/photos/photo-gallery';
import { notebookPhotos } from '../../shared/photos/photo-source';
import { PhotoUpload } from '../../shared/photos/photo-upload';
import { ActionRunner } from '../../shared/ui/action-runner';
import { ContactActions } from '../../shared/ui/contact-actions';
import { Dialog } from '../../shared/ui/dialog';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { NotebookText } from './notebook-text';

/**
 * The notebook of one customer (**D157**): write and photograph freely on site, write it up later.
 *
 * Nothing on this page has a save button. The text saves itself (`NotebookText`) and a photo is sent the
 * moment it is taken. One line above the paper always says whether that worked.
 */
@Component({
  selector: 'app-notebook-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, ContactActions, Dialog, ErrorState, PhotoGallery, PhotoUpload, Skeleton],
  providers: [ActionRunner, NotebookText],
  templateUrl: './notebook-page.html',
  styleUrl: './notebook-page.scss',
})
export class NotebookPage {
  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);
  protected readonly note = inject(NotebookText);

  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;
  protected readonly textMax = NOTEBOOK_TEXT_MAX;

  protected readonly leadId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  protected readonly photos = notebookPhotos(this.api, this.leadId);

  protected readonly lead = signal<LeadDto | null>(null);
  protected readonly photoCount = signal(0);
  protected readonly loadState = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');

  protected readonly removing = signal<InspectionPhotoDto | null>(null);
  protected readonly busy = this.actions.busy;

  /** Said early enough to finish the thought, not at the last character. */
  protected readonly remaining = computed(() => NOTEBOOK_TEXT_MAX - this.note.text().length);

  constructor() {
    guardUnsavedChanges(() => this.note.stuck());
    this.load();
  }

  protected load(): void {
    this.loadState.set('loading');

    forkJoin({ lead: this.api.lead(this.leadId), notebook: this.api.notebook(this.leadId) }).subscribe({
      next: ({ lead, notebook }) => {
        this.lead.set(lead);
        this.photoCount.set(notebook.photos.length);
        this.note.open(this.leadId, notebook);
        this.loadState.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.errors.for(error));
        this.loadState.set('error');
      },
    });
  }

  protected write(event: Event): void {
    this.note.write((event.target as HTMLTextAreaElement).value);
  }

  /** The text is left alone: only the photos are read again. */
  protected countPhotos(): void {
    this.api.notebookPhotos(this.leadId).subscribe({
      next: (photos) => this.photoCount.set(photos.length),
      error: () => undefined, // The upload has already said how it ended.
    });
  }

  protected removePhoto(): void {
    this.actions.run(this.api.removeNotebookPhoto(this.leadId, this.removing()!.id), {
      success: this.t().notebook.photoRemoved,
      close: () => this.removing.set(null),
      reload: () => this.countPhotos(),
    });
  }
}
