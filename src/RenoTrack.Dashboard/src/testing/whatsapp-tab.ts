import { DocumentDownload } from '../app/shared/ui/document-download';

/** Stands in for the tab that is opened for WhatsApp, so that no test leaves the page (D163). */
export function whatsAppTab(): { opener: unknown; closed: boolean; location: { href: string } } {
  const tab = {
    opener: window as unknown,
    closed: false,
    location: { href: '' },
    document: { title: '', body: { textContent: '' } },
    close(): void {
      this.closed = true;
    },
  };
  spyOn(window, 'open').and.returnValue(tab as unknown as Window);
  return tab;
}

/** Keeps the PDF that goes with the message from being saved by the test runner (D164). */
export function savedPdf(): jasmine.Spy {
  return spyOn(DocumentDownload.prototype, 'save');
}

export const PDF = new Blob(['%PDF-'], { type: 'application/pdf' });
