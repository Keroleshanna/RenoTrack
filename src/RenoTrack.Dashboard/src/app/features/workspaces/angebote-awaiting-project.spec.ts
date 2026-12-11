import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { Auth, Role } from '../../core/auth/auth';
import { AngebotePage } from './angebote-page';

/** Reached from the Cockpit's red "Angenommen – Projekt anlegen" with ?awaitingProject=true. */
describe('Angebote list — accepted, project still to create', () => {
  function open(query: Record<string, string>) {
    TestBed.configureTestingModule({
      imports: [AngebotePage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: Auth, useValue: { role: signal<Role | null>('admin') } },
      ],
    });
    const http = TestBed.inject(HttpTestingController);
    TestBed.createComponent(AngebotePage).detectChanges();
    return http;
  }

  it('asks the server for exactly those quotes', () => {
    const http = open({ status: 'CustomerApproved', awaitingProject: 'true' });

    const request = http.expectOne((r) => r.url === '/api/v1/angebote');
    expect(request.request.params.get('awaitingProject')).toBe('true');
    expect(request.request.params.get('status')).toBe('CustomerApproved');
  });

  it('lists every quote otherwise', () => {
    const http = open({});

    const request = http.expectOne((r) => r.url === '/api/v1/angebote');
    expect(request.request.params.has('awaitingProject')).toBeFalse();
  });
});
