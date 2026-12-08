import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';

import { AuthResponseDto } from '../../core/api/contracts';
import { Auth } from '../../core/auth/auth';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { PasswordPage } from './password-page';

/**
 * `/konto/passwort` (D117): explains a forced change, sends exactly the two passwords, reports a
 * refusal by field key, and leaves no password in the DOM after either outcome.
 */
describe('PasswordPage', () => {
  const response: AuthResponseDto = {
    accessToken: 'access-1',
    accessTokenExpiresAt: '2026-12-01T12:15:00Z',
    refreshToken: 'refresh-1',
    refreshTokenExpiresAt: '2026-12-08T12:00:00Z',
    userId: 7,
    name: 'B. Inspektor',
    email: 'b@renotrack.test',
    role: 'Inspector',
    mustChangePassword: true,
  };

  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [PasswordPage],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);

    TestBed.inject(Auth).login('b@renotrack.test', 'pw').subscribe();
    http.expectOne('/api/v1/auth/login').flush(response);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function render() {
    const fixture = TestBed.createComponent(PasswordPage);
    fixture.detectChanges();
    return fixture;
  }

  function fill(root: HTMLElement, current: string, next: string, confirm = next): void {
    for (const [id, value] of [
      ['current-password', current],
      ['new-password', next],
      ['confirm-password', confirm],
    ]) {
      const input = root.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
  }

  function submit(root: HTMLElement): void {
    root.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
  }

  function passwordValues(root: HTMLElement): string[] {
    return Array.from(root.querySelectorAll<HTMLInputElement>('input')).map((i) => i.value);
  }

  it('explains a forced change', () => {
    const root: HTMLElement = render().nativeElement;
    expect(root.textContent).toContain('Bitte vergeben Sie ein neues Passwort');
  });

  it('does not send when the two new entries differ', () => {
    const fixture = render();
    const root: HTMLElement = fixture.nativeElement;
    fill(root, 'Temp#Password-1', 'New#Password-22', 'New#Password-23');
    submit(root);
    fixture.detectChanges();

    http.expectNone('/api/v1/account/password');
    expect(root.textContent).toContain('stimmen nicht überein');
  });

  it('sends the change, then clears the form and leaves the screen', () => {
    const fixture = render();
    const root: HTMLElement = fixture.nativeElement;
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);

    fill(root, 'Temp#Password-1', 'New#Password-22');
    submit(root);

    const request = http.expectOne('/api/v1/account/password');
    expect(request.request.body).toEqual({
      currentPassword: 'Temp#Password-1',
      newPassword: 'New#Password-22',
    });
    request.flush({ ...response, mustChangePassword: false });
    fixture.detectChanges();

    expect(passwordValues(root).every((value) => value === '')).toBeTrue();
    expect(navigate).toHaveBeenCalledWith('/cockpit');
  });

  it('reports a wrong current password by its field key, never the server detail, and clears every field', () => {
    const fixture = render();
    const root: HTMLElement = fixture.nativeElement;
    fill(root, 'Wrong#Password-1', 'New#Password-22');
    submit(root);

    http.expectOne('/api/v1/account/password').flush(
      {
        status: 400,
        detail: 'Server text that must not be shown',
        errors: { CurrentPassword: ['PasswordMismatch'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();

    expect(root.textContent).toContain('Das aktuelle Passwort ist nicht korrekt.');
    expect(root.textContent).not.toContain('Server text that must not be shown');
    expect(passwordValues(root).every((value) => value === '')).toBeTrue();
    expect(root.innerHTML).not.toContain('New#Password-22');
  });

  it('reports a policy refusal', () => {
    const fixture = render();
    const root: HTMLElement = fixture.nativeElement;
    fill(root, 'Temp#Password-1', 'short');
    submit(root);

    http
      .expectOne('/api/v1/account/password')
      .flush(
        { status: 400, errors: { NewPassword: ['PasswordTooShort'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();

    expect(root.textContent).toContain('Das Passwort erfüllt die Anforderungen nicht.');
  });
});
