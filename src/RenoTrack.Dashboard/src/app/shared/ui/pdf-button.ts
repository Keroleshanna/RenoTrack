import { HttpResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Observable } from 'rxjs';

import { ErrorMessages } from '../../core/api/error-messages';
import { I18n } from '../../core/i18n/i18n';
import { DocumentDownload, fileNameFromContentDisposition } from './document-download';
import { Notifier } from './notifier';

/** Fetches a document the server renders or keeps. Whether there is one is the owner's question. */
@Component({
  selector: 'app-pdf-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="rt-button" [disabled]="loading()" (click)="load()">{{ t().sheet.pdf }}</button>
  `,
})
export class PdfButton {
  readonly source = input.required<Observable<HttpResponse<Blob>>>();
  /** Without the extension; used when the server names no file. */
  readonly name = input.required<string>();

  private readonly download = inject(DocumentDownload);
  private readonly errors = inject(ErrorMessages);
  private readonly notifier = inject(Notifier);
  protected readonly t = inject(I18n).t;
  protected readonly loading = signal(false);

  protected load(): void {
    this.loading.set(true);
    this.source().subscribe({
      next: (response) => {
        this.loading.set(false);
        if (response.body) {
          this.download.save(
            response.body,
            fileNameFromContentDisposition(response.headers.get('Content-Disposition'), `${this.name()}.pdf`),
          );
        }
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.notifier.error(this.errors.for(error));
      },
    });
  }
}
