import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { UnsavedChanges } from '../../core/forms/unsaved-changes';
import { Dialog } from './dialog';

@Component({
  imports: [Dialog],
  template: `
    <app-dialog [open]="open()" heading="Test" (closed)="open.set(false)">
      <input id="field" />
      <textarea id="text"></textarea>
      <ng-container dialogActions>
        <button type="button" class="rt-button">Abbrechen</button>
        <button type="button" class="rt-button rt-button--primary" (click)="saved.set(true)">
          Speichern
        </button>
      </ng-container>
    </app-dialog>
  `,
})
class Host {
  readonly open = signal(true);
  readonly saved = signal(false);
  readonly unsaved = inject(UnsavedChanges);
}

/** Review findings H8 (`Escape` discarded a filled form without a word) and L11 (`Enter` did nothing). */
describe('Dialog', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(() => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
  });

  afterEach(() => fixture.destroy());

  const query = <T extends Element>(selector: string): T =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(selector)!;

  function escape(): void {
    query('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
    fixture.detectChanges();
  }

  function type(): void {
    query('#field').dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
  }

  it('closes on Escape when nothing was entered', () => {
    escape();
    expect(fixture.componentInstance.open()).toBeFalse();
  });

  it('asks before Escape discards input, and keeps the dialog open until answered', () => {
    type();
    escape();

    expect(fixture.componentInstance.open()).toBeTrue();
    expect(query('dialog').textContent).toContain('Eingaben verwerfen?');

    query<HTMLButtonElement>('.dialog__discard .rt-button--danger').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBeFalse();
  });

  it('counts as unsaved input for the page while open, and no longer once closed', () => {
    expect(fixture.componentInstance.unsaved.any()).toBeFalse();
    type();
    expect(fixture.componentInstance.unsaved.any()).toBeTrue();

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(fixture.componentInstance.unsaved.any()).toBeFalse();
  });

  it('does not ask about input that was saved right before leaving', async () => {
    type();
    fixture.autoDetectChanges();
    // As a screen does after a successful create: close the dialog, then open what was created.
    fixture.componentInstance.open.set(false);
    const leaving = fixture.componentInstance.unsaved.confirmLeave();

    await fixture.whenStable();
    expect(fixture.componentInstance.unsaved.asking()).toBeFalse();
    expect(await leaving).toBeTrue();
  });

  it('presses the primary button on Enter in a field, but not in a multi-line text', () => {
    const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });

    query('#text').dispatchEvent(enter());
    expect(fixture.componentInstance.saved()).toBeFalse();

    query('#field').dispatchEvent(enter());
    expect(fixture.componentInstance.saved()).toBeTrue();
  });
});
