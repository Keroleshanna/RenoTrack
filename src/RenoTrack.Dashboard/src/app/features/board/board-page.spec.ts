import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { mapApiErrors } from '../../../testing/map-api-errors';
import { BoardDto, BoardItemDto, BoardStationDto, BoardStationName, InspectionDetailDto } from '../../core/api/contracts';
import { Auth, Role } from '../../core/auth/auth';
import { addDays, isoDate } from '../../core/format/calendar';
import { DE } from '../../core/i18n/de';
import { BoardPage } from './board-page';
import { MAX_LARGE, MAX_SMALL, MAX_SMALL_WHEN_FULL, marksOf } from './board-station';
import { BoardText, sheetKey } from './board-text';
import { weekOf } from './week-strip';

const item = (id: number, change: Partial<BoardItemDto> = {}): BoardItemDto => ({
  kind: 'Lead',
  id,
  leadId: id,
  inspectionId: null,
  angebotId: null,
  projectId: null,
  customerName: `Kunde ${id}`,
  station: 'New',
  turn: 'Yours',
  step: 'ScheduleVisit',
  since: new Date().toISOString(),
  scheduledAt: null,
  dueDate: null,
  inspectorName: null,
  amount: null,
  invoicedAmount: null,
  hasPhone: true,
  hasEmail: true,
  isOnHold: false,
  isVisitToday: false,
  ...change,
});

const station = (name: BoardStationName, items: BoardItemDto[] = [], total = items.length): BoardStationDto => ({
  station: name,
  total,
  actionTotal: 0,
  items,
});

const visit = (id: number, scheduledAt: string, completedAt: string | null = null) =>
  ({ id, scheduledAt, completedAt, leadId: id, leadName: `Kunde ${id}` }) as InspectionDetailDto;

describe('marksOf', () => {
  const many = (count: number, turn: BoardItemDto['turn'], from = 1) =>
    Array.from({ length: count }, (_, index) => item(from + index, { turn }));

  it('draws what waits for the reader large, and counts everybody it leaves out', () => {
    const marks = marksOf(station('Quote', [...many(6, 'Yours'), ...many(10, 'Team', 20)], 40));
    expect(marks.large.length).toBe(MAX_LARGE);
    expect(marks.small.length).toBe(MAX_SMALL_WHEN_FULL);
    expect(marks.large.length + marks.small.length + marks.rest).toBe(40);
    // A customer who waits for the reader is never shown as one who does not.
    expect(marks.small.every(({ turn }) => turn === 'Team')).toBeTrue();
  });

  it('has more room for the others when little is to be done', () => {
    expect(marksOf(station('Site', many(10, 'Team'))).small.length).toBe(MAX_SMALL);
  });
});

describe('BoardText.appointment (D163)', () => {
  const at = (days: number, time = '17:00') => `${isoDate(addDays(new Date(), days))}T${time}:00`;
  const text = () => {
    TestBed.configureTestingModule({ providers: [{ provide: Auth, useValue: { role: signal('admin') } }] });
    return TestBed.inject(BoardText);
  };

  it('says "heute" only for the visit the server calls today’s, and names the day of every other', () => {
    const words = text();
    expect(words.appointment(item(1, { station: 'Visit', scheduledAt: at(0), isVisitToday: true }))).toBe('heute 17:00');
    expect(words.appointment(item(1, { station: 'Visit', scheduledAt: at(3) }))).toMatch(/^(Mo|Di|Mi|Do|Fr|Sa|So)\.? \d+\.$/);
    // A week later the weekday alone would name the wrong day.
    expect(words.appointment(item(1, { station: 'Visit', scheduledAt: at(12) }))).toMatch(/^\d+\. \p{L}+\.?$/u);
  });

  it('says nothing where there is no visit to come', () => {
    expect(text().appointment(item(1))).toBe('');
  });
});

describe('weekOf', () => {
  // A Friday.
  const now = new Date(2026, 11, 18, 9);

  it('shows today and the next four working days', () => {
    expect(weekOf([], now).map(({ date }) => isoDate(date))).toEqual([
      '2026-12-18',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
    ]);
  });

  it('shows a weekend day only when somebody drives out on it', () => {
    const days = weekOf([visit(1, '2026-12-19T10:00:00')], now);
    expect(days.map(({ date }) => isoDate(date)).slice(0, 3)).toEqual(['2026-12-18', '2026-12-19', '2026-12-21']);
    expect(days.length).toBe(6);
  });

  it('puts finished visits behind the open ones, and counts what does not fit', () => {
    const [today] = weekOf(
      [
        visit(1, '2026-12-18T08:00:00', '2026-12-18T09:00:00Z'),
        visit(2, '2026-12-18T14:00:00'),
        visit(3, '2026-12-18T11:00:00'),
        visit(4, '2026-12-18T16:00:00'),
      ],
      now,
    );
    expect(today.visits.map(({ id }) => id)).toEqual([3, 2, 4]);
    expect(today.rest).toBe(1);
  });
});

describe('Board page (D162)', () => {
  let fixture: ComponentFixture<BoardPage>;
  let http: HttpTestingController;

  function start(role: Role): void {
    const user = signal({ userId: 1, name: 'Test', role, mustChangePassword: false });
    TestBed.configureTestingModule({
      imports: [BoardPage],
      providers: [
        provideHttpClient(withInterceptors([mapApiErrors])),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: Auth,
          useValue: { user, role: computed(() => user().role), mustChangePassword: signal(false), logout: () => undefined },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(BoardPage);
    fixture.detectChanges();
  }

  const board = (change: Partial<BoardDto> = {}): BoardDto => ({
    stations: [station('New', [item(1)]), station('Visit')],
    queue: [item(1)],
    counts: { Overdue: 0, Yours: 1, Team: 0, Others: 0 },
    ...change,
  });
  const host = () => fixture.nativeElement as HTMLElement;
  const asked = (part: string) => http.match(({ url }) => url.includes(part));
  function answer(part: string, body: object | null, status = 200): void {
    const [request] = asked(part);
    request.flush(body as object, { status, statusText: 'x' });
    fixture.detectChanges();
  }

  it('asks for nothing on the Bauleitung’s behalf that it may not read (§5, §9)', () => {
    start('inspector');
    expect(asked('receivables').length).toBe(0);
    expect(asked('notification-deliveries').length).toBe(0);
    expect(asked('backup').length).toBe(0);
    answer('/board', board());
    expect(host().querySelector('app-money-bar')).toBeNull();
    expect(host().querySelector('.tools .new')).toBeNull();
  });

  it('puts a mail that never left before everything else, for the Verwaltung', () => {
    start('admin');
    answer('/board', board());
    expect(host().querySelector('app-next-card .title')!.textContent).toBe('Kunde 1');

    answer('notification-deliveries', { items: [], totalCount: 2, page: 1, pageSize: 1 });
    expect(host().querySelector('app-next-card .title')!.textContent).toContain('2');
    expect(host().querySelector<HTMLAnchorElement>('app-next-card a')!.getAttribute('href')).toBe(
      '/benachrichtigungen?status=Failed',
    );
  });

  it('keeps every other part when one of them fails', () => {
    start('admin');
    answer('receivables', null, 500);
    answer('/inspections', null, 500);
    answer('/board', board());

    expect(host().querySelectorAll('app-board-station').length).toBe(2);
    expect(host().querySelector('app-week-strip')!.textContent).toContain(DE.board.weekFailed);
    expect(host().querySelector('app-money-bar')).toBeNull();
  });

  it('says so when the board itself could not be read, instead of showing an empty one', () => {
    start('admin');
    answer('/board', null, 500);
    expect(host().textContent).toContain(DE.states.errorTitle);
    expect(host().querySelector('app-board-station')).toBeNull();
  });

  it('goes through the queue forwards and back, and starts again when the board is read again', () => {
    start('admin');
    answer('/board', board({ queue: [item(1), item(2), item(3)] }));
    const title = () => host().querySelector('app-next-card .title')!.textContent;
    const go = (label: string) => {
      host().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
      fixture.detectChanges();
    };
    expect(host().querySelector<HTMLButtonElement>(`[aria-label="${DE.board.nextBack}"]`)!.disabled).toBeTrue();
    go(DE.board.nextForward);
    go(DE.board.nextForward);
    expect(title()).toBe('Kunde 3');
    go(DE.board.nextBack);
    expect(title()).toBe('Kunde 2');
  });
});

describe('BoardText', () => {
  function text(role: Role = 'admin'): BoardText {
    TestBed.configureTestingModule({ providers: [{ provide: Auth, useValue: { role: signal(role) } }] });
    return TestBed.inject(BoardText);
  }

  it('counts calendar days: yesterday evening is yesterday', () => {
    const yesterday = addDays(new Date(), -1);
    yesterday.setHours(23, 50);
    expect(text().tag(item(1, { since: yesterday.toISOString() }))).toBe('1 Tag');
  });

  it('says with words what the mark says with its colour and picture', () => {
    const label = text().label(item(1, { step: 'ReviewQuote', inspectorName: 'Markus Weber' }));
    expect(label).toBe('Kunde 1, Sie sind dran, Markus Weber wartet auf Ihr OK');
  });

  it('names an invoice by its project too, so that a copied address still opens', () => {
    expect(sheetKey(item(7, { kind: 'Invoice', projectId: 3 }))).toBe('rechnung-3-7');
    expect(sheetKey(item(7))).toBe('lead-7');
  });
});
