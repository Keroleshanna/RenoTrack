import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, effect, inject, input, output, viewChild } from '@angular/core';

import { SEARCH_TERM_MAX } from '../../core/api/contracts';
import { I18n } from '../../core/i18n/i18n';

/** How long a pause in typing has to be before it counts as a question. */
export const SEARCH_DELAY_MS = 300;

/**
 * A search box that asks after a short pause, or at once on Enter.
 *
 * The value belongs to whoever uses the field (a list keeps it in its address), so it is written back
 * into the box when it changes there, but never while somebody is typing in it.
 */
@Component({
  selector: 'app-search-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form role="search" class="search" (submit)="submit($event)">
      <svg class="search__icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.2 16.2 21 21" />
      </svg>
      <input
        #box
        type="search"
        class="rt-input search__input"
        autocomplete="off"
        [attr.maxlength]="maxLength"
        [attr.aria-label]="label()"
        [placeholder]="label()"
        (input)="typed()"
      />
      @if (value()) {
        <button type="button" class="search__clear" (click)="clear()">{{ t().actions.clearSearch }}</button>
      }
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .search {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--rt-space-3);
      max-width: var(--search-field-width, 460px);
    }
    .search__icon {
      position: absolute;
      left: 12px;
      width: 18px;
      height: 18px;
      fill: none;
      stroke: var(--rt-ink-soft);
      stroke-width: 2;
      stroke-linecap: round;
      pointer-events: none;
    }
    .search__input {
      min-height: 42px;
      padding-left: 38px;
    }
    .search__input::-webkit-search-cancel-button {
      display: none;
    }
    .search__clear {
      flex: none;
      min-height: 32px;
      background: none;
      border: 0;
      color: var(--rt-road);
      font: inherit;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
    }
    .search__clear:hover {
      text-decoration: underline;
    }
  `,
})
export class SearchField {
  readonly label = input.required<string>();
  readonly value = input('');
  readonly searched = output<string>();

  protected readonly t = inject(I18n).t;
  protected readonly maxLength = SEARCH_TERM_MAX;

  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const value = this.value();
      const box = this.box().nativeElement;
      if (this.timer === undefined && box.value.trim() !== value) {
        box.value = value;
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected typed(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(), SEARCH_DELAY_MS);
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.ask();
  }

  protected clear(): void {
    this.box().nativeElement.value = '';
    this.ask();
    this.box().nativeElement.focus();
  }

  private ask(): void {
    clearTimeout(this.timer);
    this.timer = undefined;

    const term = this.box().nativeElement.value.trim();
    if (term !== this.value()) {
      this.searched.emit(term);
    }
  }
}
