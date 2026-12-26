import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, catchError, filter, fromEvent, interval, merge, switchMap, tap } from 'rxjs';

import { NewsDto } from '../api/contracts';
import { RenoTrackApi } from '../api/renotrack-api';
import { Auth } from '../auth/auth';

/** How late the badge may notice something while the Dashboard is in view. */
export const NEWS_REFRESH_MS = 60_000;

/**
 * The number on the badge (D160): enquiries from the website and accepted quotes this user has not seen.
 *
 * **Quiet by design.** It asks again every minute and when the window comes back into view, never for a
 * hidden tab. A failed request keeps the last number and says nothing: the page the person is working on
 * is not the place to report it, and the next minute asks again.
 *
 * **What was seen is kept on the server**, so reading it on the phone clears the badge on the computer.
 */
@Injectable({ providedIn: 'root' })
export class News {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);
  private readonly document = inject(DOCUMENT);

  private readonly latest = signal<NewsDto | null>(null);
  private readonly asked = new Subject<void>();

  /** Admin only, as the endpoint is. Nobody signed in, or somebody else, sees no number of before. */
  private readonly allowed = computed(() => this.auth.role() === 'admin' && !this.auth.mustChangePassword());
  private readonly current = computed(() => (this.allowed() ? this.latest() : null));

  readonly unseen = computed(() => this.current()?.unseen ?? 0);
  readonly unseenLeads = computed(() => this.current()?.unseenLeads ?? 0);
  readonly unseenAcceptances = computed(() => this.current()?.unseenAcceptances ?? 0);

  /** The badge has room for two digits. */
  readonly badge = computed(() => (this.unseen() > 99 ? '99+' : String(this.unseen())));

  constructor() {
    // Also as soon as it is known who is there: after a reload the session is restored after the shell is drawn.
    merge(toObservable(this.allowed), this.asked, interval(NEWS_REFRESH_MS), fromEvent(this.document, 'visibilitychange'))
      .pipe(
        filter(() => this.allowed() && this.document.visibilityState !== 'hidden'),
        switchMap(() => this.load().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  load(): Observable<NewsDto> {
    return this.api.news().pipe(tap((news) => this.latest.set(news)));
  }

  /** What was shown has been seen. A failure only leaves the number where it is. */
  markSeen(shown: NewsDto): void {
    if (shown.unseen === 0) {
      return;
    }
    this.api.markNewsSeen(shown.asOf).subscribe({ next: () => this.asked.next(), error: () => undefined });
  }
}
