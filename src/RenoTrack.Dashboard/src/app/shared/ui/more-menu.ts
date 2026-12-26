import { ChangeDetectionStrategy, Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';

import { Icon, IconName } from './icons';

/**
 * The rare actions of a record, behind one button (D162).
 *
 * The content is always there and only hidden, so it is rendered in one place. Choosing anything closes it.
 */
@Component({
  selector: 'app-more-menu',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: {
    '(document:click)': 'closeFromOutside($event)',
    '(keydown.escape)': 'dismiss()',
  },
  template: `
    <button
      #button
      type="button"
      class="button"
      [class.button--icon]="icon()"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="icon() ? label() : null"
      (click)="open.set(!open())"
    >
      @if (icon(); as name) {
        <app-icon [name]="name" />
      } @else {
        {{ label() }}
      }
    </button>
    <!-- A click on one of the projected buttons, not on the box itself. -->
    <div class="menu" [hidden]="!open()" (click)="open.set(false)" (keydown.enter)="open.set(false)" tabindex="-1">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .button {
      display: grid;
      place-items: center;
      min-height: 46px;
      padding: 0 20px;
      border: 0;
      border-radius: 23px;
      background: var(--rt-ground);
      color: var(--rt-ink);
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
    .button--icon {
      width: 46px;
      padding: 0;
      --icon-size: 20px;
    }
    .button:hover {
      background: var(--rt-day);
    }
    .menu {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      z-index: 5;
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: max-content;
      max-width: min(320px, calc(100vw - 32px));
      padding: 10px;
      border-radius: 24px;
      background: var(--rt-surface);
      box-shadow: var(--rt-shadow-float);
    }
    /* At the foot of the screen there is only room above. */
    :host(.up) .menu {
      top: auto;
      bottom: calc(100% + 6px);
      right: auto;
      left: 0;
    }
    .menu[hidden] {
      display: none;
    }
    .menu ::ng-deep .rt-button {
      justify-content: flex-start;
      width: 100%;
      background: none;
      text-align: left;
    }
    .menu ::ng-deep .rt-button:not(:disabled):hover {
      background: var(--rt-note);
    }
  `,
})
export class MoreMenu {
  readonly label = input.required<string>();
  /** The picture instead of the words; the words then name it for a screen reader. */
  readonly icon = input<IconName | null>(null);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly button = viewChild.required<ElementRef<HTMLButtonElement>>('button');
  protected readonly open = signal(false);

  protected dismiss(): void {
    if (this.open()) {
      this.open.set(false);
      this.button().nativeElement.focus();
    }
  }

  protected closeFromOutside(event: Event): void {
    if (!event.composedPath().includes(this.host.nativeElement)) {
      this.open.set(false);
    }
  }
}
