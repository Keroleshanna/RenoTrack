import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Notifier } from '../../shared/ui/notifier';
import { BackupPage } from './backup-page';

describe('BackupPage', () => {
  let http: HttpTestingController;

  function open() {
    TestBed.configureTestingModule({
      imports: [BackupPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BackupPage);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => http.verify());

  const configured = {
    configured: true,
    recent: [{ fileName: 'RenoTrack_2026-12-12_0015.bak', createdAt: '2026-12-12T00:15:00+01:00', sizeBytes: 7_458_816 }],
  };

  function button(fixture: ReturnType<typeof open>): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('button.rt-button--primary');
  }

  it('lists the backups and offers the button', () => {
    const fixture = open();
    http.expectOne('/api/v1/backup').flush(configured);
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('RenoTrack_2026-12-12_0015.bak');
    expect(button(fixture)).not.toBeNull();
  });

  it('backs up on one click, without asking, and blocks a second click while it runs', () => {
    const fixture = open();
    http.expectOne('/api/v1/backup').flush(configured);
    fixture.detectChanges();

    button(fixture)!.click();
    fixture.detectChanges();
    button(fixture)!.click();

    const request = http.expectOne((r) => r.method === 'POST' && r.url === '/api/v1/backup');
    expect(button(fixture)!.disabled).toBeTrue();

    request.flush({
      configured: true,
      recent: [{ fileName: 'RenoTrack_2026-12-12_0930.bak', createdAt: '2026-12-12T09:30:00+01:00', sizeBytes: 1 }, ...configured.recent],
    });
    fixture.detectChanges();

    expect(button(fixture)!.disabled).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('RenoTrack_2026-12-12_0930.bak');
  });

  it('warns about an old backup, and does not call an unreadable one a success', () => {
    const fixture = open();
    http.expectOne('/api/v1/backup').flush({ ...configured, isOverdue: true, verified: null });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.rt-notice')).not.toBeNull();

    const success = spyOn(TestBed.inject(Notifier), 'success');
    button(fixture)!.click();
    http
      .expectOne((r) => r.method === 'POST' && r.url === '/api/v1/backup')
      .flush({ ...configured, isOverdue: false, verified: false });
    fixture.detectChanges();

    expect(success).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('.rt-notice--danger')).not.toBeNull();
  });

  it('has no button where no backup folder is set up', () => {
    const fixture = open();
    http.expectOne('/api/v1/backup').flush({ configured: false, recent: [] });
    fixture.detectChanges();

    expect(button(fixture)).toBeNull();
  });
});
