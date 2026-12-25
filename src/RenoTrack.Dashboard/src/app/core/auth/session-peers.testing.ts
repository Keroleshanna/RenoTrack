import { Observable, Subject, of } from 'rxjs';

import { AuthResponseDto } from '../api/contracts';

/**
 * Stands in for the other tabs of the browser, synchronously. The real `SessionPeers` waits for an
 * answer and takes a browser lock, which is exactly what a unit test of `Auth` should not depend on.
 */
export function fakePeers() {
  return {
    /** What a sibling tab answers when asked; null means there is none. */
    answer: null as AuthResponseDto | null,
    announced: [] as AuthResponseDto[],
    endedUsers: [] as number[],
    sessions: new Subject<AuthResponseDto>(),
    ended: new Subject<number>(),

    get sessions$() {
      return this.sessions;
    },
    get ended$() {
      return this.ended;
    },
    answerWith(): void {
      // Nobody asks in a unit test.
    },
    announce(session: AuthResponseDto): void {
      this.announced.push(session);
    },
    announceEnd(userId: number): void {
      this.endedUsers.push(userId);
    },
    ask(accepts: (session: AuthResponseDto) => boolean): Observable<AuthResponseDto | null> {
      return of(this.answer && accepts(this.answer) ? this.answer : null);
    },
    exclusively<T>(work: () => Observable<T>): Observable<T> {
      return work();
    },
  };
}
