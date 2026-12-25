import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';

import { MANUAL_LEAD_SOURCES, ManualLeadSourceDto } from '../../core/api/contracts';
import { ErrorMessages } from '../../core/api/error-messages';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Dialog } from '../../shared/ui/dialog';
import { Notifier } from '../../shared/ui/notifier';

/** An enquiry that came by phone, by email or through Kleinanzeigen, typed in by the office (FR-2.1). */
@Component({
  selector: 'app-new-lead-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, Dialog],
  template: `
    <!--
      FR-2.1. The source is offered as Phone/Email/Kleinanzeigen only — the contract has no Website member, so
      a manually-entered Lead structurally cannot claim to have arrived through the contact form.
    -->
    <app-dialog
      [open]="opened()"
      [heading]="t().leadForm.createTitle"
      [description]="t().leadForm.createHint"
      (closed)="opened.set(false)"
    >
      <form [formGroup]="form">
        <div class="rt-field">
          <label class="rt-field__label" for="lead-name">{{ t().leadForm.name }}</label>
          <input id="lead-name" type="text" class="rt-input" formControlName="name" />
          @if (form.controls.name.touched && form.controls.name.invalid) {
            <span class="rt-field__error">{{ t().angebotDetail.required }}</span>
          }
        </div>

        <div class="fields">
          <div class="rt-field">
            <label class="rt-field__label" for="lead-phone">{{ t().leadForm.phone }} ({{ t().leadForm.optional }})</label>
            <input id="lead-phone" type="tel" class="rt-input" formControlName="phone" />
          </div>

          <div class="rt-field">
            <label class="rt-field__label" for="lead-email">{{ t().leadForm.email }} ({{ t().leadForm.optional }})</label>
            <input id="lead-email" type="email" class="rt-input" formControlName="email" />
            @if (form.controls.email.touched && form.controls.email.invalid) {
              <span class="rt-field__error">{{ t().leadForm.invalidEmail }}</span>
            }
          </div>
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-source">{{ t().leadForm.source }}</label>
          <select id="lead-source" class="rt-select" formControlName="source">
            @for (source of manualSources; track source) {
              <option [value]="source">{{ t().leadSource[source] }}</option>
            }
          </select>
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-address">
            {{ t().leadForm.address }} ({{ t().leadForm.optional }})
          </label>
          <input id="lead-address" type="text" class="rt-input" formControlName="address" />
        </div>

        <div class="rt-field">
          <label class="rt-field__label" for="lead-notes">
            {{ t().leadForm.notes }} ({{ t().leadForm.optional }})
          </label>
          <textarea id="lead-notes" class="rt-textarea" rows="3" formControlName="notes"></textarea>
        </div>
      </form>

      <ng-container dialogActions>
        <button type="button" class="rt-button" (click)="opened.set(false)">
          {{ t().actions.cancel }}
        </button>
        <button
          type="button"
          class="rt-button rt-button--primary"
          [disabled]="busy()"
          (click)="create()"
        >
          {{ t().actions.create }}
        </button>
      </ng-container>
    </app-dialog>
  `,
  styles: `
    .fields {
      display: grid;
      gap: var(--rt-space-4);
      grid-template-columns: 1fr 1fr;
    }
    @media (max-width: 599px) {
      .fields {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class NewLeadDialog {
  private readonly api = inject(RenoTrackApi);
  private readonly errors = inject(ErrorMessages);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);

  protected readonly t = inject(I18n).t;
  protected readonly manualSources = MANUAL_LEAD_SOURCES;
  protected readonly opened = signal(false);
  protected readonly busy = signal(false);

  protected readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    // Optional: a Kleinanzeigen enquiry often comes with a name and an appointment only.
    phone: new FormControl('', { nonNullable: true }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email],
    }),
    source: new FormControl<ManualLeadSourceDto>('Phone', { nonNullable: true }),
    address: new FormControl('', { nonNullable: true }),
    notes: new FormControl('', { nonNullable: true }),
  });

  open(): void {
    this.form.reset({
      name: '',
      phone: '',
      email: '',
      source: 'Phone',
      address: '',
      notes: '',
    });
    this.opened.set(true);
  }

  /**
   * Creates the Lead and goes straight to it.
   *
   * Navigating rather than reloading the list: an Admin who has just typed an enquiry in almost
   * always wants to schedule the visit next, and that action lives on the detail screen. The list
   * would otherwise show the new row somewhere under the current filter — or not at all, if the
   * filter excludes `New`.
   */
  protected create(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.busy.set(true);

    this.api
      .createLeadManually({
        name: value.name,
        phone: value.phone.trim() || null,
        email: value.email.trim() || null,
        source: value.source,
        // Empty boxes are absent values, not empty strings — both columns are nullable.
        address: value.address.trim() || null,
        notes: value.notes.trim() || null,
      })
      .subscribe({
        next: (lead) => {
          this.busy.set(false);
          this.opened.set(false);
          this.notifier.success(this.t().leadForm.created);
          void this.router.navigate(['/leads', lead.id]);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.error(this.errors.for(error));
        },
      });
  }
}
