import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { ApiError } from '../../core/api/api-error';
import { DE } from '../../core/i18n/de';
import { ActionRunner } from './action-runner';
import { Notifier } from './notifier';

@Component({ template: '', providers: [ActionRunner] })
class Screen {
  readonly actions = inject(ActionRunner);
}

describe('ActionRunner', () => {
  let notifier: jasmine.SpyObj<Notifier>;
  let close: jasmine.Spy;
  let reload: jasmine.Spy;

  function screen() {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    close = jasmine.createSpy('close');
    reload = jasmine.createSpy('reload');
    TestBed.configureTestingModule({ providers: [{ provide: Notifier, useValue: notifier }] });
    return TestBed.createComponent(Screen);
  }

  it('runs one action at a time, so a double click writes once', () => {
    const { actions } = screen().componentInstance;
    const first = new Subject<void>();
    const second = new Subject<void>();

    actions.run(first);
    actions.run(second);

    expect(actions.busy()).toBeTrue();
    expect(second.observed).toBeFalse();
    first.next();
    expect(actions.busy()).toBeFalse();
  });

  for (const kind of ['offline', 'server', 'rateLimited', 'validation'] as const) {
    it(`keeps the dialog and what was typed when the failure is ${kind}`, () => {
      const { actions } = screen().componentInstance;
      const request = new Subject<void>();
      actions.run(request, { close, reload });
      request.error(new ApiError(kind, 0, null, {}));

      expect(close).not.toHaveBeenCalled();
      expect(actions.busy()).toBeFalse();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.errors[kind]);
    });
  }

  it('closes and reads again when the record has moved on', () => {
    const { actions } = screen().componentInstance;
    const request = new Subject<void>();
    actions.run(request, { close, reload });
    request.error(new ApiError('conflict', 409, null, {}));

    expect(close).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tells the user how it ended after they left, and does nothing else', () => {
    const fixture = screen();
    const request = new Subject<void>();
    const done = jasmine.createSpy('done');
    fixture.componentInstance.actions.run(request, { success: 'Gespeichert', close, reload, done });

    fixture.destroy();
    expect(request.observed).withContext('the write is not aborted').toBeTrue();
    request.next();

    expect(notifier.success).toHaveBeenCalledOnceWith('Gespeichert');
    expect(done).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
