import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { confirmInPlace } from '../../../testing/confirm-in-place';
import { ConfirmButton } from './confirm-button';

@Component({
  imports: [ConfirmButton],
  template: `<app-confirm-button label="Senden" question="Ja, 10 € senden" [about]="about()" [disabled]="disabled()" (confirmed)="count = count + 1" />`,
})
class Host {
  readonly about = signal('a');
  readonly disabled = signal(false);
  count = 0;
}

/** Asking in place (D162, D83): one press must never be enough, however fast or often it is repeated. */
describe('ConfirmButton', () => {
  let fixture: ComponentFixture<Host>;
  const main = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.main')!;
  const press = () => {
    main().click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  it('says what will happen after the first press, and does it with the second', () => {
    press();
    expect(main().textContent?.trim()).toBe('Ja, 10 € senden');
    expect(fixture.componentInstance.count).toBe(0);

    fixture.componentInstance.about.set('b');
    fixture.detectChanges();
    confirmInPlace(main, () => fixture.detectChanges());
    expect(fixture.componentInstance.count).toBe(1);
  });

  it('takes a double click for one press', () => {
    press();
    press();
    expect(fixture.componentInstance.count).toBe(0);
  });

  it('asks again when what it is about has changed', () => {
    press();
    fixture.componentInstance.about.set('b');
    fixture.detectChanges();
    expect(main().textContent?.trim()).toBe('Senden');
  });

  it('can be taken back', () => {
    press();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.no')!.click();
    fixture.detectChanges();
    expect(main().textContent?.trim()).toBe('Senden');
    expect(fixture.componentInstance.count).toBe(0);
  });
});
