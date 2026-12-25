import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Branding } from '../../core/branding/branding';
import { Brand } from './brand';

describe('Brand', () => {
  let fixture: ComponentFixture<Brand>;
  let http: HttpTestingController;
  let page: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Brand],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(Brand);
    http = TestBed.inject(HttpTestingController);
    page = fixture.nativeElement;
    TestBed.inject(Branding).load();
    fixture.detectChanges();
  });

  const answer = (body: object) => {
    http.expectOne('/api/v1/branding').flush(body);
    fixture.detectChanges();
  };

  it('shows the product name until the company is known, and when the server does not say', () => {
    expect(page.textContent).toContain('RenoTrack');

    http.expectOne('/api/v1/branding').flush(null, { status: 500, statusText: 'Error' });
    fixture.detectChanges();

    expect(page.textContent).toContain('RenoTrack');
  });

  it('shows the company name with its own first letter', () => {
    answer({ companyName: 'Örtel Bau GmbH', hasLogo: false });

    expect(page.querySelector('.mark')?.textContent).toBe('Ö');
    expect(page.querySelector('.name')?.textContent).toBe('Örtel Bau GmbH');
  });

  it('shows the logo, named after the company, and falls back to the name when it does not load', () => {
    answer({ companyName: 'Alpha Bau', hasLogo: true });

    const logo = page.querySelector('img')!;
    expect(logo.alt).toBe('Alpha Bau');
    expect(logo.getAttribute('src')).toBe('/api/v1/branding/logo');

    logo.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(page.querySelector('img')).toBeNull();
    expect(page.querySelector('.name')?.textContent).toBe('Alpha Bau');
  });
});
