import { CONFIRM_DELAY_MS } from '../app/shared/ui/confirm-button';

/**
 * Presses a button that asks in place, and presses it again as somebody does who has read the question.
 * The clock is moved instead of waited for: the delay is measured with `performance.now()`.
 */
export function confirmInPlace(button: () => HTMLButtonElement, detectChanges: () => void): void {
  button().click();
  detectChanges();

  const now = performance.now();
  performance.now = () => now + CONFIRM_DELAY_MS;
  try {
    button().click();
  } finally {
    // Back to the browser's own, which this one only hid.
    delete (performance as { now?: unknown }).now;
  }
  detectChanges();
}
