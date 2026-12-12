import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../core/auth/auth';
import { I18n, LANG_STORAGE_KEY } from '../core/i18n/i18n';
import { Lang } from '../core/i18n/strings';
import { AppShell } from './app-shell';

/**
 * The main navigation (redesign A): a sidebar on a desktop, a wrapping bar on a phone.
 *
 * Every workspace a role may use must be reachable without a horizontal scroll at any width: at
 * 375 px the old top bar's navigation was 31 px wide, showing part of "Cockpit" with the rest
 * behind a scroll nobody would guess at (pre-live blocker, NEXT_STEPS §8j). Which of the two
 * layouts renders depends on the window, so these tests size the host and assert what holds in both.
 */
describe('AppShell — main navigation', () => {
  // A language switch is remembered in localStorage; it must not leak into the next test.
  afterEach(() => localStorage.removeItem(LANG_STORAGE_KEY));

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
    '/sicherung',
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
  }

  for (const width of [320, 375, 768, 1366]) {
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

  it('keeps the account controls inside the host with a long name', () => {
    for (const width of [320, 375]) {
      TestBed.resetTestingModule();
      render('admin', width, { name: 'Maximiliane Schwarzenberg-Hohenstein' });

      const right = host().getBoundingClientRect().left + width + 0.5;
      for (const selector of ['.bar__mark', '.bar__lang', '.bar__account', '.bar__logout']) {
        const box = host().querySelector<HTMLElement>(selector)!.getBoundingClientRect();
        expect(box.width).withContext(`${selector} is not rendered`).toBeGreaterThan(0);
        expect(box.right).withContext(`${selector} is off screen at ${width} px`).toBeLessThanOrEqual(right);
      }
    }
  });

  it('keeps the tab order: workspaces, then language, password and logout', () => {
    render('admin', 1024);

    const focusable = Array.from(host().querySelectorAll<HTMLElement>('a[href], button'));
    expect(focusable.map((element) => element.getAttribute('href') ?? element.textContent?.trim())).toEqual([
      ...ADMIN_ROUTES,
      'DE',
      'EN',
      '/konto/passwort',
      'Abmelden',
    ]);
    expect(host().querySelectorAll('[tabindex]').length).withContext('a tabindex reorders focus').toBe(0);
  });

  it('links each role to exactly its workspaces, in order', () => {
    render('admin', 375);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(ADMIN_ROUTES);

    TestBed.resetTestingModule();
    render('inspector', 375);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(INSPECTOR_ROUTES);
  });

  it('names each link by its text alone; the icons are decorative', () => {
    render('admin', 1024);

    for (const link of links()) {
      expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(link.textContent?.trim().length).toBeGreaterThan(0);
    }
    expect(links()[0].textContent?.trim()).toBe('Cockpit');
  });

  it('shows the signed-in user as initials and role', () => {
    render('admin', 1024, { name: 'Beshou Hanna' });

    expect(host().querySelector('.bar__avatar')?.textContent?.trim()).toBe('BH');
    expect(host().querySelector('.bar__user-name')?.textContent?.trim()).toBe('Beshou Hanna');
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
