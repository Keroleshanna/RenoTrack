import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, switchMap } from 'rxjs';

import { LeadDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { SearchField } from '../../shared/ui/search-field';

/** Few enough to read at a glance. More than that is what the search is for. */
const HITS = 20;

/**
 * Picks the enquiry a quote is copied to (FR-4.11).
 *
 * The enquiries are whatever this caller may read, so an Inspector only ever sees their own. One that
 * already has a live quote is not filtered out: that is the server's rule (StateMachine §2.4), and the
 * hint says so.
 */
@Component({
  selector: 'app-duplicate-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dialog, SearchField],
  template: `
    <app-dialog
      [open]="open()"
      [heading]="t().angebotDetail.duplicateTitle"
      [description]="t().angebotDetail.duplicateHint"
      [confirmDiscard]="false"
      (closed)="cancelled.emit()"
    >
      <app-search-field [label]="t().angebotDetail.duplicateSearch" [value]="term()" (searched)="ask($event)" />

      @switch (state()) {
        @case ('loading') {
          <p class="rt-caption" role="status">{{ t().states.loading }}</p>
        }
        @case ('error') {
          <p class="rt-body" role="alert">{{ t().states.errorTitle }}</p>
          <button type="button" class="rt-button rt-button--small retry" (click)="ask(term())">
            {{ t().actions.retry }}
          </button>
        }
        @default {
          @if (leads().length) {
            <fieldset class="targets">
              <legend class="rt-field__label">{{ t().angebotDetail.duplicateTarget }}</legend>
              @for (lead of leads(); track lead.id) {
                <label class="target">
                  <input
                    type="radio"
                    name="duplicate-target"
                    [value]="lead.id"
                    [checked]="chosenId() === lead.id"
                    (change)="chosenId.set(lead.id)"
                  />
                  <span>
                    <span class="target__name">{{ lead.name }}</span>
                    @if (lead.address) {
                      <span class="rt-caption">{{ lead.address }}</span>
                    }
                  </span>
                </label>
              }
            </fieldset>
            <p class="rt-caption">{{ t().angebotDetail.duplicateTargetHint }}</p>
          } @else {
            <p class="rt-body">
              {{ term() ? t().states.noResultsTitle : t().angebotDetail.noDuplicateTargets }}
            </p>
          }
        }
      }

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="cancelled.emit()">{{ t().actions.cancel }}</button>
        <button
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="busy() || chosenId() === null"
          (click)="chosen.emit(chosenId()!)"
        >
          {{ t().actions.create }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .targets {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-1);
      max-height: 40vh;
      margin: 0;
      padding: 0;
      border: 0;
      overflow-y: auto;
    }
    .target {
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      min-height: 44px;
      padding: var(--rt-space-2) var(--rt-space-3);
      border-radius: var(--rt-radius-md);
      cursor: pointer;
    }
    .target:hover,
    .target:has(:checked) {
      background: var(--rt-surface-sunken);
    }
    .target__name {
      display: block;
      font-weight: 600;
    }
    .retry {
      align-self: flex-start;
    }
  `,
})
export class DuplicateDialog {
  readonly open = input.required<boolean>();
  readonly sourceLeadId = input.required<number>();
  readonly busy = input(false);

  readonly chosen = output<number>();
  readonly cancelled = output<void>();

  protected readonly t = inject(I18n).t;
  protected readonly term = signal('');
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly leads = signal<readonly LeadDto[]>([]);
  protected readonly chosenId = signal<number | null>(null);

  private readonly asked = new Subject<string>();

  constructor() {
    const api = inject(RenoTrackApi);

    // The error is caught inside, so that one failed search does not end the stream for the next one.
    this.asked
      .pipe(
        switchMap((searchTerm) =>
          api.leads({ searchTerm: searchTerm || undefined, page: 1, pageSize: HITS }).pipe(
            // Copying a quote onto its own enquiry is never what is meant.
            map((page) => page.items.filter((lead) => lead.id !== this.sourceLeadId())),
            catchError(() => of(null)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((leads) => {
        this.leads.set(leads ?? []);
        this.state.set(leads ? 'ready' : 'error');
      });

    effect(() => {
      if (this.open()) {
        untracked(() => this.ask(''));
      }
    });
  }

  protected ask(term: string): void {
    this.term.set(term);
    // A choice that is no longer on screen must not be the one that is copied to.
    this.chosenId.set(null);
    this.state.set('loading');
    this.asked.next(term);
  }
}
