import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

import { I18n } from '../../core/i18n/i18n';
import { generateTemporaryPassword } from './staff-passwords';

/**
 * The temporary password an Admin passes on: readable, because it has to be, and generated rather than
 * thought up. The dialog around it forgets the value when it closes.
 */
@Component({
  selector: 'app-temporary-password-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <div class="rt-field">
      <label class="rt-field__label" [attr.for]="fieldId()">{{ t().users.temporaryPassword }}</label>
      <div class="password">
        <input
          [id]="fieldId()"
          type="text"
          class="rt-input password__value"
          [formControl]="control()"
          autocomplete="off"
          spellcheck="false"
          [attr.aria-describedby]="fieldId() + '-hint'"
        />
        <button type="button" class="rt-button rt-button--small" (click)="regenerate()">
          {{ t().users.generate }}
        </button>
      </div>
      <span [id]="fieldId() + '-hint'" class="rt-caption">{{ t().users.policy }} {{ t().users.passwordHandover }}</span>
    </div>
  `,
  styles: `
    .password {
      display: flex;
      gap: var(--rt-space-2);
      align-items: center;
    }
    .password__value {
      flex: 1;
      min-width: 0;
      font-family: var(--rt-font-mono, ui-monospace, monospace);
      letter-spacing: 0.04em;
    }
  `,
})
export class TemporaryPasswordField {
  readonly fieldId = input.required<string>();
  readonly control = input.required<FormControl<string>>();

  protected readonly t = inject(I18n).t;

  protected regenerate(): void {
    this.control().setValue(generateTemporaryPassword());
  }
}
