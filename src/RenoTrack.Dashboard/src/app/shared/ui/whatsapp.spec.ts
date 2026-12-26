import { TestBed } from '@angular/core/testing';
import { Subject, throwError } from 'rxjs';

import { whatsAppTab } from '../../../testing/whatsapp-tab';
import { WhatsAppMessageDto } from '../../core/api/contracts';
import { DE } from '../../core/i18n/de';
import { Notifier } from './notifier';
import { WhatsApp, whatsAppLink } from './whatsapp';

describe('WhatsApp (D163)', () => {
  const message: WhatsAppMessageDto = { phone: '0151 0000000', text: 'Guten Tag,\n\nhttps://x.test/angebot/a?b&c' };
  let notifier: jasmine.SpyObj<Notifier>;

  beforeEach(() => {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    TestBed.configureTestingModule({ providers: [{ provide: Notifier, useValue: notifier }] });
  });
  const whatsApp = () => TestBed.inject(WhatsApp);

  it('puts the whole text into the link, whatever it contains', () => {
    const link = new URL(whatsAppLink(message));
    expect(link.origin + link.pathname).toBe('https://wa.me/491510000000');
    expect([...link.searchParams.entries()]).toEqual([['text', message.text]]);
  });

  it('lets the user pick the contact when the number is not certain', () => {
    expect(whatsAppLink({ phone: null, text: 'Hallo' })).toBe('https://wa.me/?text=Hallo');
  });

  it('opens the tab with the click, before the server has answered, and gives it no way back here', () => {
    const tab = whatsAppTab();
    const answer = new Subject<WhatsAppMessageDto>();
    whatsApp().open(answer).subscribe();

    expect(window.open).toHaveBeenCalledTimes(1);
    expect(tab.opener).toBeNull();
    expect(tab.location.href).toBe('');
    answer.next(message);
    expect(tab.location.href).toContain('https://wa.me/');
  });

  it('closes the tab when the sending was refused', () => {
    const tab = whatsAppTab();
    const failed = jasmine.createSpy();
    whatsApp().deliver(throwError(() => 'no'), () => new Subject()).subscribe({ error: failed });
    expect(tab.closed).toBeTrue();
    expect(failed).toHaveBeenCalledOnceWith('no');
  });

  it('counts a sent document as sent although its message could not be read, and says where to find it', () => {
    const tab = whatsAppTab();
    const sent = new Subject<number>();
    const done = jasmine.createSpy();
    whatsApp().deliver(sent, () => throwError(() => 'offline')).subscribe(done);
    sent.next(9);

    expect(done).toHaveBeenCalledOnceWith(9);
    expect(tab.closed).toBeTrue();
    expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.notOpened);
  });

  it('says so when the browser blocked the tab', () => {
    spyOn(window, 'open').and.returnValue(null);
    const answer = new Subject<WhatsAppMessageDto>();
    whatsApp().open(answer).subscribe();
    answer.next(message);
    expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.notOpened);
  });
});
