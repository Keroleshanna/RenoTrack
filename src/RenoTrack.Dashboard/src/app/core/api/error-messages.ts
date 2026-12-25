import { Injectable, inject } from '@angular/core';

import { I18n } from '../i18n/i18n';
import { ApiError } from './api-error';

/**
 * Turns any failure into the sentence a user reads: one place for all screens.
 *
 * The server's `detail` is never used (CLAUDE.md §23); a 409 that names its cause gets that cause's own
 * sentence (D132). An unexpected server fault carries its trace id,
 * because that is the only thing that lets whoever looks after the system find it in the log; every
 * other kind says all there is to say in its own words.
 */
@Injectable({ providedIn: 'root' })
export class ErrorMessages {
  private readonly i18n = inject(I18n);

  for(error: unknown): string {
    const t = this.i18n.t().errors;

    if (!(error instanceof ApiError)) {
      return t.server;
    }

    if (error.kind === 'server' && error.traceId) {
      return `${t.server} ${this.i18n.format(t.reference, shortTraceId(error.traceId))}`;
    }

    if (error.code && error.code in t.conflicts) {
      return t.conflicts[error.code as keyof typeof t.conflicts];
    }

    return t[error.kind];
  }
}

/**
 * The part of a W3C trace id (`00-<trace>-<span>-<flags>`) that appears as `TraceId` in the log.
 */
function shortTraceId(traceId: string): string {
  return traceId.split('-')[1] ?? traceId;
}
