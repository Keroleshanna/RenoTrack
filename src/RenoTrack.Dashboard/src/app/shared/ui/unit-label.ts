import { Pipe, PipeTransform } from '@angular/core';

import { Strings } from '../../core/i18n/strings';

/**
 * Shows a unit code in the current language: `Stk` → "pcs" in English. A custom unit someone typed
 * is shown exactly as typed. Display only — the stored code and the customer's German PDF keep the
 * code itself.
 *
 * Pure, with the dictionary as its argument (`{{ item.unit | unitLabel: t() }}`), so it recomputes
 * exactly when the language changes.
 */
@Pipe({ name: 'unitLabel' })
export class UnitLabelPipe implements PipeTransform {
  transform(code: string, t: Strings): string {
    return (t.units as Record<string, string>)[code] ?? code;
  }
}
