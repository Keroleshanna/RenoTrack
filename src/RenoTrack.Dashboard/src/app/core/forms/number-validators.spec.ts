import { FormControl } from '@angular/forms';

import { maxDecimals, moneyValidators } from './number-validators';

describe('number validators', () => {
  it('accepts every amount of whole cents, whatever binary makes of it', () => {
    for (const value of [0, 0.01, 0.07, 1.1, 1.15, 4.35, 8.2, 99_999.99, 1_234_567.89]) {
      expect(maxDecimals(2)(new FormControl(value))).withContext(`${value}`).toBeNull();
    }
  });

  it('refuses a fraction of a cent', () => {
    for (const value of [0.001, 1.005, 12.345, 99_999.999]) {
      expect(maxDecimals(2)(new FormControl(value))).withContext(`${value}`).not.toBeNull();
    }
  });

  it('refuses an invoice of nothing, and an empty field', () => {
    const control = new FormControl<number | null>(0, moneyValidators(0.01));
    expect(control.valid).toBeFalse();
    control.setValue(null);
    expect(control.valid).toBeFalse();
    control.setValue(0.01);
    expect(control.valid).toBeTrue();
  });
});
