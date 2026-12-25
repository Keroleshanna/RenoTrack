import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';

import { BrandingDto } from '../api/contracts';
import { I18n } from '../i18n/i18n';

/**
 * Whose Dashboard this is: the company's name and logo, when its installation has them (D145).
 *
 * Loaded beside the first screen and never waited for. Until it answers, or when it does not, the
 * product's own name stands: a missing logo must not cost anyone the sign-in page.
 */
@Injectable({ providedIn: 'root' })
export class Branding {
  private readonly http = inject(HttpClient);
  private readonly t = inject(I18n).t;
  private readonly branding = signal<BrandingDto | null>(null);

  readonly name = computed(() => this.branding()?.companyName ?? this.t().app.name);
  readonly logoUrl = computed(() => (this.branding()?.hasLogo ? '/api/v1/branding/logo' : null));

  load(): void {
    this.http.get<BrandingDto>('/api/v1/branding').subscribe({
      next: (branding) => this.branding.set(branding),
      error: () => this.branding.set(null),
    });
  }
}
