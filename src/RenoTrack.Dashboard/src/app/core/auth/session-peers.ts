import { Injectable } from '@angular/core';
import { Observable, Subject, filter, finalize, of, take } from 'rxjs';

import { AuthResponseDto } from '../api/contracts';

/** What the tabs of one browser tell each other. Never written to disk. */
type PeerMessage =
  | { readonly type: 'ask' }
  | { readonly type: 'session'; readonly session: AuthResponseDto }
  | { readonly type: 'ended'; readonly userId: number };

const CHANNEL_NAME = 'renotrack.session';
const REFRESH_LOCK = 'renotrack.refresh';

/**
 * How long a tab waits for another open tab to answer. A tab on the same machine answers within a few
 * milliseconds; the wait is only ever spent in full when this is the only tab.
 */
const ANSWER_TIMEOUT_MS = 150;

/**
 * Lets the open tabs of one browser share one session (**D122**).
 *
 * The refresh token stays in `sessionStorage` and nowhere else, exactly as D73 decided: nothing here
 * writes a credential to disk, and closing the last tab still ends the session. What D73 did not
 * consider is that `sessionStorage` is per tab, which had two consequences: a second tab asked for the
 * password again, and a **duplicated** tab carried a copy of the token, so the second of the two to
 * refresh presented a spent one, which the server rightly treats as reuse and answers by revoking
 * every session of the user.
 *
 * Two mechanisms close that. A tab **asks** its siblings for the current session before it spends a
 * token, and the refresh itself runs under a **browser-wide lock**, so two tabs never rotate the same
 * token at the same time.
 *
 * `BroadcastChannel` is same-origin only, so this widens access to nothing that a script on this
 * origin could not already read.
 */
@Injectable({ providedIn: 'root' })
export class SessionPeers {
  private readonly channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);

  private readonly received = new Subject<AuthResponseDto>();
  private readonly ended = new Subject<number>();

  /** Set by `Auth`: what this tab would answer when a sibling asks. */
  private own: () => AuthResponseDto | null = () => null;

  /** Sessions announced by other tabs. */
  readonly sessions$ = this.received.asObservable();
  /** The user whose session another tab ended deliberately. */
  readonly ended$ = this.ended.asObservable();

  constructor() {
    this.channel?.addEventListener('message', (event: MessageEvent<PeerMessage>) =>
      this.onMessage(event.data),
    );
  }

  answerWith(own: () => AuthResponseDto | null): void {
    this.own = own;
  }

  /** Tells the other tabs that this tab now holds a newer session. */
  announce(session: AuthResponseDto): void {
    this.post({ type: 'session', session });
  }

  /** Tells the other tabs that the user signed out. */
  announceEnd(userId: number): void {
    this.post({ type: 'ended', userId });
  }

  /** The first session a sibling offers that satisfies `accepts`, or null when none does in time. */
  ask(accepts: (session: AuthResponseDto) => boolean): Observable<AuthResponseDto | null> {
    if (!this.channel) {
      return of(null);
    }

    return new Observable((subscriber) => {
      const answer = (session: AuthResponseDto | null): void => {
        subscriber.next(session);
        subscriber.complete();
      };
      const timer = setTimeout(() => answer(null), ANSWER_TIMEOUT_MS);
      subscriber.add(() => clearTimeout(timer));
      subscriber.add(this.received.pipe(filter(accepts), take(1)).subscribe(answer));
      this.post({ type: 'ask' });
    });
  }

  /** Runs `work` while no other tab of this browser runs its own. */
  exclusively<T>(work: () => Observable<T>): Observable<T> {
    // Absent on an insecure origin and in old browsers; there, tabs behave as they did before D122.
    const locks = globalThis.navigator?.locks as LockManager | undefined;
    if (!locks) {
      return work();
    }

    return new Observable((subscriber) => {
      void locks.request(
        REFRESH_LOCK,
        () =>
          // The lock is held until this promise settles, so it settles however the work ends.
          new Promise<void>((release) => {
            work()
              .pipe(finalize(release))
              .subscribe(subscriber);
          }),
      );
    });
  }

  private onMessage(message: PeerMessage): void {
    switch (message.type) {
      case 'ask': {
        const own = this.own();
        if (own) {
          this.announce(own);
        }
        break;
      }
      case 'session':
        this.received.next(message.session);
        break;
      case 'ended':
        this.ended.next(message.userId);
        break;
    }
  }

  private post(message: PeerMessage): void {
    this.channel?.postMessage(message);
  }
}

