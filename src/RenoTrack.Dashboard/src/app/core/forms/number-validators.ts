import { AbstractControl, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';

/**
 * At most `digits` decimals. The server rounds nothing (BR-11): a third decimal is refused there with a
 * 400 that names no field a user would recognise, so it is said at the field instead.
 */
export function maxDecimals(digits: number): ValidatorFn {
  return (control: AbstractControl<number | null>): ValidationErrors | null => {
    const value = control.value;
    // Through the decimal text, not by multiplying: 1.1 * 100 is not 110 in binary.
    return value === null || Number(value.toFixed(digits)) === value ? null : { decimals: digits };
  };
}

/** An amount of money: given, at least `min`, and in whole cents. */
export function moneyValidators(min: number): ValidatorFn[] {
  return [Validators.required, Validators.min(min), maxDecimals(2)];
}
