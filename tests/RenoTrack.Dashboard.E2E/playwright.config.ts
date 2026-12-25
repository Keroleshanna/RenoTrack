import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ADMIN, INSPECTOR, PORT } from './accounts';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. See README.md.`);
  }
  return value;
}

const api = resolve(required('E2E_API'));
const files = mkdtempSync(join(tmpdir(), 'renotrack-e2e-'));

// Workers load this file again, but only the main process starts the server, so the name is used once.
const database = `RenoTrackE2E_${Date.now()}`;

export default defineConfig({
  testDir: './tests',
  // One database and one story after the other: a step may build on what an earlier one stored.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env['CI'],
  timeout: 60_000,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    screenshot: 'only-on-failure',
    trace: 'off',
    actionTimeout: 15_000,
    launchOptions: { executablePath: process.env['E2E_CHROMIUM'] || undefined },
  },
  webServer: {
    command: 'dotnet RenoTrack.Api.dll',
    cwd: api,
    url: `http://localhost:${PORT}/cockpit`,
    timeout: 120_000,
    env: {
      ASPNETCORE_ENVIRONMENT: 'Development',
      ASPNETCORE_URLS: `http://localhost:${PORT}`,
      ConnectionStrings__RenoTrackDb: `${required('E2E_SQL')};Database=${database}`,
      Database__Mode: 'Migrate',
      Jwt__SigningKey: 'end-to-end-tests-only-0123456789abcdef0123456789',
      Jwt__Issuer: 'RenoTrack',
      Jwt__Audience: 'RenoTrack',
      FileStorage__RootPath: files,
      DevelopmentBootstrap__Enabled: 'true',
      DevelopmentBootstrap__Admin__Email: ADMIN.email,
      DevelopmentBootstrap__Admin__Password: ADMIN.password,
      DevelopmentBootstrap__Admin__Name: ADMIN.name,
      DevelopmentBootstrap__Inspector__Email: INSPECTOR.email,
      DevelopmentBootstrap__Inspector__Password: INSPECTOR.password,
      DevelopmentBootstrap__Inspector__Name: INSPECTOR.name,
      CompanyLegalIdentity__LegalName: 'Testbau GmbH',
      CompanyLegalIdentity__StreetAddress: 'Teststraße 1',
      CompanyLegalIdentity__PostalCode: '10115',
      CompanyLegalIdentity__Locality: 'Berlin',
      CompanyLegalIdentity__TaxNumber: '00/000/00000',
      // Every test signs in, all from one address.
      RateLimiting__Login__PermitLimit: '1000',
      Logging__LogLevel__Default: 'Warning',
    },
  },
});
