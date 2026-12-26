import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { NewsDto } from '../api/contracts';
import { Auth, Role } from '../auth/auth';
import { NEWS_REFRESH_MS, News } from './news';

const news = (unseen: number): NewsDto => ({
  asOf: '2026-12-26T02:00:00.1234567Z',
  unseen,
  unseenLeads: unseen,
  unseenAcceptances: 0,
  items: [],
});

describe('News — the number on the badge (D160)', () => {
  const role = signal<Role | null>(null);
  let service: News;
  let http: HttpTestingController;

  beforeEach(() => {
    jasmine.clock().install();
    role.set(null);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Auth, useValue: { role, mustChangePassword: () => false } },
      ],
    });
    service = TestBed.inject(News);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    jasmine.clock().uninstall();
  });

  /** As after a reload: the service exists before it is known who is there. */
  function restoreSession(as: Role): void {
    TestBed.tick();
    http.expectNone('/api/v1/news');
    role.set(as);
    TestBed.tick();
  }

  it('asks as soon as the session is restored, then every minute', () => {
    restoreSession('admin');
    http.expectOne('/api/v1/news').flush(news(1));
    expect(service.badge()).toBe('1');

    jasmine.clock().tick(NEWS_REFRESH_MS);
    http.expectOne('/api/v1/news').flush(news(120));
    expect(service.badge()).toBe('99+');
  });

  it('keeps the last number when a request fails, and goes on asking', () => {
    restoreSession('admin');
    http.expectOne('/api/v1/news').flush(news(3));
    jasmine.clock().tick(NEWS_REFRESH_MS);
    http.expectOne('/api/v1/news').flush(null, { status: 503, statusText: 'Unavailable' });
    expect(service.unseen()).toBe(3);

    jasmine.clock().tick(NEWS_REFRESH_MS);
    http.expectOne('/api/v1/news').flush(news(4));
    expect(service.unseen()).toBe(4);
  });

  it('never asks for site management, and shows them no number of before', () => {
    restoreSession('admin');
    http.expectOne('/api/v1/news').flush(news(3));

    role.set('inspector');
    TestBed.tick();
    jasmine.clock().tick(NEWS_REFRESH_MS);
    http.expectNone('/api/v1/news');
    expect(service.unseen()).toBe(0);
  });

  it('says what was shown was seen, with the server time unchanged, and reads the number again', () => {
    restoreSession('admin');
    http.expectOne('/api/v1/news').flush(news(2));
    service.markSeen(news(2));

    const seen = http.expectOne('/api/v1/news/seen');
    expect(seen.request.body).toEqual({ seenThrough: '2026-12-26T02:00:00.1234567Z' });
    seen.flush(null);
    http.expectOne('/api/v1/news').flush(news(0));
    expect(service.unseen()).toBe(0);
  });

  it('writes nothing when there was nothing new', () => {
    service.markSeen(news(0));
    http.expectNone('/api/v1/news/seen');
    expect(service.unseen()).toBe(0);
  });
});
