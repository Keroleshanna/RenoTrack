import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { AuthResponseDto, StaffAccountDto } from '../../core/api/contracts';
import { Auth } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { UsersPage } from './users-page';

/**
 * `/benutzer` (D117): controls only on Inspector rows, the role never sent, open work read before
 * deactivation, every write followed by a re-read, and a refusal mapped by status — never by the
 * server's English detail.
 */
describe('UsersPage', () => {
  const admin: AuthResponseDto = {
    accessToken: 'access-1',
    accessTokenExpiresAt: '2026-12-01T12:15:00Z',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: '2026-12-08T12:00:00Z',
    userId: 1,
    name: 'A. Verwaltung',
    email: 'a@renotrack.test',
    role: 'Admin',
    mustChangePassword: false,
  };

  const accounts: StaffAccountDto[] = [
    account(1, 'A. Verwaltung', 'Admin', true),
    account(2, 'B. Aktiv', 'Inspector', true),
    account(3, 'C. Gesperrt', 'Inspector', false),
  ];

  function account(
    id: number,
    name: string,
    role: StaffAccountDto['role'],
    isActive: boolean,
  ): StaffAccountDto {
    return {
      id,
      name,
      email: `${id}@renotrack.test`,
      role,
      isActive,
      mustChangePassword: false,
      createdAt: '2026-11-30T10:00:00Z',
    };
  }

  let http: HttpTestingController;
  let fixture: ComponentFixture<UsersPage>;
  let root: HTMLElement;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [UsersPage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(Auth).login('a@renotrack.test', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush(admin);

    fixture = TestBed.createComponent(UsersPage);
    fixture.detectChanges();
    http.expectOne('/api/v1/users/accounts').flush(accounts);
    fixture.detectChanges();
    root = fixture.nativeElement;
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function row(name: string): HTMLTableRowElement {
    return Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr')).find((tr) =>
      tr.textContent?.includes(name),
    )!;
  }

  function buttons(tr: HTMLElement): string[] {
    return Array.from(tr.querySelectorAll('button')).map((b) => b.textContent!.trim());
  }

  function click(container: HTMLElement, label: string): void {
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent!.trim() === label)!
      .click();
    fixture.detectChanges();
  }

  function dialog(heading: string): HTMLElement {
    return Array.from(root.querySelectorAll<HTMLElement>('dialog')).find((d) =>
      d.querySelector('h2')?.textContent?.includes(heading),
    )!;
  }

  it('offers no control on an Admin account', () => {
    expect(buttons(row('A. Verwaltung'))).toEqual([]);
    expect(row('A. Verwaltung').textContent).toContain('Nur über das Werkzeug');
  });

  it('offers reset and deactivate on an active Inspector, reactivate on an inactive one', () => {
    expect(buttons(row('B. Aktiv'))).toEqual(['Passwort zurücksetzen', 'Sperren', 'Löschen']);
    expect(buttons(row('C. Gesperrt'))).toEqual(['Entsperren', 'Löschen']);
  });

  it('creates an Inspector without ever sending a role, then re-reads', () => {
    click(root, 'Bauleitung anlegen');
    const create = dialog('Konto für die Bauleitung anlegen');

    const password = create.querySelector<HTMLInputElement>('#user-password')!.value;
    expect(password.length).toBeGreaterThanOrEqual(12);

    for (const [id, value] of [
      ['user-name', 'D. Neu'],
      ['user-email', 'd@renotrack.test'],
    ]) {
      const input = create.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    click(create, 'Anlegen');

    const request = http.expectOne('/api/v1/users/inspectors');
    expect(Object.keys(request.request.body).sort()).toEqual(['email', 'name', 'temporaryPassword']);
    request.flush(account(4, 'D. Neu', 'Inspector', true), { status: 201, statusText: 'Created' });
    fixture.detectChanges();

    http.expectOne('/api/v1/users/accounts').flush(accounts);
    // The temporary password is forgotten once the dialog closes.
    expect(create.querySelector<HTMLInputElement>('#user-password')!.value).toBe('');
  });

  it('keeps the create dialog open on a taken address, with a message chosen by status', () => {
    click(root, 'Bauleitung anlegen');
    const create = dialog('Konto für die Bauleitung anlegen');
    for (const [id, value] of [
      ['user-name', 'D. Neu'],
      ['user-email', '2@renotrack.test'],
    ]) {
      const input = create.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    click(create, 'Anlegen');

    http
      .expectOne('/api/v1/users/inspectors')
      .flush(
        { status: 409, detail: 'An account with this email already exists.' },
        { status: 409, statusText: 'Conflict' },
      );
    fixture.detectChanges();

    expect(create.textContent).toContain('Es gibt bereits ein Konto mit dieser E-Mail-Adresse.');
    expect(create.textContent).not.toContain('An account with this email already exists.');
  });

  it('reads the open work before deactivating and shows it', () => {
    click(row('B. Aktiv'), 'Sperren');
    http
      .expectOne('/api/v1/users/2/open-work')
      .flush({ openLeads: 3, openInspections: 1, activeAngebote: 2 });
    fixture.detectChanges();

    const confirm = dialog('Konto sperren?');
    expect(confirm.textContent).toContain('Offene Anfragen');
    expect(confirm.querySelectorAll('dd')[0].textContent).toBe('3');

    click(confirm, 'Sperren');
    http.expectOne('/api/v1/users/2/deactivate').flush(account(2, 'B. Aktiv', 'Inspector', false));
    http.expectOne('/api/v1/users/accounts').flush(accounts);
  });

  it('closes and re-reads when a deactivation is refused as stale', () => {
    click(row('B. Aktiv'), 'Sperren');
    http.expectOne('/api/v1/users/2/open-work').flush({ openLeads: 0, openInspections: 0, activeAngebote: 0 });
    fixture.detectChanges();

    click(dialog('Konto sperren?'), 'Sperren');
    http
      .expectOne('/api/v1/users/2/deactivate')
      .flush({ status: 409, detail: 'The account is already inactive.' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    http.expectOne('/api/v1/users/accounts').flush(accounts);
    expect(dialog('Konto sperren?').hasAttribute('open')).toBeFalse();
  });

  it('resets a password with a generated temporary password', () => {
    click(row('B. Aktiv'), 'Passwort zurücksetzen');
    const reset = dialog('Passwort zurücksetzen?');
    const value = reset.querySelector<HTMLInputElement>('#reset-password')!.value;
    expect(value.length).toBeGreaterThanOrEqual(12);

    click(reset, 'Passwort zurücksetzen');
    const request = http.expectOne('/api/v1/users/2/password-reset');
    expect(request.request.body).toEqual({ temporaryPassword: value });
    request.flush(account(2, 'B. Aktiv', 'Inspector', true));
    http.expectOne('/api/v1/users/accounts').flush(accounts);
  });

  it('deletes an Inspector without open work after confirmation, then re-reads', () => {
    click(row('C. Gesperrt'), 'Löschen');
    http.expectOne('/api/v1/users/3/open-work').flush({ openLeads: 0, openInspections: 0, activeAngebote: 1 });
    fixture.detectChanges();

    const confirm = dialog('Bauleitung löschen?');
    expect(confirm.textContent).not.toContain('Noch nicht möglich');
    click(confirm, 'Löschen');
    const request = http.expectOne('/api/v1/users/3');
    expect(request.request.method).toBe('DELETE');
    request.flush({ deleted: false });
    http.expectOne('/api/v1/users/accounts').flush(accounts);
    fixture.detectChanges();
    expect(dialog('Bauleitung löschen?').hasAttribute('open')).toBeFalse();
  });

  it('blocks deleting while open leads or site visits would be left behind', () => {
    click(row('B. Aktiv'), 'Löschen');
    http.expectOne('/api/v1/users/2/open-work').flush({ openLeads: 2, openInspections: 0, activeAngebote: 0 });
    fixture.detectChanges();

    const confirm = dialog('Bauleitung löschen?');
    expect(confirm.textContent).toContain('Noch nicht möglich');
    const button = Array.from(confirm.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent!.trim() === 'Löschen',
    )!;
    expect(button.disabled).toBeTrue();
  });
});
