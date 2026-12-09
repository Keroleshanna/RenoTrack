import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../core/auth/auth';
import { I18n } from '../core/i18n/i18n';
import { Lang } from '../core/i18n/strings';
import { AppShell } from './app-shell';

/**
 * The top bar's main navigation. Every workspace a role may use must be reachable on a phone
 * without a horizontal scroll: at 375 px the navigation used to be 31 px wide, showing part of
 * "Cockpit" with the rest behind a scroll nobody would guess at (pre-live blocker, NEXT_STEPS §8j).
 *
 * The narrow layout is a container query on the bar, so these tests size the host element and
 * measure the real rendered layout with the application's global styles.
 */
describe('AppShell — main navigation', () => {
  const ADMIN_ROUTES = [
    '/cockpit',
    '/leads',
    '/besichtigungen',
    '/angebote',
    '/rechnungen',
    '/projekte',
    '/katalog',
    '/benachrichtigungen',
    '/benutzer',
  ];
  const INSPECTOR_ROUTES = ['/cockpit', '/leads', '/besichtigungen', '/angebote', '/projekte', '/katalog'];

  let fixture: ComponentFixture<AppShell>;

  function render(
    role: Role,
    width: number,
    options: { lang?: Lang; mustChangePassword?: boolean; name?: string } = {},
  ): void {
    const session = signal({
      userId: 1,
      name: options.name ?? 'Erika Musterfrau',
      role,
      mustChangePassword: options.mustChangePassword ?? false,
    });

    TestBed.configureTestingModule({
      imports: [AppShell],
      providers: [
        provideRouter([]),
        {
          provide: Auth,
          useValue: {
            user: session.asReadonly(),
            role: computed(() => session().role),
            mustChangePassword: computed(() => session().mustChangePassword),
            logout: () => undefined,
          },
        },
      ],
    });

    if (options.lang) {
      TestBed.inject(I18n).use(options.lang);
    }

    fixture = TestBed.createComponent(AppShell);
    const host = fixture.nativeElement as HTMLElement;
    host.style.display = 'block';
    host.style.width = `${width}px`;
    fixture.detectChanges();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const nav = () => host().querySelector<HTMLElement>('nav.bar__nav')!;
  const links = () => Array.from(nav().querySelectorAll<HTMLAnchorElement>('a.bar__link'));
  const rect = (selector: string) => host().querySelector<HTMLElement>(selector)!.getBoundingClientRect();

  function expectEveryLinkVisible(width: number): void {
    const hostBox = host().getBoundingClientRect();
    const navBox = nav().getBoundingClientRect();

    expect(nav().scrollWidth).withContext('navigation scrolls horizontally').toBeLessThanOrEqual(nav().clientWidth);
    for (const link of links()) {
      const box = link.getBoundingClientRect();
      const name = link.textContent?.trim();
      expect(box.width).withContext(`${name} has no width`).toBeGreaterThan(0);
      expect(box.left).withContext(`${name} starts outside the navigation`).toBeGreaterThanOrEqual(navBox.left);
      expect(box.right).withContext(`${name} ends outside the navigation`).toBeLessThanOrEqual(navBox.right + 0.5);
      expect(box.right).withContext(`${name} ends outside ${width} px`).toBeLessThanOrEqual(hostBox.left + width + 0.5);
    }

    const inner = host().querySelector<HTMLElement>('.bar__inner')!;
    expect(inner.scrollWidth).withContext('the bar is wider than the screen').toBeLessThanOrEqual(inner.clientWidth);
  }

  for (const width of [375, 768]) {
    for (const lang of ['de', 'en'] as const) {
      it(`shows every Admin workspace at ${width} px (${lang}) without horizontal scrolling`, () => {
        render('admin', width, { lang });

        expect(links().length).toBe(ADMIN_ROUTES.length);
        expectEveryLinkVisible(width);
      });

      it(`shows every Bauleitung workspace at ${width} px (${lang}) without horizontal scrolling`, () => {
        render('inspector', width, { lang });

        expect(links().length).toBe(INSPECTOR_ROUTES.length);
        expectEveryLinkVisible(width);
      });
    }
  }

  it('keeps the account controls in the first row at 375 px, with the navigation beneath them', () => {
    render('admin', 375);

    const navTop = nav().getBoundingClientRect().top;
    for (const selector of ['.bar__mark', '.bar__lang', '.bar__account', '.bar__logout']) {
      const box = rect(selector);
      expect(box.width).withContext(`${selector} is not rendered`).toBeGreaterThan(0);
      expect(box.bottom).withContext(`${selector} overlaps the navigation`).toBeLessThanOrEqual(navTop);
      expect(box.right).withContext(`${selector} is off screen`).toBeLessThanOrEqual(host().getBoundingClientRect().left + 375 + 0.5);
    }
  });

  it('keeps the single-row desktop bar where everything fits', () => {
    render('inspector', 1366);

    const bar = rect('.bar__inner');
    const navBox = nav().getBoundingClientRect();
    const logout = rect('.bar__logout');

    expect(bar.height).toBe(56);
    expect(navBox.top).toBeLessThan(logout.bottom);
    expect(logout.top).toBeLessThan(navBox.bottom);
    expectEveryLinkVisible(1366);
  });

  /*
   * From 900 px the navigation sits in the bar's single row and wraps there when its links do not
   * fit. Whether they fit depends on the role's links, the language and the user's name, so the
   * range is swept for all of them; a scrolling navigation hid Admin links at every width up to
   * 1440 px, and at 1920 px for a longer name.
   */
  describe('from 900 px', () => {
    const WIDTHS = [900, 1024, 1152, 1280, 1366, 1440, 1600, 1920];
    const NAMES = { normal: 'Erika Musterfrau', long: 'Maximiliane Schwarzenberg-Hohenstein' };

    const linkLines = () => new Set(links().map((link) => Math.round(link.getBoundingClientRect().top))).size;
    const centre = (box: DOMRect) => box.top + box.height / 2;

    function expectStableBar(width: number): void {
      expectEveryLinkVisible(width);

      const hostRight = host().getBoundingClientRect().left + width + 0.5;
      for (const element of Array.from(host().querySelectorAll<HTMLElement>('.bar *'))) {
        expect(element.getBoundingClientRect().right)
          .withContext(`${element.className} overflows ${width} px`)
          .toBeLessThanOrEqual(hostRight);
      }

      // The brand and the account controls stay in one row, centred on the bar however tall it is.
      const barCentre = centre(rect('.bar__inner'));
      for (const selector of ['.bar__brand', '.bar__lang', '.bar__user', '.bar__account', '.bar__logout']) {
        expect(Math.abs(centre(rect(selector)) - barCentre))
          .withContext(`${selector} at ${width} px is off centre`)
          .toBeLessThanOrEqual(1);
      }

      // One line of links is exactly the old 56 px bar; only a wrapped navigation makes it taller.
      const height = rect('.bar__inner').height;
      if (linkLines() === 1) {
        expect(height).withContext(`single row at ${width} px`).toBe(56);
      } else {
        expect(height).withContext(`wrapped navigation at ${width} px`).toBeGreaterThan(56);
      }
    }

    for (const role of ['admin', 'inspector'] as const) {
      for (const lang of ['de', 'en'] as const) {
        for (const [kind, name] of Object.entries(NAMES)) {
          it(`never hides a ${role} link (${lang}, ${kind} name) between 900 and 1920 px`, () => {
            for (const width of WIDTHS) {
              TestBed.resetTestingModule();
              render(role, width, { lang, name });

              expect(links().length).toBe((role === 'admin' ? ADMIN_ROUTES : INSPECTOR_ROUTES).length);
              expectStableBar(width);
            }
          });
        }
      }
    }

    it('stays a single 56 px row where the links fit', () => {
      const cases: [Role, Lang, number][] = [
        ['inspector', 'de', 1366],
        ['inspector', 'de', 1920],
        ['admin', 'en', 1440],
        ['admin', 'en', 1920],
      ];
      for (const [role, lang, width] of cases) {
        TestBed.resetTestingModule();
        render(role, width, { lang });

        expect(linkLines()).withContext(`${role} ${lang} ${width} px`).toBe(1);
        expect(rect('.bar__inner').height).withContext(`${role} ${lang} ${width} px`).toBe(56);
      }
    });

    it('wraps the navigation where the links do not fit, hiding none', () => {
      const cases: [Role, string, number][] = [
        ['admin', NAMES.normal, 1024],
        ['admin', NAMES.normal, 1280],
        ['admin', NAMES.long, 1920],
        ['inspector', NAMES.long, 900],
      ];
      for (const [role, name, width] of cases) {
        TestBed.resetTestingModule();
        render(role, width, { name });

        expect(linkLines()).withContext(`${role} ${name} ${width} px`).toBeGreaterThan(1);
        expectStableBar(width);
      }
    });
  });

  it('keeps the tab order: workspaces, then language, password and logout', () => {
    for (const width of [375, 1024, 1920]) {
      TestBed.resetTestingModule();
      render('admin', width);

      const focusable = Array.from(host().querySelectorAll<HTMLElement>('a[href], button'));
      expect(focusable.map((element) => element.getAttribute('href') ?? element.textContent?.trim())).toEqual([
        ...ADMIN_ROUTES,
        'DE',
        'EN',
        '/konto/passwort',
        'Abmelden',
      ]);
      expect(host().querySelectorAll('[tabindex]').length).withContext('a tabindex reorders focus').toBe(0);
    }
  });

  it('links each role to exactly its workspaces, in order', () => {
    render('admin', 375);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(ADMIN_ROUTES);

    TestBed.resetTestingModule();
    render('inspector', 375);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(INSPECTOR_ROUTES);
  });

  it('offers no workspace while a password change is required', () => {
    render('admin', 375, { mustChangePassword: true });

    expect(links().length).toBe(0);
    expect(host().querySelector('.bar__logout')).not.toBeNull();
  });

  it('names the navigation landmark', () => {
    render('admin', 375);

    expect(nav().getAttribute('aria-label')).toBe('Hauptnavigation');
  });
});
