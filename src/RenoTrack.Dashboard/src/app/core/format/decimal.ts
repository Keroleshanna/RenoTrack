/**
 * Reads a number the way somebody in Germany types it: `12,5`, `1.234,56`, and `12.5` as well, because a
 * telephone's keypad often has only the point.
 *
 * Three digits after a single point are thousands (`1.234`), as on every German price list. No field here
 * takes three decimals, so nothing valid is misread. `null` for nothing and for anything else.
 */
export function parseDecimal(text: string): number | null {
  const typed = text.replace(/[\s€]/g, '');
  if (/^\d+(,\d+)?$/.test(typed)) {
    return Number(typed.replace(',', '.'));
  }
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(typed) && !typed.startsWith('0')) {
    return Number(typed.replaceAll('.', '').replace(',', '.'));
  }
  // The English way round, for whoever uses the Dashboard in English.
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(typed)) {
    return Number(typed.replaceAll(',', ''));
  }
  return /^\d+\.\d+$/.test(typed) ? Number(typed) : null;
}

/** For an input field: a comma, no thousands, and only the decimals there are. */
export function decimalText(value: number | string): string {
  return String(value).replace('.', ',');
}

/** At most two decimals, as the server stores amounts and quantities (BR-11). */
export function hasCentsAtMost(value: number): boolean {
  return Number(value.toFixed(2)) === value;
}
