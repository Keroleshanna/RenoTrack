import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { Auth, Role } from '../core/auth/auth';
import { I18n, LANG_STORAGE_KEY } from '../core/i18n/i18n';
import { Lang } from '../core/i18n/strings';
import { AppShell } from './app-shell';

/**
 * The main navigation (redesign A): a sidebar on a desktop, a bar at the foot of the screen below 900 px.
 *
 * Which of the two is drawn depends on the window, so what is asserted here holds in both: which links a
 * role gets, in which order, and what "Mehr" opens. That everything fits at each width is measured in a
 * real window by the end-to-end tests.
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
        provideHttpClient(),
        provideHttpClientTesting(),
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
  const links = () => Array.from(host().querySelectorAll<HTMLAnchorElement>('nav a.bar__link'));
  const more = () => host().querySelector<HTMLButtonElement>('.bar__more-button')!;

  it('puts the four daily workspaces in the bar and the rest behind "Mehr"', () => {
    render('admin', 375);
    const bar = Array.from(host().querySelectorAll('nav.bar__nav:not(.bar__nav--more) a'));
    expect(bar.map((link) => link.getAttribute('href'))).toEqual(ADMIN_ROUTES.slice(0, 4));

    const sheet = host().querySelector('#more')!;
    expect(more().getAttribute('aria-expanded')).toBe('false');
    more().click();
    fixture.detectChanges();
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(more().getAttribute('aria-controls')).toBe('more');
    expect(sheet.classList).toContain('bar__more--open');
    expect(sheet.querySelector('.bar__logout')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(more().getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the tab order: search, workspaces, then language, password and logout', () => {
    render('admin', 1024);

    const focusable = Array.from(
      host().querySelectorAll<HTMLElement>('header a[href], header button:not(.bar__more-button)'),
    ).filter((element) => !element.closest('dialog'));
    expect(focusable.map((element) => element.getAttribute('href') ?? element.textContent?.trim())).toEqual([
      'SuchenStrg K',
      // The phone's bell; not displayed, and so not in the tab order, beside the rail (D160).
      '/benachrichtigungen',
      ...ADMIN_ROUTES,
      'DE',
      'EN',
      '/konto/passwort',
      'Abmelden',
    ]);
    expect(host().querySelectorAll('.bar__nav [tabindex], .bar__more [tabindex]').length).withContext('a tabindex reorders focus').toBe(0);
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
    expect(host().querySelector('app-global-search')).toBeNull();
    expect(host().querySelector('.bar__logout')).not.toBeNull();
  });

  it('names both navigation landmarks', () => {
    render('admin', 375);

    const names = Array.from(host().querySelectorAll('nav')).map((nav) => nav.getAttribute('aria-label'));
    expect(names).toEqual(['Hauptnavigation', 'Weitere Bereiche']);
  });
});
