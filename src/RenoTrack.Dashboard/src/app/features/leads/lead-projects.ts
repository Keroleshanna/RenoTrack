import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';

import { ProjectDetailDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { ErrorState, Skeleton } from '../../shared/ui/state-panels';
import { StatusChip } from '../../shared/ui/status-chip';

/** What an enquiry became: its project and how far that has been invoiced (D139). */
@Component({
  selector: 'app-lead-projects',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, RouterLink, ErrorState, Skeleton, StatusChip],
  template: `
    <header class="rt-panel__head">
      <h2 class="rt-subtitle">{{ t().leadDetail.projects }}</h2>
    </header>

    @if (error(); as message) {
      <app-error-state [body]="message" (retry)="load()" />
    } @else if (projects(); as all) {
      @for (project of all; track project.id) {
        <a class="project" [routerLink]="['/projekte', project.id]">
          <span class="project__name">{{ project.angebotNumber }}</span>
          <app-status-chip kind="project" [value]="project.status" />
          <span>
            <span class="rt-caption">{{ t().projectDetail.agreed }}</span>
            {{ project.agreedTotal | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
          </span>
          <span>
            <span class="rt-caption">{{ t().projectDetail.remaining }}</span>
            {{ project.remaining | currency: 'EUR' : 'symbol' : '1.2-2' : locale() }}
          </span>
        </a>
      } @empty {
        <p class="rt-caption">{{ t().leadDetail.noProjects }}</p>
      }
    } @else {
      <app-skeleton [lineCount]="2" />
    }
  `,
  styles: `
    .project {
      display: grid;
      grid-template-columns: 1fr auto auto auto;
      align-items: center;
      gap: var(--rt-space-2) var(--rt-space-5);
      padding: var(--rt-space-3) var(--rt-space-2);
      border-radius: var(--rt-radius-sm);
      color: inherit;
      font-size: 13.5px;
      font-variant-numeric: tabular-nums;
      text-decoration: none;
    }
    .project:hover {
      background: var(--rt-surface-sunken);
    }
    .project__name {
      color: var(--rt-brand);
      font-weight: 650;
    }
    .project .rt-caption {
      display: block;
    }
    @media (max-width: 599px) {
      .project {
        grid-template-columns: 1fr auto;
      }
    }
  `,
})
export class LeadProjects implements OnInit {
  readonly leadId = input.required<number>();

  private readonly api = inject(RenoTrackApi);
  private readonly errors = inject(ErrorMessages);
  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly locale = this.i18n.locale;

  protected readonly projects = signal<readonly ProjectDetailDto[] | null>(null);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.error.set(null);
    this.api
      .projects({ leadId: this.leadId() })
      // The remaining amount is the detail's figure (BR-3), and an enquiry has one project, rarely two.
      .pipe(switchMap(({ items }) => (items.length ? forkJoin(items.map(({ id }) => this.api.project(id))) : of([]))))
      .subscribe({
        next: (projects) => this.projects.set(projects),
        error: (error: unknown) => this.error.set(this.errors.for(error)),
      });
  }
}
