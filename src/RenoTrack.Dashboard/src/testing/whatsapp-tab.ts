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
