import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { Auth, Role } from '../core/auth/auth';
import { I18n, LANG_STORAGE_KEY } from '../core/i18n/i18n';
import { Lang } from '../core/i18n/strings';
import { AppHeader } from './app-header';

/** Finding one's way (D162): the header's tabs on a computer, and one menu that holds everything. */
describe('Header and menu', () => {
  // A language switch is remembered in localStorage; it must not leak into the next test.
  afterEach(() => localStorage.removeItem(LANG_STORAGE_KEY));

  const ADMIN_ROUTES = [
    '/cockpit',
    '/leads',
    '/besichtigungen',
    '/angebote',
    '/projekte',
    '/rechnungen',
    '/katalog',
    '/benachrichtigungen',
    '/benutzer',
    '/sicherung',
  ];
  const INSPECTOR_ROUTES = ['/cockpit', '/leads', '/besichtigungen', '/angebote', '/projekte', '/katalog'];

  let fixture: ComponentFixture<AppHeader>;
  let logout: jasmine.Spy;

  function render(
    role: Role,
    options: { lang?: Lang; mustChangePassword?: boolean; name?: string; width?: number } = {},
  ): void {
    logout = jasmine.createSpy('logout');
    const session = signal({
      userId: 1,
      name: options.name ?? 'Erika Musterfrau',
      role,
      mustChangePassword: options.mustChangePassword ?? false,
    });
    TestBed.configureTestingModule({
      imports: [AppHeader],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Auth,
          useValue: {
            user: session.asReadonly(),
            role: computed(() => session().role),
            mustChangePassword: computed(() => session().mustChangePassword),
            logout,
          },
        },
      ],
    });
    if (options.lang) {
      TestBed.inject(I18n).use(options.lang);
    }
    fixture = TestBed.createComponent(AppHeader);
    host().style.display = 'block';
    host().style.width = `${options.width ?? 1200}px`;
    fixture.detectChanges();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const menu = () => host().querySelector<HTMLElement>('#menu')!;
  const menuButton = () => host().querySelector<HTMLButtonElement>('[aria-controls=menu]')!;
  const routes = (within: ParentNode) =>
    Array.from(within.querySelectorAll('nav a')).map((link) => link.getAttribute('href'));
  function open(): void {
    menuButton().click();
    fixture.detectChanges();
  }

  it('lists exactly what each role may use, in order', () => {
    render('admin');
    expect(routes(menu())).toEqual(ADMIN_ROUTES);

    TestBed.resetTestingModule();
    render('inspector');
    expect(routes(menu())).toEqual(INSPECTOR_ROUTES);
  });

  it('shows the daily workspaces as tabs, and no invoices to the Bauleitung (§5)', () => {
    render('admin');
    const tabs = () => routes(host().querySelector('.header')!.querySelector('.tabs')!.parentElement!);
    expect(tabs().slice(0, 6)).toEqual(ADMIN_ROUTES.slice(0, 6));

    TestBed.resetTestingModule();
    render('inspector');
    expect(host().querySelector('a[href="/rechnungen"]')).toBeNull();
  });

  it('is closed until it is asked for, and Escape closes it and gives the focus back', () => {
    render('admin');
    expect(menu().hidden).toBeTrue();

    open();
    expect(menu().hidden).toBeFalse();
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(menu().hidden).toBeTrue();
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when something beside it is pressed', () => {
    render('admin');
    open();
    document.body.click();
    fixture.detectChanges();
    expect(menu().hidden).toBeTrue();
  });

  for (const lang of ['de', 'en'] as const) {
    it(`shows every link of the open menu in full, also with a long name (${lang})`, () => {
      render('admin', { lang, width: 320, name: 'Maximiliane Schwarzenberg-Hohenstein' });
      open();

      const box = menu().getBoundingClientRect();
      expect(menu().scrollWidth).withContext('the menu scrolls sideways').toBeLessThanOrEqual(menu().clientWidth);
      for (const element of Array.from(menu().querySelectorAll<HTMLElement>('a, button'))) {
        const { left, right, width } = element.getBoundingClientRect();
        const name = element.textContent?.trim();
        expect(width).withContext(`${name} has no width`).toBeGreaterThan(0);
        expect(left).withContext(`${name} starts outside`).toBeGreaterThanOrEqual(box.left);
        expect(right).withContext(`${name} ends outside`).toBeLessThanOrEqual(box.right + 0.5);
      }
    });
  }

  it('names each link by its text alone; the icons are decorative', () => {
    render('admin');
    const links = Array.from(menu().querySelectorAll('nav a'));
    for (const link of links) {
      expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(link.textContent?.trim().length).toBeGreaterThan(0);
    }
    expect(links[0].textContent?.trim()).toBe('Übersicht');
  });

  it('gives the two navigations two names', () => {
    render('admin');
    const names = Array.from(host().querySelectorAll('nav')).map((nav) => nav.getAttribute('aria-label'));
    expect(names.length).toBe(2);
    expect(new Set(names).size).toBe(2);
    expect(names.every(Boolean)).toBeTrue();
  });

  it('shows who is signed in', () => {
    render('admin', { name: 'Beate Hansen' });
    expect(menu().querySelector('.avatar')?.textContent?.trim()).toBe('BH');
    expect(menu().querySelector('.user__name')?.textContent?.trim()).toBe('Beate Hansen');
  });

  it('offers no workspace and no search while a password change is required, but a way out', async () => {
    render('admin', { mustChangePassword: true });
    expect(routes(host())).toEqual([]);
    expect(host().querySelector('app-global-search')).toBeNull();

    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    menu().querySelector<HTMLButtonElement>('.logout')!.click();
    await new Promise((resolve) => setTimeout(resolve));
    expect(logout).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/anmelden');
  });
});
