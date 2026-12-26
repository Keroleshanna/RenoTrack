import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { ApiError } from '../../core/api/api-error';
import { LeadNotebookDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { DraftStore } from '../../core/forms/draft-store';

/**
 * - `saved`: the server has exactly what is on screen.
 * - `saving`: a save is due or on its way.
 * - `offline`: the server cannot be reached; it is tried again by itself.
 * - `refused`: the server said no for another reason; the next key press or `retry` tries again.
 * - `conflict`: someone else changed the text; a person has to decide.
 */
export type NotebookSaveState = 'saved' | 'saving' | 'offline' | 'refused' | 'conflict';

/** Long enough that a sentence is not twenty requests, short enough that nobody waits for it. */
const TYPING_PAUSE_MS = 800;
const RETRY_MS = 8_000;

interface Draft {
  readonly text: string;
  /** The version the text was written on, so an old draft cannot pass for a new one. */
  readonly version: number;
}

/**
 * Saves the text of a notebook by itself while someone is writing (**D157**).
 *
 * Someone on site writes with one hand and loses the connection in the basement. So nothing here waits
 * for a button: every change is kept on the device at once and sent after a short pause, and a save that
 * did not get through is repeated until it does.
 *
 * One request at a time. Text typed while a save is on its way is sent with the next one, on the version
 * the first one returned; two at once would refuse each other.
 *
 * Provided by the page, whose lifetime it shares.
 */
@Injectable()
export class NotebookText {
  private readonly api = inject(RenoTrackApi);
  private readonly drafts = inject(DraftStore);

  private leadId = 0;
  private version = 0;
  private stored = '';
  private sending = false;
  private left = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly text = signal('');
  readonly state = signal<NotebookSaveState>('saved');
  readonly savedAt = signal<string | null>(null);
  /** What the server holds instead, while a person has to decide. */
  readonly theirs = signal<LeadNotebookDto | null>(null);

  /** Leaving now would lose something that the page cannot send by itself. */
  readonly stuck = computed(() => ['offline', 'refused', 'conflict'].includes(this.state()));

  constructor() {
    // The moment the phone is locked or the tab closed: waiting out the pause would be too late.
    const flush = () => document.visibilityState === 'hidden' && this.flush();
    const online = () => this.state() === 'offline' && this.retry();
    document.addEventListener('visibilitychange', flush);
    globalThis.addEventListener('online', online);

    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', flush);
      globalThis.removeEventListener('online', online);
      this.flush();
      this.left = true;
      clearTimeout(this.timer);
    });
  }

  /** Shows the server's notebook, or continues with text from this device that never reached it. */
  open(leadId: number, notebook: LeadNotebookDto): void {
    this.leadId = leadId;
    this.take(notebook);

    const draft = this.readDraft();
    if (!draft || draft.text === notebook.text) {
      this.drafts.clear(this.draftName);
      return;
    }

    this.text.set(draft.text);
    if (draft.version === notebook.version) {
      this.retry();
    } else {
      this.disagree(notebook);
    }
  }

  write(text: string): void {
    this.text.set(text);
    this.drafts.write(this.draftName, JSON.stringify({ text, version: this.version } satisfies Draft));

    if (this.state() !== 'conflict') {
      this.state.set('saving');
      this.schedule(TYPING_PAUSE_MS);
    }
  }

  retry(): void {
    this.state.set('saving');
    this.send();
  }

  /** Overwrites what the server holds, knowingly. */
  keepMine(): void {
    this.version = this.theirs()!.version;
    this.theirs.set(null);
    this.retry();
  }

  takeTheirs(): void {
    this.take(this.theirs()!);
    this.drafts.clear(this.draftName);
  }

  private flush(): void {
    if (this.state() === 'saving' && !this.sending) {
      this.send();
    }
  }

  private send(): void {
    clearTimeout(this.timer);
    if (this.sending) {
      return;
    }

    const text = this.text();
    if (text === this.stored) {
      this.settled();
      return;
    }

    this.sending = true;
    this.api.saveNotebookText(this.leadId, text, this.version).subscribe({
      next: (notebook) => {
        this.sending = false;
        this.version = notebook.version;
        this.stored = notebook.text;
        this.savedAt.set(notebook.updatedAt);

        if (this.text() === text) {
          this.settled();
        } else {
          // Typed on while this was on its way. The draft must name the version it now builds on.
          this.write(this.text());
          if (this.left) {
            this.send();
          }
        }
      },
      error: (error: unknown) => {
        this.sending = false;
        this.failed(error);
      },
    });
  }

  private failed(error: unknown): void {
    const kind = error instanceof ApiError ? error.kind : 'server';

    if (this.left) {
      return; // The draft on this device is what is left of it, and is offered on the next visit.
    }

    if (kind === 'conflict') {
      this.api.notebook(this.leadId).subscribe({
        next: (notebook) => this.disagree(notebook),
        error: () => this.waitForConnection(),
      });
    } else if (kind === 'offline' || kind === 'server' || kind === 'rateLimited') {
      this.waitForConnection();
    } else {
      this.state.set('refused');
    }
  }

  private waitForConnection(): void {
    this.state.set('offline');
    this.schedule(RETRY_MS);
  }

  /** The same text on both sides is no disagreement: a save whose answer was lost ends up here. */
  private disagree(notebook: LeadNotebookDto): void {
    if (notebook.text === this.text()) {
      this.take(notebook);
      this.drafts.clear(this.draftName);
      return;
    }
    this.theirs.set(notebook);
    this.state.set('conflict');
  }

  private take(notebook: LeadNotebookDto): void {
    this.version = notebook.version;
    this.stored = notebook.text;
    this.text.set(notebook.text);
    this.savedAt.set(notebook.updatedAt);
    this.theirs.set(null);
    this.state.set('saved');
  }

  private settled(): void {
    this.drafts.clear(this.draftName);
    this.state.set('saved');
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.send(), delay);
  }

  private get draftName(): string {
    return `notebook.${this.leadId}`;
  }

  private readDraft(): Draft | null {
    try {
      const draft = JSON.parse(this.drafts.read(this.draftName) ?? 'null') as Draft | null;
      return typeof draft?.text === 'string' ? draft : null;
    } catch {
      return null;
    }
  }
}
