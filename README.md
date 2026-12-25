# RenoTrack

Renovation Company Website & Project-Tracking Dashboard for a German home-renovation/tiling ("Fliesen") company.

RenoTrack replaces a manual Word/Excel-based Angebot (quote) and Rechnung (invoice) process with a digital pipeline covering the full customer journey: public lead capture → on-site inspection → digital Angebot builder with a reusable line-item Catalog → internal review → secure no-login customer decision via token link → Project conversion → split invoicing → payment tracking.

## Documentation

The following documents are the single source of truth for this project. Code must conform to them; any conflict is a bug, not a design choice.

- `SRS.md` — Software Requirements Specification
- `Architecture.md` — Technical architecture
- `ERD.md` — Full database schema
- `Sequence Diagram.md` — Flow-by-flow interaction diagrams
- `StateMachine.md` — Entity state machines (Lead, Angebot, Invoice, Project)
- `BusinessRules.md` — Numbered business rules (BR-n)
- `PermissionMatrix.md` — Role-based access control matrix
- `Wireframes.md` — Structural UI wireframes
- `ARCHITECTURE_DECISIONS.md` — Chronological log of every significant decision, with alternatives considered and why
- `CLAUDE.md` — Permanent engineering rules this codebase has committed to
- `NEXT_STEPS.md` — What is open: decisions the company owes, and the post-launch backlog
- `INVOICING_OPEN_QUESTIONS.md` — Questions for the tax adviser
- `PROJECT_ROADMAP.md` — The original phase plan

To install and run it: `RUNBOOK.md` and `DEPLOYMENT_CONFIGURATION.md`. The customer website's content: `CONTENT_PACK.md`, `MEDIA_PREPARATION.md`, and `PHASE13_PROGRESS.md` for the parked marketing site. Connecting another website: `LEAD_INTAKE_INTEGRATION.md`.

## Getting Started

```bash
dotnet build RenoTrack.slnx
dotnet test RenoTrack.slnx
```

Building and testing need no configuration — the test projects that touch a database supply their own settings and manage their own LocalDB databases. **Running the API does need configuration**; see below.

> `RenoTrack.Infrastructure.Tests`, `RenoTrack.Api.Tests` and `RenoTrack.AccountProvisioning.Tests` require real SQL Server **LocalDB** (`sqllocaldb info` should list `MSSQLLocalDB`). This is deliberate — they exist to verify real constraints, precision, and Identity behaviour, so they never substitute a weaker provider.

## Configuration

`src/RenoTrack.Api/appsettings.json` is tracked and holds only safe defaults. Everything else comes from `appsettings.Development.json` (gitignored) locally, or environment variables / a secrets manager in a deployed environment.

| Setting | Tracked default | Required to run the API | Notes |
|---|---|---|---|
| `ConnectionStrings:RenoTrackDb` | — | **Yes** | Environment-specific |
| `Jwt:Issuer` | — | **Yes** | |
| `Jwt:Audience` | — | **Yes** | |
| `Jwt:SigningKey` | — | **Yes — secret** | Min. 32 chars. **Never commit it** |
| `Jwt:AccessTokenMinutes` / `Jwt:RefreshTokenDays` | 15 / 7 | No | |
| `FileStorage:RootPath` | — | **Yes** | Where inspection photos are written |
| `TokenLink:LifetimeDays` | `30` (tracked in `appsettings.json`) | **Yes** | How long a customer's token link stays valid (SRS FR-6.4). Not a secret — the token is the credential, this is only its lifetime. Zero or absent fails startup |
| `Database:Mode` | `Verify` | No | `Verify` or `Migrate` — see below |
| `DevelopmentBootstrap:Enabled` | `false` | No | Development only — see below |
| `DevelopmentBootstrap:Admin:Password` / `…:Inspector:Password` | — | Only if the above is `true` — **secret** | No default. **Never commit them** |

Every required setting is validated at startup and fails immediately, naming the exact key.

### Database startup behaviour (`Database:Mode`)

| Mode | Behaviour |
|---|---|
| `Verify` | **The tracked default.** Read-only readiness check: migration history must match this build, and the required Identity roles must exist. Never writes, so the runtime login needs no DDL permission. |
| `Migrate` | Applies migrations, seeds role reference data, then verifies. **Refused outright in Production** — startup fails rather than proceeding. |

**Local development against a fresh database:** set `Database:Mode` to `Migrate` (in your `appsettings.Development.json` or as `Database__Mode=Migrate`). With the tracked `Verify` default, an empty database correctly refuses to start, listing the migrations that have not been applied.

**Production:** leave `Database:Mode` at `Verify` and apply migrations as an explicit deployment step *before* starting the application — with the package's migration bundle, then `initialize-roles` (`RUNBOOK.md` §2). See `Architecture.md` §13.1 and `ARCHITECTURE_DECISIONS.md` D63.

> **No user account is created by any of this.** In Production the first Admin comes from the provisioning tool, and that Admin creates the Inspectors in the Dashboard (`RUNBOOK.md` §2, D117). For Development, see the next section.

### Getting a login on a fresh Development database (`DevelopmentBootstrap`)

Since the above leaves nobody able to log in, a separate startup step can provision two development accounts — one Admin and one Inspector, because an Admin alone cannot exercise any ownership-scoped permission. **Development only, off by default, and refused outright anywhere else.**

Passwords have no default and are never compiled in. **User Secrets is the recommended source** — not merely for tidiness: the user-secrets configuration provider is registered only when the environment is Development, so a password stored there cannot reach a Production host at all.

```bash
dotnet user-secrets set "DevelopmentBootstrap:Admin:Password" "<choose-one>" --project src/RenoTrack.Api
```

```bash
dotnet user-secrets set "DevelopmentBootstrap:Inspector:Password" "<choose-one>" --project src/RenoTrack.Api
```

Then run the API with the feature on (and `Database:Mode=Migrate` if the database is new):

```bash
DevelopmentBootstrap__Enabled=true Database__Mode=Migrate dotnet run --project src/RenoTrack.Api
```

`appsettings.Development.json` (gitignored) and environment variables also work; standard configuration precedence applies, so User Secrets override the file and environment variables override both.

| | |
|---|---|
| Default addresses | `dev-admin@renotrack.test`, `dev-inspector@renotrack.test` — override with `DevelopmentBootstrap:Admin:Email` / `…:Inspector:Email` |
| Passwords must satisfy | ASP.NET Core Identity's real password policy; a rejected password fails startup and names the key to change |
| Outside Development | **Startup fails.** Enabled in Staging or Production is a hard refusal, never a silent skip |
| Enabled with no password | **Startup fails**, naming the exact key |

**Provisioning is create-only: an existing account is never modified.** Changing the configured password does *not* change an existing account's password, and an account you deactivated to test the rejected-login path stays deactivated. To repair a development account, delete its row (or drop the database) and let the next start recreate it.

Existing accounts are still *inspected*, which is not the same as modified. If one exists without its expected role — possible if a previous run was interrupted between creating the account and assigning its role — startup logs a **warning** naming the account and the role, and continues. That account can log in but will be refused by every role-protected endpoint; the fix is to delete it and restart.

The two accounts must have **different** addresses. Configuring the same address for both fails startup naming both keys, because create-only would otherwise leave you with a single account holding only the Admin role. Addresses are compared case-insensitively, matching how Identity normalizes them.

This is a development convenience only. See `Architecture.md` §13.2 and `ARCHITECTURE_DECISIONS.md` D64.

## Solution Structure

```
src/
├── RenoTrack.Domain/            # Entities, enums, domain rules — no dependencies
├── RenoTrack.Application/       # Commands/queries, DTOs, validators, interfaces
├── RenoTrack.Infrastructure/    # EF Core, repositories, email, PDF, file storage, Identity
├── RenoTrack.Api/               # ASP.NET Core Web API; serves the Dashboard when packaged
├── RenoTrack.Dashboard/         # Angular app for Admins and Inspectors
└── RenoTrack.Website/           # Customer pages (Angebot, invoice, legal) and the marketing site

tools/
├── RenoTrack.AccountProvisioning/   # Roles and Admin accounts in Production
├── RenoTrack.EmailCheck/            # One test message to the company's own mailbox
├── RenoTrack.MediaPrep/             # Prepares photos for the marketing site
├── operations/                      # Scheduled backup and restore test (Windows)
└── runtime-package/                 # Verifies and rehearses the package CI builds

tests/                               # One project per layer and tool, plus the Dashboard's end-to-end tests
```

## Status

Prepared for its first deployment (2026-12-25). CI builds and tests everything on each push to `main` and publishes the package to install, `renotrack-<commit>`. What is still open is in `NEXT_STEPS.md`.
