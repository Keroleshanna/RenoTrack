import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';

import { LeadNotebookDto } from '../../core/api/contracts';
import { Auth } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { NotebookText } from './notebook-text';

@Component({ template: '', providers: [NotebookText] })
class Page {}

/** The notebook saves itself. What counts is that no sentence is ever lost on the way (**D157**). */
describe('NotebookText', () => {
  const URL = '/api/v1/leads/7/notebook';
  let http: HttpTestingController;
  let note: NotebookText;

  const notebook = (text: string, version: number): LeadNotebookDto => ({
    text,
    version,
    updatedAt: version ? '2026-12-26T09:00:00Z' : null,
    photos: [],
  });

  function create(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        NotebookText,
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { user: () => ({ userId: 3 }), token: null, hasStoredRefreshToken: false } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    note = TestBed.inject(NotebookText);
  }

  function expectSave(text: string, expectedVersion: number) {
    const save = http.expectOne({ method: 'PUT', url: URL });
    expect(save.request.body).toEqual({ text, expectedVersion });
    return save;
  }

  beforeEach(() => {
    sessionStorage.clear();
    create();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    sessionStorage.clear();
  });

  it('sends what was written after a short pause, in one request', fakeAsync(() => {
    note.open(7, notebook('', 0));
    note.write('Bad');
    tick(500);
    note.write('Bad 2,40');
    http.expectNone(URL);
    tick(800);

    expect(note.state()).toBe('saving');
    expectSave('Bad 2,40', 0).flush(notebook('Bad 2,40', 1));
    expect(note.state()).toBe('saved');
  }));

  it('sends what was typed meanwhile on the version the first save returned', fakeAsync(() => {
    note.open(7, notebook('', 0));
    note.write('eins');
    tick(800);
    note.write('eins zwei');
    tick(5000);
    expectSave('eins', 0).flush(notebook('eins', 1));
    expect(note.state()).toBe('saving');
    tick(800);

    expectSave('eins zwei', 1).flush(notebook('eins zwei', 2));
    expect(note.state()).toBe('saved');
  }));

  it('tries again by itself while there is no connection', fakeAsync(() => {
    note.open(7, notebook('', 0));
    note.write('Keller');
    tick(800);
    expectSave('Keller', 0).error(new ProgressEvent('error'));
    expect(note.state()).toBe('offline');
    expect(note.stuck()).toBeTrue();

    tick(8000);
    expectSave('Keller', 0).flush(notebook('Keller', 1));
    expect(note.state()).toBe('saved');
  }));

  it('keeps text that never reached the server for the next visit', fakeAsync(() => {
    note.open(7, notebook('', 0));
    note.write('Keller');
    tick(800);
    expectSave('Keller', 0).error(new ProgressEvent('error'));

    create();
    note.open(7, notebook('', 0));
    expect(note.text()).toBe('Keller');
    expectSave('Keller', 0).flush(notebook('Keller', 1));
    expect(note.state()).toBe('saved');
  }));

  it('lets a person decide when the text was changed elsewhere', fakeAsync(() => {
    note.open(7, notebook('alt', 1));
    note.write('vom Handy');
    tick(800);
    expectSave('vom Handy', 1).flush(null, { status: 409, statusText: 'Conflict' });
    http.expectOne({ method: 'GET', url: URL }).flush(notebook('vom Büro', 2));

    expect(note.state()).toBe('conflict');
    expect(note.text()).toBe('vom Handy');
    note.write('vom Handy!');
    tick(5000); // Nothing is sent behind the open question.

    note.keepMine();
    expectSave('vom Handy!', 2).flush(notebook('vom Handy!', 3));
    expect(note.state()).toBe('saved');
  }));

  it('takes the other text over and forgets its own when asked to', fakeAsync(() => {
    note.open(7, notebook('alt', 1));
    note.write('vom Handy');
    tick(800);
    expectSave('vom Handy', 1).flush(null, { status: 409, statusText: 'Conflict' });
    http.expectOne({ method: 'GET', url: URL }).flush(notebook('vom Büro', 2));

    note.takeTheirs();

    expect(note.text()).toBe('vom Büro');
    create();
    note.open(7, notebook('vom Büro', 2));
    expect(note.text()).toBe('vom Büro');
  }));

  it('sees no conflict in a save whose answer was lost', fakeAsync(() => {
    note.open(7, notebook('', 0));
    note.write('Bad');
    tick(800);
    expectSave('Bad', 0).flush(null, { status: 409, statusText: 'Conflict' });
    http.expectOne({ method: 'GET', url: URL }).flush(notebook('Bad', 1));

    expect(note.state()).toBe('saved');
  }));

  it('sends the last words when the page is left at once', fakeAsync(() => {
    // As on the page: provided by a component, and gone with it.
    const page = TestBed.createComponent(Page);
    const text = page.debugElement.injector.get(NotebookText);
    text.open(7, notebook('', 0));
    text.write('schnell weg');
    page.destroy();

    expectSave('schnell weg', 0).flush(notebook('schnell weg', 1));
    tick(10_000);
  }));
});
