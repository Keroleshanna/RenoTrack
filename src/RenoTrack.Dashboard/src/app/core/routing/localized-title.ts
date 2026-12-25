import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

import { Branding } from '../branding/branding';
import { I18n } from '../i18n/i18n';

/**
 * Names the browser tab after the screen it shows, and tells the browser which language that is.
 *
 * A route's `title` is a key into the dictionary's `titles`, so the tab follows the language switch
 * like every other text. `<html lang>` follows it too: it decides how a screen reader pronounces the
 * page and whether the browser offers to translate it.
 */
@Injectable({ providedIn: 'root' })
export class LocalizedTitle extends TitleStrategy {
  private readonly i18n = inject(I18n);
  private readonly branding = inject(Branding);
  private readonly document = inject(DOCUMENT);
  private readonly key = signal<string | undefined>(undefined);

  constructor() {
    super();
    effect(() => {
      const titles: Readonly<Record<string, string>> = this.i18n.t().titles;
      const screen = titles[this.key() ?? ''];
      const company = this.branding.name();

      this.document.title = screen ? `${screen} · ${company}` : company;
      this.document.documentElement.lang = this.i18n.lang();
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.key.set(this.buildTitle(snapshot));
  }
}
