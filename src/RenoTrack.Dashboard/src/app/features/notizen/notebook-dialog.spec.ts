import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DE } from '../../core/i18n/de';
import { NotebookDialog } from './notebook-dialog';

/** The notebook beside the visit and the quote that are written from it (**D157**). */
describe('NotebookDialog', () => {
  let fixture: ComponentFixture<NotebookDialog>;
  let http: HttpTestingController;

  const host = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    Array.from(host().querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

  function open(inspectionId: number | null, photoCount = 2): void {
    TestBed.configureTestingModule({
      imports: [NotebookDialog],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotebookDialog);
    fixture.componentRef.setInput('leadId', 7);
    fixture.componentRef.setInput('inspectionId', inspectionId);
    fixture.componentRef.setInput('open', true);
    fixture.detectChanges();

    const photos = Array.from({ length: photoCount }, (_, n) => ({ id: n + 1, caption: null, uploadedAt: '2026-12-26T09:00:00Z' }));
    http.expectOne('/api/v1/leads/7/notebook').flush({ text: 'Bad 2,40', version: 1, updatedAt: null, photos });
    photos.forEach(({ id }) =>
      http.expectOne(`/api/v1/leads/7/notebook/photos/${id}/thumbnail`).flush(new Blob(['x'])),
    );
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('only shows the notebook beside a quote', () => {
    open(null);

    expect(host().textContent).toContain('Bad 2,40');
    expect(host().querySelectorAll('.photo img').length).toBe(2);
    expect(host().querySelector('input[type=checkbox]')).toBeNull();
    expect(button(DE.notebook.takeText)).toBeUndefined();
  });

  it('hands the text to the visit', () => {
    open(5);
    let taken = '';
    fixture.componentInstance.textTaken.subscribe((text) => (taken = text));

    button(DE.notebook.takeText)!.click();

    expect(taken).toBe('Bad 2,40');
  });

  it('copies the chosen photos, in several requests when there are many', () => {
    open(5, 60);
    let finished = 0;
    fixture.componentInstance.photosTaken.subscribe(() => finished++);

    button(DE.notebook.chooseAll)!.click();
    fixture.detectChanges();
    button('Fotos übernehmen (60)')!.click();

    const url = '/api/v1/inspections/5/photos/from-notebook';
    const first = http.expectOne(url);
    expect(first.request.body.photoIds.length).toBe(50);
    first.flush([]);
    expect(finished).toBe(0);
    const second = http.expectOne(url);
    expect(second.request.body.photoIds.length).toBe(10);
    second.flush([]);
    expect(finished).toBe(1);
  });
});
