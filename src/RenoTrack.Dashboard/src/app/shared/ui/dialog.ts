import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { A11yModule } from '@angular/cdk/a11y';

import { guardUnsavedChanges } from '../../core/forms/unsaved-changes';
import { I18n } from '../../core/i18n/i18n';

/**
 * The modal every write action opens (Wireframes C2, D2, E2, E3).
 *
 * **A native `<dialog>`, not a hand-rolled overlay.** The browser gives the top layer, the backdrop,
 * `Escape`, and inert-ing of the page behind it for free; reimplementing those is exactly how an
 * internal tool ends up with a modal a keyboard user cannot leave. `cdkTrapFocus` handles the one
 * thing `showModal()` does not do on its own — cycling focus within the panel — and comes from
 * `@angular/cdk`, which is already a dependency rather than a new one (D75).
 *
 * The dialog is **presentation only**: it renders projected content and reports `close`. Whether an
 * action is allowed, what it does, and what happens when the server refuses all stay with the screen
 * that owns the workflow.
 *
 * ## `Escape` never throws typed input away
 *
 * Anything the user changed since the dialog opened makes `Escape` ask first. An explicit "cancel"
 * button does not: that is a decision, `Escape` is often a reflex. Dirtiness comes from the input
 * events of whatever is projected, so no screen has to wire it up, and a value the screen filled in
 * itself does not count.
 *
 * ## `Enter` confirms
 *
 * In a single-line field, `Enter` presses the dialog's primary button, as it would in any native form.
 *
 * ## A refused save leads to the field that refused it
 *
 * Pressing a button marks the invalid fields; the first of them then gets the focus, so nobody has to
 * look for the reason in a form longer than the screen.
 */
@Component({
  selector: 'app-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [A11yModule],
  host: { '(click)': 'onClick($event)', '(keydown.enter)': 'onEnter($event)' },
  template: `
    <dialog
      #panel
      class="dialog"
      [class.dialog--sheet]="sheet()"
      (close)="onNativeClose()"
      (cancel)="onCancel($event)"
      (input)="touched.set(confirmDiscard())"
      (change)="touched.set(confirmDiscard())"
    >
      <div class="dialog__inner" cdkTrapFocus [cdkTrapFocusAutoCapture]="true">
        <header class="dialog__head">
          <ng-content select="[dialogIcon]" />
          <div class="dialog__title">
            <h2 class="rt-title">{{ heading() }}</h2>
            @if (description()) {
              <p class="rt-caption dialog__description">{{ description() }}</p>
            }
            <ng-content select="[dialogSub]" />
          </div>
          <ng-content select="[dialogTools]" />
        </header>

        <div class="dialog__body">
          <ng-content />
        </div>

        <!-- Hidden rather than removed: projected content is only ever rendered in one place. -->
        <footer #foot class="dialog__foot" [hidden]="askingToDiscard()">
          <ng-content select="[dialogActions]" />
        </footer>

        @if (askingToDiscard()) {
          <div class="dialog__discard" role="alert">
            <span>{{ t().unsaved.inDialog }}</span>
            <span class="dialog__foot">
              <button type="button" class="rt-button" (click)="askingToDiscard.set(false)">
                {{ t().unsaved.keep }}
              </button>
              <button type="button" class="rt-button rt-button--danger" (click)="closed.emit()">
                {{ t().unsaved.discard }}
              </button>
            </span>
          </div>
        }
      </div>
    </dialog>
  `,
  styles: `
    .dialog {
      width: min(560px, calc(100vw - 2 * var(--rt-space-4)));
      padding: 0;
      border: 0;
      border-radius: var(--rt-radius-sheet);
      background: var(--rt-surface);
      color: var(--rt-ink);
    }
    .dialog::backdrop {
      background: var(--rt-veil);
    }
    .dialog__inner {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-5);
      padding: 30px 34px;
    }
    .dialog__head {
      display: flex;
      align-items: flex-start;
      gap: 18px;
    }
    .dialog__title {
      flex: 1;
      min-width: 0;
    }
    /* A customer's own sheet on the board: wider, larger, and with its own tools in the head (D162). */
    .dialog--sheet {
      width: min(900px, calc(100vw - 2 * var(--rt-space-4)));
      max-height: calc(100dvh - 32px);
    }
    .dialog--sheet .rt-title {
      font-size: 28px;
      font-weight: 800;
      line-height: 1.15;
    }
    .dialog--sheet .dialog__description {
      font-size: 17px;
      font-weight: 600;
    }
    .dialog__foot:empty {
      display: none;
    }
    .dialog__description {
      margin-top: var(--rt-space-2);
      max-width: 52ch;
    }
    .dialog__body {
      display: flex;
      flex-direction: column;
      gap: var(--rt-space-4);
    }
    .dialog__foot {
      display: flex;
      justify-content: flex-end;
      gap: var(--rt-space-2);
      flex-wrap: wrap;
    }
    .dialog__foot[hidden] {
      display: none;
    }
    .dialog__discard {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--rt-space-3);
      flex-wrap: wrap;
      padding: var(--rt-space-3) var(--rt-space-4);
      background: var(--rt-yours-soft);
      border-radius: var(--rt-radius-md);
      font-weight: 600;
    }
    @media (max-width: 599px) {
      .dialog__inner {
        padding: 24px 20px;
      }
      /* A sheet takes the whole phone, so that nothing of it hides behind the board. */
      .dialog--sheet {
        width: 100vw;
        max-width: none;
        height: 100dvh;
        max-height: none;
        border-radius: 0;
      }
      .dialog--sheet .dialog__head {
        flex-wrap: wrap;
        gap: 12px;
      }
      .dialog--sheet .rt-title {
        font-size: 23px;
      }
      .dialog__foot {
        flex-direction: column-reverse;
      }
      .dialog__foot ::ng-deep button {
        width: 100%;
      }
    }
  `,
})
export class Dialog {
  readonly open = input.required<boolean>();
  readonly heading = input.required<string>();
  readonly description = input('');

  /** The wide form for one customer's next step, with an icon and tools in its head. */
  readonly sheet = input(false);

  /** Off for a dialog whose only input is a search: nothing typed there is worth a question. */
  readonly confirmDiscard = input(true);

  /** Raised by `Escape`, the backdrop, and by `close()` — the owner decides what closing means. */
  readonly closed = output<void>();

  protected readonly t = inject(I18n).t;

  /**
   * A **signal** query, not a decorator: the effect below depends on it, and a decorator query is
   * not reactive — the element resolves after the first render, and the effect would never re-run.
   */
  private readonly panel = viewChild<ElementRef<HTMLDialogElement>>('panel');

  private readonly foot = viewChild<ElementRef<HTMLElement>>('foot');

  protected readonly touched = signal(false);
  protected readonly askingToDiscard = signal(false);

  constructor() {
    guardUnsavedChanges(() => this.open() && this.touched());

    // Each opening starts clean; the same instance is reused for every record.
    effect(() => {
      this.open();
      untracked(() => {
        this.touched.set(false);
        this.askingToDiscard.set(false);
      });
    });

    // `showModal()`/`close()` rather than an `[open]` attribute: the attribute renders the element
    // but skips the top layer, the backdrop and the page-inerting entirely, which is the whole
    // reason for using a native dialog.
    effect(() => {
      const element = this.panel()?.nativeElement;
      if (!element) {
        return;
      }
      if (this.open() && !element.open) {
        element.showModal();
      } else if (!this.open() && element.open) {
        element.close();
      }
    });
  }

  protected onCancel(event: Event): void {
    // Always prevented: the owner's signal closes the dialog, never the browser on its own, so the
    // two cannot disagree about whether it is open.
    event.preventDefault();

    if (this.touched() && !this.askingToDiscard()) {
      this.askingToDiscard.set(true);
      return;
    }
    this.closed.emit();
  }

  /**
   * Chrome closes on a second `Escape` even when `cancel` was prevented. With input at stake the
   * dialog is opened again and asks; otherwise the owner is told.
   */
  protected onNativeClose(): void {
    if (this.open() && this.touched()) {
      this.panel()?.nativeElement.showModal();
      this.askingToDiscard.set(true);
      return;
    }
    this.closed.emit();
  }

  protected onClick(event: Event): void {
    if (!this.foot()?.nativeElement.contains(event.target as Node)) {
      return;
    }
    // After the owner's own click handler and the rendering it causes.
    setTimeout(() =>
      this.panel()
        ?.nativeElement.querySelector<HTMLElement>(
          'input.ng-invalid.ng-touched, select.ng-invalid.ng-touched, textarea.ng-invalid.ng-touched',
        )
        ?.focus(),
    );
  }

  protected onEnter(event: Event): void {
    const field = event.target;
    // A native form with its own submit handler already does this.
    if (!(field instanceof HTMLInputElement) || field.form?.querySelector('[type=submit]')) {
      return;
    }
    if (field.type === 'search' || field.type === 'checkbox' || field.type === 'radio' || field.type === 'file') {
      return;
    }

    event.preventDefault();
    this.foot()
      ?.nativeElement.querySelector<HTMLButtonElement>('.rt-button--primary:not(:disabled)')
      ?.click();
  }
}
