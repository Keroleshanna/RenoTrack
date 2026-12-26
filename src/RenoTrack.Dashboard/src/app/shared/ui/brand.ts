import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { Branding } from '../../core/branding/branding';

/**
 * The company's logo, or its first letter and name when there is none (D145). A logo stands alone:
 * it usually contains the name, and a screen reader hears the name as its description.
 */
@Component({
  selector: 'app-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (logoUrl(); as url) {
      <img class="logo" [src]="url" [alt]="branding.name()" (error)="logoFailed.set(true)" />
    } @else {
      <span class="mark" aria-hidden="true">{{ initial() }}</span>
      <span class="name">{{ branding.name() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      font-size: 17px;
      font-weight: 800;
    }
    .logo {
      display: block;
      max-width: 100%;
      max-height: 44px;
      object-fit: contain;
      object-position: left center;
    }
    .mark {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      border-radius: 12px;
      background: var(--rt-road);
      color: var(--rt-on-dark);
      font-size: 17px;
    }
    /* At most two lines: a company's full name is longer than the product's. */
    .name {
      display: -webkit-box;
      min-width: 0;
      overflow: hidden;
      overflow-wrap: anywhere;
      line-height: 1.25;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
    }
  `,
})
export class Brand {
  protected readonly branding = inject(Branding);
  protected readonly logoFailed = signal(false);
  protected readonly logoUrl = computed(() => (this.logoFailed() ? null : this.branding.logoUrl()));
  protected readonly initial = computed(() => [...this.branding.name()][0]?.toUpperCase() ?? '');
}
