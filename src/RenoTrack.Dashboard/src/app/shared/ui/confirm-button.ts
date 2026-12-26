import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';

import { I18n } from '../../core/i18n/i18n';

/** A double click must not be able to confirm. */
export const CONFIRM_DELAY_MS = 400;

/**
 * The main button of a sheet, which asks in place (D162).
 *
 * The first press turns it green and says exactly what will happen; the second one does it. That keeps
 * D83, a consequence outside the screen is confirmed first, without a second dialog on top of the first.
 * Nothing can be undone afterwards, and nothing here claims so.
 */
@Component({
  selector: 'app-confirm-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.armed]': 'armed()' },
  template: `
    <div class="row">
      <button
        type="button"
        [class]="'main main--' + look()"
        [class.main--armed]="armed()"
        [disabled]="disabled() || busy()"
        (click)="press()"
      >
        {{ busy() ? t().sheet.working : armed() ? question() : label() }}
      </button>
      @if (armed() && !busy()) {
        <button type="button" class="no" (click)="armed.set(false)">{{ t().sheet.no }}</button>
      }
    </div>
    <span class="rt-visually-hidden" aria-live="polite">{{ armed() ? question() : '' }}</span>
  `,
  styles: `
    :host {
      display: block;
      flex: 1 1 260px;
      min-width: 0;
    }
    .row {
      display: flex;
      gap: 10px;
    }
    .main,
    .no {
      min-height: var(--confirm-height, 68px);
      padding: 8px 26px;
      border: 0;
      border-radius: 34px;
      color: var(--rt-ink);
      font: inherit;
      font-size: var(--confirm-size, 21px);
      font-weight: 800;
      line-height: 1.2;
      cursor: pointer;
    }
    .main {
      flex: 1;
      min-width: 0;
      background: var(--rt-yours);
      overflow-wrap: anywhere;
    }
    .main:hover {
      background: var(--rt-yours-strong);
    }
    /* As important as the main button, but not pushed: the customer's No beside the Yes. */
    .main--plain {
      background: var(--rt-ground);
    }
    .main--plain:hover {
      background: var(--rt-day);
    }
    .main--armed,
    .main--armed:hover {
      background: var(--rt-road);
      color: var(--rt-on-dark);
    }
    .main:disabled {
      background: var(--rt-ground);
      color: var(--rt-ink-off);
      cursor: default;
    }
    .no {
      flex: none;
      background: var(--rt-ground);
    }
    .no:hover {
      background: var(--rt-day);
    }
    @media (max-width: 599px) {
      .main,
      .no {
        min-height: 62px;
        padding-inline: 20px;
        font-size: 19px;
      }
    }
  `,
})
export class ConfirmButton {
  readonly label = input.required<string>();
  /** The exact consequence, for example "Ja, 6.247,50 € an Keller senden". */
  readonly question = input.required<string>();
  readonly look = input<'main' | 'plain'>('main');
  readonly disabled = input(false);
  readonly busy = input(false);
  /** Whatever the question is about. When it changes, the question has to be asked again. */
  readonly about = input<unknown>(null);
  readonly confirmed = output<void>();

  protected readonly t = inject(I18n).t;
  protected readonly armed = signal(false);
  private armedAt = 0;

  constructor() {
    effect(() => {
      this.about();
      this.question();
      this.disabled();
      untracked(() => this.armed.set(false));
    });
  }

  protected press(): void {
    if (!this.armed()) {
      this.armed.set(true);
      this.armedAt = performance.now();
    } else if (performance.now() - this.armedAt >= CONFIRM_DELAY_MS) {
      this.confirmed.emit();
    }
  }
}
