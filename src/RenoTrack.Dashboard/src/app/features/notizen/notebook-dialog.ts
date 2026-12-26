import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { concatMap, from, last } from 'rxjs';

import { LeadNotebookDto, NOTEBOOK_TAKEOVER_MAX } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { PhotoPictures } from '../../shared/photos/photo-pictures';
import { ActionRunner } from '../../shared/ui/action-runner';
import { Dialog } from '../../shared/ui/dialog';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';

/**
 * The notebook beside the work that is written from it (**D157**): read-only next to a quote, and on an
 * open visit with its text and chosen photos to take over.
 *
 * Photos are copied by the server. Text is only handed to the page, which puts it into the notes field:
 * what someone scribbled on site is a beginning, not the finished record.
 */
@Component({
  selector: 'app-notebook-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dialog, ErrorState, Skeleton],
  providers: [ActionRunner],
  template: `
    <app-dialog
      [open]="open()"
      [heading]="t().notebook.label"
      [description]="inspectionId() ? t().notebook.takeOverHint : ''"
      [confirmDiscard]="false"
      (closed)="closed.emit()"
    >
      @if (error(); as message) {
        <app-error-state [body]="message" (retry)="load()" />
      } @else if (notebook(); as notebook) {
        @if (!notebook.text && !notebook.photos.length) {
          <p class="rt-caption">{{ t().notebook.empty }}</p>
        }

        @if (notebook.text) {
          <p class="text">{{ notebook.text }}</p>
          @if (inspectionId()) {
            <button type="button" class="rt-button" (click)="textTaken.emit(notebook.text)">
              {{ t().notebook.takeText }}
            </button>
          }
        }

        @if (notebook.photos.length) {
          <ul class="photos" role="list">
            @for (photo of notebook.photos; track photo.id; let i = $index) {
              <li>
                <span class="photo" [class.photo--chosen]="chosen().has(photo.id)">
                  @if (pictures.urlOf(photo.id); as url) {
                    <img [src]="url" [alt]="photo.caption ?? ''" (error)="pictures.broken(photo.id)" />
                  }
                  @if (inspectionId()) {
                    <input
                      type="checkbox"
                      [checked]="chosen().has(photo.id)"
                      [attr.aria-label]="i18n.format(t().notebook.choosePhoto, i + 1)"
                      (change)="toggle(photo.id)"
                    />
                  }
                </span>
              </li>
            }
          </ul>
        }
      } @else if (open()) {
        <app-skeleton [lineCount]="5" />
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="closed.emit()">{{ t().actions.close }}</button>
        @if (inspectionId() && notebook()?.photos?.length) {
          <button type="button" class="rt-button" [disabled]="busy()" (click)="toggleAll()">
            {{ allChosen() ? t().notebook.chooseNone : t().notebook.chooseAll }}
          </button>
          <button
            type="button"
            class="rt-button rt-button--primary"
            [disabled]="busy() || !chosen().size"
            (click)="takePhotos()"
          >
            {{ i18n.format(t().notebook.takePhotos, chosen().size) }}
          </button>
        }
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .text {
      max-height: 40vh;
      margin: 0 0 var(--rt-space-3);
      padding: var(--rt-space-4);
      overflow: auto;
      background: #fffdf6;
      border-left: 4px solid var(--rt-accent);
      border-radius: var(--rt-radius-sm);
      line-height: 1.6;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
    .photos {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
      gap: var(--rt-space-2);
      margin: var(--rt-space-4) 0 0;
      padding: 0;
      list-style: none;
    }
    .photo {
      position: relative;
      display: block;
      aspect-ratio: 1;
      overflow: hidden;
      background: var(--rt-surface-sunken);
      border: 2px solid transparent;
      border-radius: var(--rt-radius-md);
    }
    .photo:focus-within,
    .photo--chosen {
      border-color: var(--rt-accent);
    }
    .photo--chosen::after {
      content: '✓';
      position: absolute;
      top: 6px;
      left: 6px;
      width: 26px;
      height: 26px;
      border-radius: var(--rt-radius-pill);
      background: var(--rt-accent);
      color: var(--rt-on-accent);
      font-weight: 700;
      line-height: 26px;
      text-align: center;
      pointer-events: none;
    }
    .photo img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .photo input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      opacity: 0;
      cursor: pointer;
    }
  `,
})
export class NotebookDialog {
  private readonly api = inject(RenoTrackApi);
  private readonly actions = inject(ActionRunner);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);

  readonly open = input.required<boolean>();
  readonly leadId = input.required<number>();
  /** The open visit to take things over into. Null only shows the notebook. */
  readonly inspectionId = input<number | null>(null);

  readonly closed = output<void>();
  readonly textTaken = output<string>();
  readonly photosTaken = output<void>();

  protected readonly t = this.i18n.t;
  protected readonly busy = this.actions.busy;
  protected readonly notebook = signal<LeadNotebookDto | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly chosen = signal<ReadonlySet<number>>(new Set());
  protected readonly allChosen = computed(() => this.chosen().size === this.notebook()?.photos.length);
  protected readonly pictures = new PhotoPictures((id) => this.api.notebookPhoto(this.leadId(), id, 'thumbnail'));

  constructor() {
    // Read again each time it is opened: the notebook may have been written in meanwhile.
    effect(() => {
      if (this.open()) {
        untracked(() => this.load());
      }
    });
  }

  protected load(): void {
    this.error.set(null);
    this.chosen.set(new Set());

    this.api.notebook(this.leadId()).subscribe({
      next: (notebook) => {
        this.notebook.set(notebook);
        notebook.photos.forEach(({ id }) => this.pictures.fetch(id));
      },
      error: (error: unknown) => this.error.set(this.errors.for(error)),
    });
  }

  protected toggle(id: number): void {
    const chosen = new Set(this.chosen());
    if (!chosen.delete(id)) {
      chosen.add(id);
    }
    this.chosen.set(chosen);
  }

  protected toggleAll(): void {
    this.chosen.set(new Set(this.allChosen() ? [] : this.notebook()!.photos.map(({ id }) => id)));
  }

  protected takePhotos(): void {
    const ids = [...this.chosen()];
    const batches = Array.from({ length: Math.ceil(ids.length / NOTEBOOK_TAKEOVER_MAX) }, (_, n) =>
      ids.slice(n * NOTEBOOK_TAKEOVER_MAX, (n + 1) * NOTEBOOK_TAKEOVER_MAX),
    );

    this.actions.run(
      from(batches).pipe(concatMap((batch) => this.api.addPhotosFromNotebook(this.inspectionId()!, batch)), last()),
      {
        success: this.i18n.format(this.t().notebook.photosTaken, ids.length),
        close: () => this.closed.emit(),
        reload: () => this.photosTaken.emit(),
      },
    );
  }
}
