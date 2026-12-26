import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LeadTimelineEntryDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';

/** Entries shown before the rest is asked for. */
const COLLAPSED = 6;

/**
 * What happened to an enquiry and to everything that grew out of it (Wireframe C1's activity timeline,
 * D133): visits, quotes, the project and its invoices, newest first, with who did it.
 *
 * Which events are here is the server's decision. An Inspector's timeline has no invoices and no
 * reasons typed by the office.
 */
@Component({
  selector: 'app-lead-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, ErrorState, Skeleton],
  template: `
    <header class="rt-panel__head">
      <div>
        <h2 class="rt-subtitle">{{ t().timeline.heading }}</h2>
        <p class="rt-panel__sub">{{ t().timeline.hint }}</p>
      </div>
    </header>

    @if (error(); as message) {
      <app-error-state [body]="message" (retry)="load()" />
    } @else if (entries(); as all) {
      <ol class="events">
        @for (entry of shown(); track entry.id) {
          <li class="event">
            <p class="event__title">
              {{ label(entry.action) }}
              @if (entry.reference) {
                @if (entry.entityType === 'Angebot') {
                  <a [routerLink]="['/angebote', entry.entityId]">{{ entry.reference }}</a>
                } @else {
                  {{ entry.reference }}
                }
              }
              @if (entry.entityType === 'Project') {
                <a [routerLink]="['/projekte', entry.entityId]">{{ t().timeline.openProject }}</a>
              }
            </p>
            @if (entry.visitMovedFrom && entry.visitMovedTo) {
              <p class="event__note">
                <span class="rt-when">{{ entry.visitMovedFrom | date: t().formats.dateTime : undefined : locale() }}</span> →
                {{ entry.visitMovedTo | date: t().formats.dateTime : undefined : locale() }}
              </p>
            }
            @if (entry.note) {
              <p class="event__note">„{{ entry.note }}“</p>
            }
            <p class="rt-caption">
              <span class="rt-when">{{ entry.at | date: t().formats.dateTime : undefined : locale() }}</span> ·
              {{ actor(entry) }}
            </p>
          </li>
        } @empty {
          <li class="rt-caption">{{ t().timeline.empty }}</li>
        }
      </ol>
      @if (all.length > shown().length) {
        <button type="button" class="rt-button" (click)="expanded.set(true)">
          {{ i18n.format(t().timeline.showAll, all.length) }}
        </button>
      }
    } @else {
      <app-skeleton [lineCount]="4" />
    }
  `,
  styles: `
    .events {
      margin: 0 0 var(--rt-space-3);
      padding: 0;
      list-style: none;
    }
    .event {
      position: relative;
      padding: 0 0 var(--rt-space-4) var(--rt-space-5);
      border-left: 2px solid var(--rt-line);
    }
    .event:last-child {
      padding-bottom: 0;
    }
    .event::before {
      content: '';
      position: absolute;
      top: 5px;
      left: -6px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--rt-team);
    }
    .event p {
      margin: 0;
    }
    .event__title {
      font-size: 15px;
      font-weight: 650;
    }
    .event__title a {
      color: var(--rt-road);
    }
    .event .event__note {
      margin: 2px 0;
      font-size: 15px;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
  `,
})
export class LeadTimeline {
  readonly leadId = input.required<number>();
  /** Read again whenever this changes: the page's own record was. */
  readonly refresh = input<unknown>();

  private readonly api = inject(RenoTrackApi);
  private readonly errors = inject(ErrorMessages);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly entries = signal<readonly LeadTimelineEntryDto[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly expanded = signal(false);
  protected readonly shown = computed(() => {
    const entries = this.entries() ?? [];
    return this.expanded() ? entries : entries.slice(0, COLLAPSED);
  });

  constructor() {
    effect(() => {
      this.leadId();
      this.refresh();
      untracked(() => this.load());
    });
  }

  protected load(): void {
    this.api.leadTimeline(this.leadId()).subscribe({
      next: (entries) => {
        this.entries.set(entries);
        this.error.set(null);
      },
      error: (error: unknown) => this.error.set(this.errors.for(error)),
    });
  }

  /** An action this build does not know yet is still an event; it is named as a change, not hidden. */
  protected label(action: string): string {
    const labels: Readonly<Record<string, string>> = this.t().timeline.actions;
    return labels[action] ?? this.t().timeline.unknown;
  }

  protected actor(entry: LeadTimelineEntryDto): string {
    const t = this.t().timeline;
    if (entry.actorName) {
      return entry.actorName;
    }
    return entry.action.startsWith('AngebotCustomer') ? t.customer : t.system;
  }
}
