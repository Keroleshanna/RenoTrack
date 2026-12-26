import { HttpHeaders, HttpResponse, provideHttpClient } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';

import { PDF, savedPdf, whatsAppTab } from '../../../testing/whatsapp-tab';
import { WhatsAppMessageDto } from '../../core/api/contracts';
import { DE } from '../../core/i18n/de';
import { Notifier } from './notifier';
import { WhatsApp, WhatsAppParcel, whatsAppLink } from './whatsapp';
import { WhatsAppShare } from './whatsapp-share';

describe('WhatsApp (D163, D164)', () => {
  const message: WhatsAppMessageDto = { phone: '0151 0000000', text: 'Guten Tag,\n\nhttps://x.test/angebot/a?b&c' };
  const pdf = new HttpResponse({
    body: PDF,
    headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename=Angebot-7.pdf' }),
  });
  let notifier: jasmine.SpyObj<Notifier>;
  let saved: jasmine.Spy;

  beforeEach(() => {
    notifier = jasmine.createSpyObj<Notifier>('Notifier', ['success', 'error']);
    saved = savedPdf();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), { provide: Notifier, useValue: notifier }] });
  });
  const whatsApp = () => TestBed.inject(WhatsApp);
  const parcel = (
    text: Observable<WhatsAppMessageDto>,
    document: WhatsAppParcel['document'] = null,
  ): WhatsAppParcel => ({ message: text, document, fileName: 'Ersatz.pdf' });

  it('puts the whole text into the link, whatever it contains', () => {
    const link = new URL(whatsAppLink(message));
    expect(link.origin + link.pathname).toBe('https://wa.me/491510000000');
    expect([...link.searchParams.entries()]).toEqual([['text', message.text]]);
  });

  it('lets the user pick the contact when the number is not certain', () => {
    expect(whatsAppLink({ phone: null, text: 'Hallo' })).toBe('https://wa.me/?text=Hallo');
  });

  describe('on a computer', () => {
    it('opens the tab with the click, before the server has answered, and gives it no way back here', () => {
      const tab = whatsAppTab();
      const answer = new Subject<WhatsAppMessageDto>();
      whatsApp().open(parcel(answer)).subscribe();

      expect(window.open).toHaveBeenCalledTimes(1);
      expect(tab.opener).toBeNull();
      expect(tab.location.href).toBe('');
      answer.next(message);
      expect(tab.location.href).toContain('https://wa.me/');
    });

    it('saves the PDF beside the chat, under the name the server gave it, and says what to do with it', () => {
      whatsAppTab();
      whatsApp().open(parcel(of(message), of(pdf))).subscribe();

      expect(saved).toHaveBeenCalledOnceWith(jasmine.any(File), 'Angebot-7.pdf');
      expect(notifier.success).toHaveBeenCalledOnceWith(DE.whatsApp.pdfSaved);
      expect(whatsApp().ready()).toBeNull();
    });

    it('opens the message all the same when the PDF cannot be read, and says that it is missing', () => {
      const tab = whatsAppTab();
      const done = jasmine.createSpy();
      whatsApp().deliver(of(9), () => parcel(of(message), throwError(() => 'offline'))).subscribe(done);

      expect(tab.location.href).toContain('https://wa.me/');
      expect(saved).not.toHaveBeenCalled();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.pdfFailed);
      expect(done).toHaveBeenCalledOnceWith(9);
    });

    it('closes the tab when the sending was refused', () => {
      const tab = whatsAppTab();
      const failed = jasmine.createSpy();
      whatsApp().deliver(throwError(() => 'no'), () => parcel(new Subject())).subscribe({ error: failed });
      expect(tab.closed).toBeTrue();
      expect(failed).toHaveBeenCalledOnceWith('no');
    });

    it('counts a sent document as sent although its message could not be read, and says where to find it', () => {
      const tab = whatsAppTab();
      const sent = new Subject<number>();
      const done = jasmine.createSpy();
      whatsApp().deliver(sent, () => parcel(throwError(() => 'offline'))).subscribe(done);
      sent.next(9);

      expect(done).toHaveBeenCalledOnceWith(9);
      expect(tab.closed).toBeTrue();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.notOpened);
    });

    it('says so when the browser blocked the tab', () => {
      spyOn(window, 'open').and.returnValue(null);
      whatsApp().open(parcel(of(message))).subscribe();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.notOpened);
    });
  });

  describe('on a phone', () => {
    let fixture: ComponentFixture<WhatsAppShare>;
    let share: jasmine.Spy;
    const host = () => fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      Array.from(host().querySelectorAll('button')).find(({ textContent }) => textContent!.trim() === label);

    beforeEach(() => {
      const real = window.matchMedia.bind(window);
      spyOn(window, 'matchMedia').and.callFake((query) =>
        query === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : real(query),
      );
      spyOn(window, 'open');
      share = jasmine.createSpy('share').and.resolveTo();
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      fixture = TestBed.createComponent(WhatsAppShare);
    });

    afterEach(() => {
      // Back to the browser's own, which stand on the prototype.
      Reflect.deleteProperty(navigator, 'canShare');
      Reflect.deleteProperty(navigator, 'share');
    });

    it('asks for one more press, then hands the PDF and the text to the share menu', () => {
      whatsApp().open(parcel(of(message), of(pdf))).subscribe();
      fixture.detectChanges();
      expect(window.open).not.toHaveBeenCalled();
      expect(saved).not.toHaveBeenCalled();
      expect(host().textContent).toContain('Angebot-7.pdf');

      button(DE.whatsApp.sharePdf)!.click();
      const [{ files, text }] = share.calls.mostRecent().args as [{ files: File[]; text: string }];
      expect([files[0].name, files[0].type, text]).toEqual(['Angebot-7.pdf', 'application/pdf', message.text]);
      expect(host().querySelector('a')!.href).toBe(whatsAppLink(message));

      button(DE.actions.close)!.click();
      expect(whatsApp().ready()).toBeNull();
    });

    it('says nothing when the share menu was closed again, and says so when sharing failed', async () => {
      whatsApp().open(parcel(of(message), of(pdf))).subscribe();
      fixture.detectChanges();
      share.and.rejectWith(new DOMException('', 'AbortError'));
      button(DE.whatsApp.sharePdf)!.click();
      await fixture.whenStable();
      expect(notifier.error).not.toHaveBeenCalled();

      share.and.rejectWith(new DOMException('', 'NotAllowedError'));
      button(DE.whatsApp.sharePdf)!.click();
      await fixture.whenStable();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.shareFailed);
    });

    it('still offers the message when there is no PDF', () => {
      whatsApp().open(parcel(of(message), throwError(() => 'offline'))).subscribe();
      fixture.detectChanges();
      expect(notifier.error).toHaveBeenCalledOnceWith(DE.whatsApp.pdfFailed);
      expect(button(DE.whatsApp.sharePdf)).toBeUndefined();
      expect(host().querySelector('a')!.href).toBe(whatsAppLink(message));
    });
  });
});
