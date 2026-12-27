# Architecture Document

**Project:** RenoTrack — Renovation Company Website & Project-Tracking Dashboard
**Version:** 1.0
**Companion document:** SRS.md (functional requirements — read that first)

> This document is independent of, and unrelated to, any other project previously discussed (e.g. "RenoFlow"). It describes the technical architecture for this new system from scratch.

---

## 1. Goals & Principles

- **Ship a working v1, simply.** Favor a straightforward, well-structured monolith over premature microservices/multi-service complexity.
- **One backend, two front-ends.** A single source of truth (API + database) serves both the public Website and the internal Dashboard.
- **No customer accounts in v1.** Customer-facing interactions happen through secure, single-purpose token links — this shapes several architectural decisions below (§7).
- **Design for the one forward-looking requirement the Product Owner asked for:** the Invoice/Payment model must not need breaking changes when a real payment gateway is added later (SRS FR-8.5).
- **Keep it a real, portfolio-worthy codebase:** clean layering, consistent conventions, and a structure a reviewer can understand quickly.

---

## 2. High-Level Architecture

```mermaid
flowchart LR
    subgraph Clients
        W[Public Website]
        D[Admin/Inspector Dashboard]
        T[Customer Token-Link Pages]
    end

    subgraph Backend
        API[REST API\nASP.NET Core]
        DB[(SQL Server)]
        FS[(File Storage\nInspection Photos / PDFs)]
        MAIL[Email Service\nSMTP / Transactional Provider]
    end

    W -->|Contact form| API
    D -->|HTTPS + JWT| API
    T -->|HTTPS + Token| API
    API --> DB
    API --> FS
    API --> MAIL
    MAIL -->|Token link email| T
```

- **Public Website** — server-rendered pages (fast, SEO-friendly, no login). Submits the contact form to the API. **Company content arrives through a content pack (D102):** a directory outside the application and outside this repository, kept in the company's private content repository, whose files enter configuration through an isolated provider that can contribute only content sections and never product settings. One build serves any company; no company identity or copy is compiled in (D100).
- **Dashboard** — a single-page application used by Admin and Inspector, authenticated with JWT.
- **Token-Link Pages** — a small set of public, unauthenticated pages (view Angebot, view Invoice, Approve/Reject) resolved by a token, not a login session. **Served by the `RenoTrack.Website` project as server-rendered Razor Pages, calling the API from the server (D97)** — the customer's browser runs no script and never learns the API's origin. They use their own `_CustomerLayout`, not the marketing chrome: `PermissionMatrix.md` §7 grants a token holder exactly view and decide, so any other destination on screen would imply access they do not have. `/angebot/{token}` exists as of Phase 11 Slice 2; the priced document, the decision buttons and the invoice view follow in later slices.
- **API** — the single backend, owning all business logic and data access.
- **Database** — one relational database (SQL Server), one schema.
- **File Storage** — inspection photos and generated PDFs; local disk under a structured path for v1, with an abstraction that allows swapping to cloud blob storage later without touching business logic.
- **Email Service** — sends token links and internal notifications.

---

## 3. Solution Structure (Clean Architecture)

```
RenoTrack.sln
│
├── src/
│   ├── RenoTrack.Domain/            # Entities, enums, value objects, domain rules — no dependencies
│   ├── RenoTrack.Application/       # Use cases: Commands/Queries (CQRS-lite), DTOs, validators, interfaces
│   ├── RenoTrack.Infrastructure/    # EF Core, repositories, email sender, file storage, token-link service
│   ├── RenoTrack.Api/               # ASP.NET Core Web API — controllers/endpoints, auth, DI wiring
│   ├── RenoTrack.Dashboard/         # SPA front-end (Admin/Inspector)
│   └── RenoTrack.Website/           # Public site + token-link pages (server-rendered)
│
└── tests/
    ├── RenoTrack.Domain.Tests/          # References Domain only — proves it is testable in total isolation
    ├── RenoTrack.Application.Tests/
    ├── RenoTrack.Infrastructure.Tests/  # Added Phase 3 — real LocalDB integration tests, not in-memory fakes
    └── RenoTrack.Api.Tests/
```

`RenoTrack.Domain.Tests` is a project on its own, separate from `Application.Tests`, specifically so the dependency rule below is enforced by the build for tests too, not just production code: it references `RenoTrack.Domain` and nothing else, so it is structurally impossible for a "Domain test" to accidentally depend on Application-layer concerns (handlers, DTOs, validators). `RenoTrack.Infrastructure.Tests` was added as a deliberate Phase 3 addition (not part of the original Phase 0 structure above) specifically because neither `Domain.Tests`/`Application.Tests` (which test in isolation from any database) nor `Api.Tests` (which references only `RenoTrack.Api`, and Phase 4 hasn't built any endpoints yet) can exercise real EF Core/repository behavior — decimal precision, unique constraints, FK enforcement, backing-field collection navigation — the things Phase 3 specifically needs to verify.

**Dependency rule:** Domain has no dependencies. Application depends only on Domain. Infrastructure and API depend on Application (and, for wiring, on each other via DI at the composition root). Front-ends (Dashboard, Website) talk to the API only over HTTP — they never reference backend projects directly.

This mirrors standard Clean Architecture and keeps business rules (Angebot totals, VAT breakdown, workflow transitions) testable in the Application layer, independent of the database or web framework.

---

## 4. Technology Stack

| Layer | Choice | Rationale |
|---|---|---|
| Backend API | ASP.NET Core (Web API) | Strong typing, mature ecosystem, good fit for a structured business workflow like this |
| Dashboard | Angular (SPA) | Suited to a data-heavy, form-heavy internal tool with role-based views |
| Public Website | ASP.NET Core Razor Pages | Server-rendered, fast, SEO-friendly, simple content maintenance — no SPA overhead needed for a marketing site |
| Database | SQL Server + EF Core | Relational integrity fits invoicing/quoting data well; EF Core migrations give a clean audit trail of schema changes |
| Authentication | ASP.NET Core Identity (Admin/Inspector) + JWT bearer tokens for the Dashboard/API | Standard, well-understood, easy to reason about for two internal roles |
| Customer access | Custom Token-Link mechanism (not a full auth system) | Matches the "no customer accounts in v1" decision; simpler and more appropriate than issuing real accounts for one-time decisions |
| Email | SMTP or a transactional provider (e.g. SendGrid) behind an `IEmailSender` interface | Swappable without touching business logic |
| File Storage | Local disk (v1) behind an `IFileStorage` interface | Swappable for Azure Blob/S3 later with zero change to calling code |
| PDF Generation | **MigraDoc/PDFsharp (MIT), composing a document model — not HTML→PDF** (**D110**, Phase 14). Every HTML route either ships a browser into the deployment or carries a revenue-triggered licence inherited by each company this product is sold to. An embedded font (Open Sans, Apache 2.0, D154) travels with the build, because PDFsharp resolves none on its own | Needed for email attachments and downloads |

---

## 5. API Design

### 5.1 Conventions
- RESTful resource-oriented routes, versioned from day one: `/api/v1/...`
- Standard HTTP verbs/status codes; errors returned as **RFC 7807 ProblemDetails** for consistency across the API.
- Pagination on list endpoints (`?page=`, `?pageSize=`), filtering by status/date/assignee where relevant (per SRS FR-2.4).
- CQRS-lite in the Application layer: one Command or Query class per use case, handled by a single handler — keeps each business operation isolated and testable (this is the same pattern used successfully on the previous project, and is proven to keep controllers thin).

### 5.2 API Endpoint Inventory

> **Authoritative and exhaustive.** Every endpoint the API exposes has a row here, and a row is
> added in the same commit that adds the endpoint. *(Retitled during the Phase 8 completion sweep:
> this section read "Representative Endpoints" while every slice from Phase 4 onward treated it as
> the inventory and logged missing rows as defects. The heading now matches the practice, and the
> table was reconciled against all 8 controllers and their 38 actions — the three rows that were
> missing are marked below.)* A row may cover sibling routes that share a contract; it may never
> omit one.

| Resource | Endpoint | Notes |
|---|---|---|
| Auth | `POST /api/v1/auth/login` | Anonymous. Email + password → access token + refresh token (SRS FR-10.1). **Row added in the Phase 8 completion sweep** — built in Phase 4 Slice 4 and never listed here. Every failure mode returns an identical 401 so login cannot become an account-enumeration oracle; FR-10.3's lockout is wired explicitly (D60). Deliberately outside the CQRS pipeline — no Application command exists or should |
| Auth | `POST /api/v1/auth/refresh` | Anonymous. Exchanges a refresh token for a new pair. **Row added in the Phase 8 completion sweep.** Tokens are persisted as SHA-256 hashes only, rotated on every use, and presenting an already-revoked token revokes the whole chain for that user (D60) |
| Auth | `POST /api/v1/auth/logout` | Anonymous (**D123**). Body `{ refreshToken }`. Ends that one session; always 204 |
| Dashboard | `GET /api/v1/dashboard/summary` | Admin/Inspector (**D129**). The company's figures in one read. Money and conversions are `null` for an Inspector. The Dashboard no longer reads it (**D162**) |
| Dashboard | `GET /api/v1/dashboard/board` | Admin/Inspector (**D162**). The stations with their first 12 customers and totals, and the first 20 steps waiting for the caller. An Inspector gets their own work, without the stations *New* and *Invoice* and without money |
| Dashboard | `GET /api/v1/dashboard/board/{station}` | Admin/Inspector (**D162**). One whole station, paged, scoped like the board |
| Search | `GET /api/v1/search?searchTerm=` | Admin/Inspector (**D134**). The first hits and the total of Leads, Angebote, Projects and, for an Admin, invoices. Each kind scoped like its own list |
| Account | `PUT /api/v1/account/password` | Admin/Inspector, own account (**D117**, `PermissionMatrix.md` §8). Body `{ currentPassword, newPassword }`. A wrong current password counts towards lockout and returns 400 keyed `CurrentPassword` (`PasswordMismatch`). Revokes every refresh token of the account and returns a fresh `AuthResponse`. **The only business endpoint reachable while a password change is forced** (`[AllowedDuringPasswordChange]`) |
| Users | `GET /api/v1/users` | Admin/Inspector. Active staff for assignment pickers, optionally filtered by `role`. **Row added in Slice 1**: the endpoint already existed and was missing from this inventory |
| Users | `GET /api/v1/users/accounts`, `GET /api/v1/users/{id}/open-work` | Admin only (**D117**). Every account with its derived role (`Unassigned`/`Inspector`/`Admin`) and its active and forced-change state, never a password, hash or token. `open-work` returns an Inspector's open Leads, Inspections and active Angebote, read before a deactivation. It refuses an unknown id (404) and a non-Inspector account (409) |
| Users | `POST /api/v1/users/inspectors` | Admin only (**D117**). Body `{ name, email, temporaryPassword }`. The role is fixed by the endpoint and cannot be sent. Returns 201 with the account and no `Location`. A duplicate email (compared case-insensitively) → 409. A policy refusal → 400 keyed `TemporaryPassword`, by Identity error code. User and role are created in one transaction |
| Users | `POST /api/v1/users/{id}/deactivate`, `POST /api/v1/users/{id}/reactivate`, `POST /api/v1/users/{id}/password-reset` | Admin only (**D117**). Refusals, in order: 400 shape → 404 unknown id (fixed detail, no id) → 409 non-Inspector target, the caller's own account included → 409 state ("already inactive" / "already active" / "Reactivate the account first."). Deactivate and reset revoke every refresh token. Access tokens already issued stay valid until they expire (accepted, §7.1) |
| Leads | `POST /api/v1/leads` | Public — used by the website contact form, server-to-server. Requires the website intake key when the deployment configures one (**D118**; `LEAD_INTAKE_INTEGRATION.md`) |
| Leads | `POST /api/v1/leads/manual` | Admin only (`PermissionMatrix.md` §1 "Create Lead manually", SRS FR-2.1). **Built in Phase 10.** A separate route from the anonymous contact form above, because one route cannot be both anonymous and Admin-only — `Sequence Diagram.md` §2 showed them sharing one and was corrected (**D86**). Body is `{ name, phone, email, source, address, notes }`; `source` is typed so that only `Phone`/`Email` are expressible, which is what keeps FR-9.2's "new website Lead" notification unreachable from this path. The creating Admin comes from the token (D61) and attributes the audit entry. Returns 201 with a `Location` |
| Leads | `GET /api/v1/leads`, `GET /api/v1/leads/{id}` | Dashboard, Admin/Inspector (scoped). **Without `status`, the list leaves out `Disqualified` Leads** (D120); `?status=Disqualified` returns them `?searchTerm=` covers name, phone, email and address |
| Leads | `GET /api/v1/leads/{id}/timeline` | FR-2.5 (**D133**), newest first. Scoped like the Lead |
| Leads | `PUT /api/v1/leads/{id}` | Corrects contact details (`PermissionMatrix.md` §1 — Admin `F`, Inspector `S`, enforced by `IOwnershipValidator` as 403). **Built in Phase 10.** Body is `{ name, phone, email, address }` — all four replaced, so an omitted address clears it. **`notes` is deliberately absent** (**D87**): §1 grants "contact details" and FR-2.1 lists notes separately, so they have the next route. No status guard — clerical correction is not a lifecycle transition, so BR-7 is untouched and the Lead's status never moves. Audited as `LeadContactDetailsUpdated` |
| Leads | `PUT /api/v1/leads/{id}/notes` | Replaces the notes (`PermissionMatrix.md` §1 — Admin `F`, FR-2.7, **D143**). Body is `{ notes }`; `null` clears them and a missing member is 400. No status guard. Audited as `LeadNotesUpdated`, without either text |
| Leads | `PUT /api/v1/leads/{id}/inspector` | Assigns or reassigns the responsible Inspector (`PermissionMatrix.md` §1 — Admin `F`), independently of scheduling a visit, which assigns as a BR-13 side effect. **Built in Phase 10.** Body is `{ inspectorId }` — "who is acted upon", so a legitimate body field under D61 as corrected in Phase 4 Slice 7. **404** when the id names no active Inspector, which covers missing, deactivated and wrong-role alike (D62). Never changes `Lead.Status`. Audited as `LeadInspectorAssigned` with the target id in `details` |
| Leads | `POST /api/v1/leads/{id}/disqualify` | Admin only (FR-2.6, BR-16, **D120**). Body is `{ reason, expectedStatus }`, both required. `expectedStatus` is the status the Admin was looking at. Every 409 is the generic one (§5.3), and the 404 names no id. Returns the Lead |
| Inspections | `POST /api/v1/leads/{leadId}/inspections` | Admin schedules |
| Inspections | `PATCH /api/v1/inspections/{id}` | Inspector records/revises notes (SRS FR-3.3) |
| Inspections | `POST /api/v1/inspections/{id}/photos` | Inspector uploads; JPEG, PNG or WebP up to 15 MB, recognised by content (**D126**) |
| Inspections | `POST /api/v1/inspections/{id}/photos/from-notebook` | Copies up to 50 chosen notebook photos into the visit (**D157**) |
| Notebook | `GET` / `PUT /api/v1/leads/{id}/notebook` | One per Lead (**D157**). `PUT` takes `{ text, expectedVersion }`; 409 when it was changed elsewhere |
| Notebook | `POST /api/v1/leads/{id}/notebook/photos`, `DELETE …/photos/{photoId}`, `GET …/photos/{photoId}/file` and `/thumbnail` | Same checks as an Inspection's photos (**D126**, **D144**) |
| Inspections | `GET /api/v1/inspections/{id}/photos/{photoId}/thumbnail` | A preview of at most 480 px, made by the server (**D144**). Same scope as the photo |
| Branding | `GET /api/v1/branding`, `GET /api/v1/branding/logo` | Anonymous: the company's name and logo for the Dashboard's sign-in page (**D145**) |
| Inspections | `GET /api/v1/inspections/overdue`, `GET /api/v1/leads/{leadId}/inspections` | Admin; an Inspector sees their own. Missed visits oldest first (**D127**), and one Lead's visits |
| Inspections | `POST /api/v1/inspections/{id}/complete` | Inspector |
| Inspections | `POST /api/v1/inspections/{id}/reopen` | Reopens a completed visit so its record can be corrected (**BR-10**, **D92**). **Built in Phase 10 QA.** Assigned Inspector only — §2 gives Admin `—` on photos, notes and completion, so the action that re-enables those edits belongs to whoever was on site; ownership is enforced in the handler. No request body. **This is the escape hatch BR-10 itself named, not a relaxation of it:** photo upload, notes and reassignment still refuse while the visit is complete. The Lead deliberately stays at `InspectionDone` — the visit happened, and any Angebot built on it stays valid. **409** if the visit was never completed. Audited as `InspectionReopened` against the **Lead**, which is what preserves the completion once `CompletedAt` is cleared. Re-completing afterwards is handled by **D93**: the Lead-level transition fires once, not once per completion |
| Inspections | `PUT /api/v1/inspections/{id}/inspector` | Moves a scheduled visit to a different Inspector (`PermissionMatrix.md` §2 — Admin `F`). **Built in Phase 10.** Body is `{ inspectorId }` (D61's "who is acted upon"). **Re-applies BR-13** — the Lead's assigned Inspector moves with the visit in the same commit, or the outgoing Inspector would keep it in their server-side-filtered pipeline while the incoming one could not see it. **409 once the visit is completed**: BR-10 makes it immutable evidence of who attended, so `Inspection.Reassign` refuses exactly as `AddPhoto` does (**D89**). **404** when the target names no active Inspector (D62). Audited as `InspectionReassigned` against the **Lead**, following `InspectionScheduled` |
| Inspections | `PUT /api/v1/inspections/{id}/appointment` | Moves an open visit to another date/time (`PermissionMatrix.md` §2 — Admin `F`, **D121**). Body is `{ scheduledAt, expectedScheduledAt }`, both required and different from each other (400). Both are local wall-clock times without a zone, as in scheduling. `expectedScheduledAt` is the appointment the Admin was looking at. Every 409 is the generic one (§5.3), and the 404 names no id. Audited as `InspectionRescheduled` against the **Lead** |
| Angebote | `POST /api/v1/leads/{leadId}/angebote` | Inspector drafts |
| Angebote | `POST /api/v1/angebote/{id}/sections`, `.../items` | Owning Inspector **or any Admin** (D115) builds line items; `items` accepts an optional `catalogItemId` to pre-fill from Catalog (SRS FR-4.9). **Body carries a required `expectedVersion`** — a stale one is 409, a missing one 400 (D115). An Admin edit is audited as `AngebotEditedByAdmin` |
| Angebote | `DELETE /api/v1/angebote/{id}/sections/{sectionId}`, `.../items/{itemId}` | Owning Inspector or any Admin (D115) removes line items while the Angebot is editable — `PermissionMatrix.md` §3's "Add/**remove** Sections & Items". **Required `?expectedVersion=` query parameter** (a DELETE carries no body). Returns the refreshed totals; refused with 409 once the Angebot leaves `Draft`/`ChangesRequested` or when the version is stale |
| Angebote | `PUT /api/v1/angebote/{id}/items/{itemId}` | Corrects an existing line while the Angebot is editable (`PermissionMatrix.md` §3, owning Inspector or any Admin — D115). The body also carries the required `expectedVersion`: a `PUT` replaces every field, so a stale one would silently revert a newer edit. **Built in Phase 10 QA**, on an explicit Product-Owner requirement: a typo could previously only be fixed by deleting and recreating the line, which also discards any Catalog entry contributed from it (FR-4.10). Body carries every editable value and replaces all of them; **no `sectionId`** (the handler finds the owning section, so a caller cannot quietly move a line while claiming to edit it) and **no `catalogItemId`** (editing has one mode — re-pointing a line at a different Catalog entry is a different line). Returns the refreshed totals and VAT breakdown, not the line, because a quantity or price change moves the document's money (D81). **409** once the Angebot leaves `Draft`/`ChangesRequested`; **400** for a blank unit or a non-positive quantity. A Catalog-sourced line is editable and keeps its provenance link — BR-8 makes the copy independent at creation |
| Angebote | `PUT /api/v1/angebote/{id}/sections/{sectionId}` | Renames and moves a section (**D131**). Body `{ title, position, expectedVersion }`. Same roles, lock and generic 409 as the other builder writes |
| Angebote | `GET /api/v1/angebote` | The list, paged and searchable. `?followUpDue=true` returns sent quotes without an answer for seven days (**D130**) |
| Angebote | `GET /api/v1/angebote/{id}` | The full tree — header, sections, items, VAT breakdown — and, **since D115, `version`**: the opaque concurrency counter a client echoes back as `expectedVersion`. Admin `F`, Inspector `S`. **Added in Phase 5**: internal review is impossible without a read, and this table previously listed only writes. **Phase 10 QA added `savedToCatalog` per line** — whether a Catalog entry was created *from* that line (FR-4.10), which is the opposite direction to `catalogItemId` and not interchangeable with it. The screen had been using `catalogItemId` to decide whether to offer "save as Catalog item", so the action stayed on offer after it had already been used |
| Angebote | `GET /api/v1/leads/{leadId}/angebote` | That Lead's Angebote, newest first. Admin `F`; an Inspector sees only their own (scoped by `WHERE`, not after loading). Unpaged — StateMachine §2.4 bounds this list |
| Catalog | `GET /api/v1/catalog-items`, `POST /api/v1/catalog-items` | Admin manages; Inspector reads for selection while building an Angebot. `GET` takes `?searchTerm=` (Wireframe D2's "Search Catalog" box) plus `?page=`/`?pageSize=` per §5.1; `?sort=MostUsed` puts the items used most in Angebote first (**D162**); retired items never appear and there is no flag to include them (BR-12, D37) |
| Catalog | `PUT /api/v1/catalog-items/{id}`, `POST /api/v1/catalog-items/{id}/retire` | Admin only (`PermissionMatrix.md` §6). **Retire, not `DELETE`** — BR-12 keeps the row so trace links stay valid (BR-8) and it remains a usable direct reference (BR-14); retirement affects discovery only |
| Catalog | `POST /api/v1/angebot-items/{id}/save-as-catalog-item` | Inspector, one-click (SRS FR-4.10) |
| Angebote | `POST /api/v1/angebote/{id}/duplicate` | Inspector duplicates a whole Angebot onto another Lead (SRS FR-4.11). Source restricted to their own; target Lead ownership and the one-active-Angebot rule both apply. Section-level duplication is deferred until a real caller needs it |
| Angebote | `POST /api/v1/angebote/{id}/submit-for-review` | Owning Inspector or any Admin (D115) → review. Body `{ expectedVersion }`. The review email (FR-9.2) goes out only when an Inspector submits |
| Angebote | `POST /api/v1/angebote/{id}/return-for-correction` | **Admin only, built by D115** ("Zur Korrektur zurückholen", SRS FR-5.5). `InReview → Draft` with no comment and no email, so an Admin can correct the Angebot themselves; it must then be submitted and approved again. Body `{ expectedVersion }`. 200 with `AngebotDto`; **409** when not `InReview` or the version is stale; an Inspector gets the role gate's empty **403**. Role-based only, so no ownership check. Audited as `AngebotReturnedForCorrection` against the Angebot |
| Angebote | `POST /api/v1/angebote/{id}/approve`, `/request-changes`, `/send` | Admin. Since D115 `approve` takes `{ expectedVersion }` and `request-changes` `{ comment, expectedVersion }`, so an Admin acts only on the version they read — a stale approval is 409. `send` takes no version: the content is frozen once approved |
| Angebote | `POST /api/v1/angebote/{id}/resend` | Admin | Re-issues the customer's token link (FR-6.1a, **D99**, Phase 11 Slice 6). 200 with `AngebotDto` and **no token** — the credential reaches the customer by email, or through the row below, as with `/send`. **409** when the Angebot is not `Sent`, when the existing link has already carried a decision, and when a concurrent re-issue won the race. The previous link is expired in the same transaction that creates the new one, so at most one credential is ever usable |
| Angebote | `GET /api/v1/angebote/{id}/whatsapp-message` | Admin (**D163**). `{ phone, text }`, the text with the customer's current link. Read-only. 409 `CustomerLinkUnavailable` unless the Angebot is `Sent` with a valid link. `/send` and `/resend` take `?channel=Email\|WhatsApp`, email by default |
| Angebote | `GET /api/v1/angebote/{id}/review-comments` | The internal review history, oldest first. Admin `F`, Inspector `R` (`PermissionMatrix.md` §4 "View review comment history" — both roles read, only Admin writes). **Row added in the Phase 8 completion sweep** — built in Phase 5 Slice 2 and never listed here |
| Angebot decision (public) | `GET /api/v1/public/angebote/{token}` | Token-link view, no auth. **Built in Phase 6.** Returns a dedicated public DTO — never the internal `AngebotDetailDto` — carrying only what Wireframe A3 renders; internal ids, staff ids, `CatalogItemId` and timestamps are deliberately absent. Readable **after** a decision (BR-4). 404 for unknown *or* non-Angebot tokens, indistinguishably; 410 for expiry |
| Angebot decision (public) | `GET /api/v1/public/angebote/{token}/document` | The Angebot as a PDF, rendered on request (**D155**). Same 404/410 as the row above; consumes nothing |
| Angebot decision (public) | `POST /api/v1/public/angebote/{token}/decision` | Lead approves/rejects. **Built in Phase 6.** Body is `{ decision, reason? }` — the optional FR-6.3 rejection reason was added in Phase 11 Slice 5 (**D98**), is accepted **only** with a rejection (an approval carrying one is a 400, per K-4/D67's rule), is capped at 1000 characters, and is **never echoed to the customer or placed in an email** — staff read it on the Angebot detail page. Consumes the link, records the Angebot decision and moves the Lead to `Won`/`Lost` in one transaction (StateMachine §5). 409 if the link has already decided |
| Projects | `POST /api/v1/angebote/{id}/convert-to-project` | Admin. **Built in Phase 7.** BR-2's guard (only a `CustomerApproved` Angebot converts) and "already converted" both surface as 409. No request body — the Angebot id comes from the route and the Admin from the token (D61). Returns 201 with a `Location` pointing at the row below |
| Projects | `GET /api/v1/projects/{id}` | Admin `F`, Inspector `S` (`PermissionMatrix.md` §5 — read-only, and only the Projects of Leads assigned to them; otherwise 403, **D150**). **Added in Phase 7**; this row was missing from earlier drafts of this table even though §5 granted the permission, the same gap `GET /api/v1/inspections/{id}` still has. **Serves SRS FR-7.4 in full as of Phase 8 Slice 6**, which added `alreadyInvoiced`, `remaining` and the Project's `invoices` list (id, number, gross, status, due date — Wireframe E1's columns). The two figures follow the same rule as the balance row below: `Void` excluded and nothing else, never clamped. **Voided Invoices remain in the list** (BR-9) and are absent from the arithmetic only. The whole response, invoice list included, is Inspector-readable and confers no Invoice-management permission |
| Projects | `GET /api/v1/projects` | The list, paged and searchable; `?leadId=` returns what one Lead became (**D139**) |
| Projects | `POST /api/v1/projects/{id}/complete` | Admin (`PermissionMatrix.md` §5 "Mark Project Completed (incl. override)"). **Built in Phase 8 Slice 6**; this row was missing even though §5 granted the action, StateMachine §4.3 defined the transition and Sequence §10 named the route. Body `{ forceOverride, reason }` is **optional** — omitting it means no override; the Admin comes from the token and the Project from the route (D61). **409** when the Project's Invoices block it (none at all, or one or more `Draft`/`Sent`/`Overdue`) and no override was given, and separately when the Project is not `Active` — `Project.Complete()` refuses that on its own and **no override reaches it**. Preconditions are evaluated before the aggregate is touched, so for a non-`Active` Project an invoice-derived refusal is reported first; every combination still refuses and none completes the Project (D67). **400** for `forceOverride` without a reason (FR-8.6), a reason without `forceOverride` (rejected, never silently dropped), and `forceOverride` when nothing is blocking. Returns 200 with `ProjectDto`. Audited as `ProjectCompleted` against the Project, the reason in `details` on the override path — **the reason's only storage**, since `ERD.md` defines no column for it |
| Projects | `POST /api/v1/projects/{id}/hold`, `POST /api/v1/projects/{id}/resume` | Admin (`PermissionMatrix.md` §5 "Put Project On Hold / Resume", StateMachine.md §4.3). **Built in Phase 10**; the Domain methods existed from Phase 7 and were unreachable. **Two named endpoints rather than one status setter** — BR-7's reasoning, and the same reason `PATCH /leads/{id}/status` was removed from this table (**D90**). **No request body and no reason**: §4.3 mentions an optional reason but `ERD.md` defines no column for one, and the only home would be a best-effort audit row (D50). **409** from any state other than `Active`/`OnHold` respectively; the aggregate refuses and the handler does not re-check. Pausing does **not** block invoicing — StateMachine §5 permits an Invoice against `Active` *or* `OnHold`. A paused Project cannot be completed (§4.2 draws no such edge). Audited as `ProjectPutOnHold`/`ProjectResumed` |
| Projects | `GET /api/v1/projects/{id}/invoice-balance` | Admin `F`, Inspector `S` (`PermissionMatrix.md` §5's financial-summary row — scoped like the detail read, **D150**). **Added in Phase 8 Slice 3**; this row was missing even though Sequence Diagram §8 names the route and BR-3 assigns the warning to it. Returns `{ projectId, agreedTotal, alreadyInvoiced, remaining }`. `alreadyInvoiced` excludes `Void` invoices (StateMachine §3.3) and nothing else. **`remaining` may be negative — that is BR-3's warning, never a rejection and never clamped** |
| Customers | `GET /api/v1/customers/{id}`, `PUT /api/v1/customers/{id}/address` | Admin only (`PermissionMatrix.md` §5, SRS FR-7.5). **Built in Phase 14 Slice 2b (D112).** The GET returns `{ id, leadId, name, address }` — deliberately no email or phone. The PUT body is `{ address }` alone: required, trimmed, at most 500 characters, never cleared; the Customer comes from the route and the Admin from the token (D61). **400** for a blank or over-long address (field-keyed), **404** for an unknown Customer, an empty **403** for an Inspector. No list endpoint exists (D91 stands). Audited as `CustomerAddressCorrected` |
| Invoices | `POST /api/v1/projects/{id}/invoices` | Admin. **Built in Phase 8 Slice 3.** Body is `{ grossAmount, dueDate, description, servicePeriodStart?, servicePeriodEnd? }` — the last three **added in Phase 14 Slice 2** (D111): `description` required, at most 500 characters after trimming; the service dates optional calendar dates, an end requiring a start and not preceding it; each a field-keyed 400 otherwise. **No VAT rate, VAT amount, net amount or line is accepted** — the Invoice aggregate splits the entered gross across the originating Angebot's VAT rates itself (FR-8.2) and returns the per-rate `vatLines`. The invoice number is reserved server-side (§8) and the Admin comes from the token (D61). **Exceeding the agreed total is accepted** (BR-3 warns, never blocks). 409 for a `Completed` Project (StateMachine §5) and for a positive amount against an Angebot whose gross total is zero, where no VAT split can be derived. Returns 201 with **no `Location`** — no invoice read endpoint is documented |
| Invoices | `POST /api/v1/invoices/{id}/send` | Admin. **Built in Phase 8 Slice 4.** No request body — the Invoice id comes from the route and the Admin from the token (D61); the token and its expiry are generated server-side. Moves `Draft → Sent`, issues a single-use-shaped `TokenLink` and emails the customer, all in one `SaveChangesAsync`. 409 if the Invoice is not `Draft` or its gross is zero (StateMachine §3.3). **Since Phase 14 Slice 3a (D113, BR-15)** it also renders the invoice's PDF once, writes it to storage *before* the commit (removed best-effort only after a lost concurrency race, whose rollback is provable — any other commit failure keeps the file, since the row may have committed), records its key through `Invoice.Send(key)`, and attaches the same bytes to the email. 409 too when the document lacks business data an Admin can supply (the customer's address, the invoice's description or VAT lines) or a concurrent request changed the Invoice first (the `Invoices.Status` concurrency token); **500 with no detail** when the deployment cannot produce a document (no `CompanyLegalIdentity`, or a renderer fault). Nothing is committed in any refused case |
| Invoices | `GET /api/v1/invoices/{id}/whatsapp-message` | Admin (**D163**). As for an Angebot, while the Invoice awaits payment. `/send` takes `?channel=Email\|WhatsApp`, email by default; by email to a customer without an address it is 409 `CustomerHasNoEmail` |
| Invoices | `GET /api/v1/invoices/{id}/document` | Admin. **Built in Phase 14 Slice 3a (D113).** The PDF archived when the Invoice was sent, byte for byte, as `application/pdf` with `Content-Disposition: attachment` (`Rechnung-{number}.pdf`), `Cache-Control: no-store` and `nosniff`. Any status that has a document — Paid and Void included. Inspector: empty-body 403 (the document prints the customer's address, D112). 404 unknown invoice; 409 no archived document (a Draft, or an invoice sent before Slice 3a — never backfilled); a missing file is a 500 and is **never regenerated** (BR-15). Not audited |
| Invoices | `POST /api/v1/invoices/{id}/mark-paid` | Admin. **Built in Phase 8 Slice 5.** Body is `{ paidAt, method }` — **no amount**: Phase 8 records full payment only, so the `Payment` child always carries the Invoice's own gross (FR-8.4, Sequence §9, Wireframe E3 all offer none). The recording Admin comes from the token (D61). `Sent`/`Overdue` → `Paid`; 409 otherwise, which is also what makes a duplicate confirmation impossible since `Paid` is terminal. Does **not** move the invoice balance — a `Sent` invoice already counted |
| Invoices | `POST /api/v1/invoices/{id}/void` | Admin. **Built in Phase 8 Slice 5**; this row was missing from earlier drafts of this table even though `PermissionMatrix.md` §5 granted the action. Body is `{ reason }`, **required from every source state including `Draft`** (§5 unqualified; StateMachine §3.3 reconciled in Slice 1). `Draft`/`Sent`/`Overdue` → `Void`; 409 from `Paid`/`Void`. BR-9: the row and its number survive — this is a status change, never a delete. The invoice leaves the remaining-balance math immediately (§3.3), and its token link stays readable, now reporting `Void` |
| Invoices | `GET /api/v1/invoices`, `/receivables`, `/export?from=&to=` | Admin. The list (`?overdue=true` for past due), the open position (**D125**) and the issued invoices of a period as CSV (**D135**). "Today" is the server's, in Europe/Berlin (**D124**) |
| Invoice (public) | `GET /api/v1/public/invoices/{token}` | Token-link view, no auth. **Built in Phase 8 Slice 4.** Returns a dedicated public DTO — never `InvoiceDto` — carrying only what Wireframe A4 renders: number, customer name, net/VAT/gross and due date. Internal ids, issue date, void reason and payments are deliberately absent. **A dedicated `status` (`Open`/`Paid`/`Void`) was added in Slice 5** — never the internal `InvoiceStatus`; `Draft`/`Sent`/`Overdue` all collapse to `Open`. `Paid` and `Void` do **not** invalidate the link. **`UsedAt` is not checked**: PermissionMatrix §7 grants viewing only, so no Invoice decision action exists and an Invoice link is never consumed. 404 for unknown *or* non-Invoice tokens, indistinguishably; 410 for expiry. **Bank details are absent** though A4 shows them (G-5), and A4's "VAT (19%)" label carries no percentage. Since Phase 14 Slice 2 the Invoice **does** store its per-rate `InvoiceVatLines` (D111), and this public read was deliberately not extended: it still returns the VAT total only, while the PDF prints the per-rate lines. **`documentAvailable` (boolean) was added in Phase 14 Slice 3b (D114)**: whether an archived PDF exists, and nothing about where. Its 404s carry fixed text and **no internal id** (D114 corrected an `(entity, id)` message that had named the Invoice id) |
| Invoice (public) | `GET /api/v1/public/invoices/{token}/document` | Token-link download, no auth. **Built in Phase 14 Slice 3b (D114).** The PDF archived at send, byte for byte (BR-15), as `application/pdf`, `Content-Disposition: attachment` (`Rechnung-{number}.pdf`), `Cache-Control: no-store` and `nosniff`, for **any status, Void included**. **Never renders and never consumes the link.** 404 unknown or non-Invoice token (the read's own text); 410 expired; 409 no archive (an invoice sent before Slice 3a, never backfilled); a missing file is a 500 with no detail. In the read's rate-limit bucket. Whoever holds the link can download the document, including the customer's address it prints. That is the bearer-link model of §7.2 |

| Notification deliveries | `GET /api/v1/notification-deliveries` | Admin only (`PermissionMatrix.md` §9 — Admin `F`, Inspector `—`), so no ownership check. **Built in Phase 9 Slice 4.** The operational view of email delivery, required because a committed business operation stays successful when its notification fails (D69) and two of the six senders are anonymous endpoints where no Admin is present to be told. Takes `?status=` plus `?page=`/`?pageSize=` per §5.1, ordered `CreatedAt DESC, Id DESC`. **Omitting `status` returns every status including `Sent`** — §9 says "failed/pending", but hiding successes would make "did my retry work?" unanswerable. Returns the twelve persisted columns flat: `EntityType`/`EntityId` are **not** resolved to a title or link (polymorphic, no FK), a null `Recipient` stays JSON `null`, and `FailureMessage` is the sanitized text as stored. **Deliberately outside the CQRS pipeline** — the record and its enums are Infrastructure-owned (D69), so the controller consumes `INotificationDeliveryQueries` directly, on the same test D60 applies to `AuthController`. `entityType` and `entityId` narrow it to one document's emails (**D161**) |
| Notification deliveries | `POST /api/v1/notification-deliveries/{id}/retry` | Admin only (`PermissionMatrix.md` §9), no ownership check. **Built in Phase 9 Slice 5.** No request body — the delivery comes from the route and the Admin from the token (D61). Re-sends **only** the notification, rebuilt from currently persisted business data; it never re-executes the business operation and **never mints a token** (D70). Claims the row with one atomic conditional `UPDATE` (`Failed`/`Pending`/`Sending` → `Sending`, `AttemptCount + 1`), so two Admins double-clicking produce one send and one 409. **`Sending` is retryable on purpose**: with no lease or sweeper anywhere, a crashed attempt is recoverable only by hand. **Every refusal is 409** — already `Sent`, a lost claim race, an expired or already-used `TokenLink`, a `Void`/`Paid` Invoice, and `Email:Enabled=false`; 404 for an unknown id. A *delivery* failure is not a refusal: it returns **200** with the row recording `Failed`. Updates the existing row and never inserts a second one |
| News | `GET /api/v1/news`, `POST /api/v1/news/seen` | Admin only (`PermissionMatrix.md` §9). New website enquiries and accepted Angebote, with the number not yet seen by the caller (**D160**). `seenThrough` is the `asOf` of the answer that was shown |

**There is deliberately no endpoint for editing a Lead's status directly.** An earlier draft of this table listed `PATCH /api/v1/leads/{id}/status` (Admin); it was removed as obsolete rather than implemented, because three other documents already say a free-standing status edit does not exist. `BusinessRules.md` BR-7: a Lead's status *"can only move forward through the defined pipeline via explicit, named actions — never silently or as a side effect."* `PermissionMatrix.md` §1: *"neither role edits status directly except via the defined transitions."* `StateMachine.md` §1.3 gives every transition a named event with its own guard. Lead status therefore changes only as a consequence of the action that causes it — `ScheduleInspection`, `CompleteInspection`, `CreateAngebot`, `SendAngebot`, `DisqualifyLead` (BR-16, **D120**), and the customer's own Angebot decision.

**`Won` and `Lost` specifically are outcomes of the customer's token-link decision, not staff actions.** `StateMachine.md` §1.3 guards both on *"TokenLink valid & unused"*; §5 states the invariant that *"Lead.Status is only set to `Won` inside the same transaction as the Angebot decision handler"*; SRS FR-6.3/FR-6.5 assign the decision to the Lead and require it to update status immediately; and Sequence Diagram §6 routes it through `POST /api/v1/public/angebote/{token}/decision` → `RecordAngebotDecisionCommand`. Those transitions arrive with that endpoint, not before it — an Admin-driven alternative would create a second path to a decision BR-4's single-use rule exists to make tamper-proof.

### 5.3 Error Handling
All errors funnel through a single exception-handling middleware producing RFC 7807 `ProblemDetails` (type, title, status, detail, and a `traceId`), so both the Dashboard and any future client can handle errors uniformly.

**One exception to "a mapped exception's message becomes `detail`" (D115):** the Angebot's nine versioned writes carry `[GenericConflictResponse]`, and every 409 they produce — a stale `expectedVersion`, an Angebot no longer editable, or a lost concurrency race — publishes the same fixed detail and the route template as `instance`, so none of them discloses an id or an internal state. The Domain's precise message is still logged with the exception.

**`POST /api/v1/leads/{id}/disqualify` carries the same marker (D120).** A stale `expectedStatus`, a Lead that can no longer be disqualified and a lost race all publish the identical 409. It names no Lead id, no current or expected status, no reason and nothing about the database. The fixed detail speaks of "this record", because it now serves more than one aggregate.

---

## 6. Domain Model / Aggregates

Aggregate roots (each owns its child entities and is the only entry point for modifying them):

- **Lead** (root) — owns nothing directly beyond its own fields; references Inspection/Angebot by id.
- **Inspection** (root) → InspectionPhoto (child)
- **Angebot** (root) → AngebotSection (child) → AngebotItem (child)
- **CatalogItem** (root) — independent aggregate; an AngebotItem may optionally carry a `CatalogItemId` as a traceability link only (BR-8: no live reference, since editing a Catalog item must never retroactively change a past Angebot)
- **Customer** (root)
- **Project** (root) — references Customer, Angebot by id.
- **Invoice** (root) → Payment (child), InvoiceVatLine (child, Phase 14 Slice 2 — the per-rate VAT split the Invoice calculates itself, D111); InvoiceLine (child) **is designed but deliberately not built** — see `ERD.md`'s `InvoiceLines` row for the Phase 8 deferral and why Phase 14 still did not build it
- **User** (root) — Admin/Inspector accounts
- **TokenLink** (root) — polymorphic reference to Angebot or Invoice via `EntityType` + `EntityId`

Child entities are only ever modified through their aggregate root (e.g. adding an AngebotItem goes through the Angebot aggregate), keeping totals/subtotals (Zwischensumme, Gesamtsumme, VAT breakdown) always consistent — this logic lives once, in the Angebot aggregate, not scattered across handlers.

### 6.1 Angebot Totals Calculation
Given the sample document's structure, the calculation logic (in the Application/Domain layer, unit-tested) is:
1. Each `AngebotItem.LineTotal = Quantity × UnitPrice`.
2. Each `AngebotSection.Subtotal = Σ(LineTotal)` of its items.
3. `Angebot.NetTotal = Σ(Subtotal)` across all sections.
4. `Angebot.VatBreakdown` = for each distinct VAT rate present among all items, `Σ(NetAmount at that rate) × rate` — matching the sample's "zzgl. 0% MwSt / zzgl. 16% MwSt / zzgl. 19% MwSt" lines.
5. `Angebot.GrossTotal = NetTotal + Σ(VatBreakdown amounts)`.

This same calculation is reused for Invoices, since an Invoice is essentially a partial re-statement of the Angebot's amounts.

`AngebotItem.LineTotal` and `AngebotSection.Subtotal` are computed properties, never stored fields on the in-memory Domain object — recomputed from their children on every access, so they can never drift out of sync. `Angebot.NetTotal`/`GrossTotal` are the only cached/stored fields in this tree (matching ERD.md's documented columns), specifically because the ERD's own stated reason — fast list-page rendering (Wireframes.md B2) — applies only at the Angebot level, not to individual items/sections which are never displayed independently of their parent. The VAT-rate breakdown has no ERD column at all and is likewise always computed on demand from the live `AngebotItem` collection, never cached.

### 6.2 Domain aggregate design decisions recorded during implementation

**Lead status transitions live on the Lead aggregate itself, guarded only by Lead's own current status.** BR-7 requires every status change to happen through an explicit, named action. StateMachine.md §1.3's guard column mixes two different kinds of condition: some are checkable from Lead's own state alone (e.g. "is Status currently New?"), others depend on another aggregate or external state entirely (e.g. "Inspection belongs to this Lead", "no other open Angebot exists", "TokenLink valid & unused"). The Lead aggregate enforces only the former — a self-guard on its own current `Status` — for every transition method (`MarkInspectionScheduled`, `MarkInspectionDone`, `MarkAngebotInProgress`, `MarkAngebotSent`, `MarkWon`, `MarkLost`, and since D120 `Disqualify`). The latter kind of condition is the Application layer's responsibility: it performs the operation on the other aggregate first (e.g. `SendAngebotCommand` on Angebot, or validating a TokenLink), and only calls the matching Lead transition method once that has already succeeded. This keeps each aggregate's invariants owned by itself, with cross-aggregate coordination living in the Application layer rather than as direct coupling between aggregates — Lead has zero compile-time knowledge of Inspection, Angebot, or TokenLink as types.

**`Lead.AssignInspector(inspectorId)` is deliberately not part of the Lead state machine.** Assigning or reassigning the Inspector responsible for a Lead (PermissionMatrix.md §1) is an administrative action, not a lifecycle transition — neither StateMachine.md nor PermissionMatrix.md places any restriction on when it may happen. The method therefore carries no `LeadStatus` guard and never changes `Status`. This is an intentional choice: adding a status restriction here would be inventing a new business rule rather than encoding one that already exists in the source documents. If a future requirement introduces such a restriction, it should be added as a new numbered rule in BusinessRules.md first.

**`Angebot.AddItemToSection` takes the target `AngebotSection` object itself, not a `sectionId` int, because entity identity isn't stable yet at the Domain layer.** `Id` on every entity in this Domain is assigned later, by EF Core at persistence time (Phase 3) — before that, every freshly-created `AngebotSection` in a given `Angebot` shares `Id == 0`, so an id-based lookup within `_sections` cannot reliably distinguish between them (it would silently always resolve to whichever section happens to match first). Passing the section instance itself sidesteps this entirely, since object identity doesn't depend on persistence having happened. `AddItemToSection` still verifies the given section actually belongs to the aggregate it's called on (`_sections.Contains(section)`), so the aggregate boundary is enforced regardless. Once Phase 3 assigns real ids, the Application layer resolves which section a request targets (e.g. from a route id) by reading the already-loaded `Sections` collection and passing that resolved instance in — this signature does not need to change then.

**`Angebot.Version` is the aggregate's optimistic-concurrency token, and every public mutator increments it (D115).** Two editors became possible when an Admin was given the Inspector's editing capability, and real SQL Server showed what two concurrent writers did without a token: both committed, the stored `NetTotal`/`GrossTotal` carried only one writer's view of the lines, and an edit staged on a Draft could land after the Angebot was approved. The token had to be a column *every* mutation writes — an edit that moves no money writes no total, and a line edit writes no `Status` — so it is an explicit counter incremented by a private `IncrementVersion()` at the end of each of the twelve public mutators, after their guards. It carries no business meaning; the same value is the `expectedVersion` a client sends back, so a write prepared against an older read is refused (409). Role-free like every other Domain method: who may edit is the API's question.

**`Angebot` is the only public entry point for modifying its Sections and Items — `AngebotSection.AddItem` is not public.** Sequence Diagram §4's pseudocode shows `section.AddItem(...)` and `angebot.RecalculateTotals()` as two separate calls, which read literally would let the Application layer add an item without ever triggering the Angebot-level totals recalculation. Since Architecture §6 already states child entities are only ever modified through their aggregate root, the sequence diagram is treated here as a conceptual description of *what* happens, not a literal specification of *which* methods are public. `AngebotSection`'s constructor and `AddItem` method are both `internal`, reachable only from within `RenoTrack.Domain` (in practice, only from `Angebot`'s own methods, e.g. `AddSection`/`AddItemToSection`), which wrap the child mutation and the resulting `RecalculateTotals()` call inside one atomic public operation. This is an aggregate-consistency mechanism, not a new business rule — nothing here changes what the system does, only how the invariant that NetTotal/GrossTotal are always current is structurally guaranteed rather than left to caller discipline.

---

## 7. Authentication & Authorization

### 7.1 Admin/Inspector (Dashboard)
- ASP.NET Core Identity for user storage (hashed passwords, lockout policy).
- JWT bearer tokens issued on login, short-lived access token + refresh token pattern.
- **Staff accounts (D117).**
  - The first Admin, and any additional one, comes from the console tool `tools/RenoTrack.AccountProvisioning`. The API has no path that creates an Admin.
  - Inspectors are created by an Admin in the Dashboard, with a temporary password.
  - The password policy is 12 characters minimum, with upper, lower, digit and non-alphanumeric characters. It is configured once, in `IdentityRegistration`, and shared by the API and the tool.
  - **Forced password change:** while `AspNetUsers.MustChangePassword` is set, the access token carries `pwd_change_required`. `ForcedPasswordChangeMiddleware` then refuses every endpoint that requires authorization with 403, except `PUT /api/v1/account/password`. Anonymous endpoints are untouched.
  - **Access-token tail:** a reset, an own change or a deactivation revokes refresh tokens immediately. Access tokens already issued stay valid until they expire (`Jwt:AccessTokenMinutes`, 15 by default). This is accepted by decision and tested.
- Role claim (`Admin` / `Inspector`) drives authorization: `[Authorize(Roles = "Admin")]` on Admin-only endpoints (e.g. approve Angebot, manage invoices); Inspectors are further scoped to their own assigned Leads/Inspections/Angebot-drafts at the query level (not just via role, since two Inspectors share the same role).

### 7.2 Customer Token Links (No Account)
- A `TokenLink` record stores: `EntityType` (Angebot/Invoice), `EntityId`, a cryptographically random `Token` (e.g. 32-byte, URL-safe base64), `ExpiresAt`, and `UsedAt`.
- The public endpoints (`/api/v1/public/...`) look up the record by token only — no user identity is ever established for the customer. This deliberately keeps the customer-facing surface area small and easy to secure, versus building a lighter-weight parallel authentication system.
- On a state-changing action (Approve/Reject a decision), the endpoint sets `UsedAt` so the same link cannot be used twice for a decision. **Viewing remains possible afterwards — settled in Phase 6, no longer an open question.** BR-4 states it outright ("Viewing (read-only) remains allowed"), and a customer who has approved must still be able to re-read what they agreed to. The earlier "or can be cut off too, per OQ resolution" wording is removed, and `PermissionMatrix.md` §7 was corrected to match.
- **Rate limiting on `/api/v1/public/*` is implemented as of Phase 6** — one shared fixed-window policy, 30 requests per minute per client IP, covering every route on the public controller (`ARCHITECTURE_DECISIONS.md` D65). See §12 for what that does **not** yet cover.
- Tokens are single-purpose (tied to one entity) rather than session-based, which keeps the blast radius of a leaked link limited to that one Angebot or Invoice.
- **The token is a bearer credential, and possession is the whole authorisation (Phase 14 Slice 3b, D114).** Whoever holds a valid Invoice link can read the invoice and download its archived PDF, which prints the customer's address. `Cache-Control: no-store` keeps token pages and the PDF out of shared and back-forward caches, and `Referrer-Policy: no-referrer` keeps the URL from leaving with a click. **Neither removes the URL from the browser's history or download list.** That is an inherent property of a URL that is itself the credential, accepted for this design, and the link's expiry bounds it.

### 7.3 Role authorization vs. resource ownership — where each is enforced

Two different concerns are both loosely called "authorization" but belong in different layers, and Phase 2 handler design draws a firm line between them:

- **Role-based authorization** ("is this caller an Admin/Inspector at all?") is an API-layer concern: `[Authorize(Roles = "...")]` attributes (§7.1), enforced before a request ever reaches a handler. It needs no domain data — the JWT's role claim is enough.
- **Resource ownership rules** ("is this caller *the specific* Inspector this Inspection/Lead is assigned to?", not just *an* Inspector) are an Application-layer concern, not an authorization attribute. They cannot be decided from a role claim alone — they require the loaded aggregate (e.g. `Inspection.InspectorId`) to compare against. Since the handler already loads that aggregate to do its real work, checking ownership there (and throwing a `ForbiddenException`, mapped to 403 by the API middleware, §5.3) avoids re-loading the same data in a separate authorization layer. This is treated as a business invariant of the use case, not bolted-on access control — PermissionMatrix.md's "S" (scoped) rows are exactly the actions this applies to (e.g. "Mark Inspection complete — Inspector, assigned Inspector only").

---

## 8. Numbering & Sequences

- **Angebot numbers:** generated as `ANG-{YYYY}-{sequence:D5}` via a small `INumberGeneratorService`, backed by a `NumberSequence` table (per-year counter). The increment is **not** performed inside the same DB transaction as the Angebot creation — `CreateAngebotCommandHandler` calls `NextAngebotNumberAsync` before the `Angebot` entity even exists in memory, so true same-transaction participation isn't achievable without restructuring that handler. Instead, uniqueness under concurrent writes is guaranteed by a single, independently-committed atomic SQL statement (`UPDATE ... OUTPUT`, a row-level exclusive lock held only for that one statement) — see `ARCHITECTURE_DECISIONS.md` D52 for the full reasoning, including why EF Core's read/track/write model cannot express this as one atomic operation. Gaps in Angebot numbering are acceptable (no `BusinessRules.md` rule forbids them, unlike Invoice numbers below).
- **Invoice numbers:** same mechanism, its own sequence row (`NumberSequences` is keyed on `(SequenceType, Year)`, so `Angebot` and `Invoice` counters are independent), formatted `RE-{YYYY}-{sequence:D5}`. Built in Phase 8 Slice 3 as a second method on the existing `INumberGeneratorService` — not a second mechanism. **Since Phase 14 Slice 2 `{YYYY}` is the calendar year in Europe/Berlin of the one instant that also becomes the invoice's `IssueDate`** (D111 Part 6), so the number and the printed date never disagree. Angebot numbers still use the UTC year — a separate, unmade decision.
  - **What is guaranteed:** numbers are **unique** and are **never reused**, including when an Invoice is later voided (BR-9 — void, don't delete; the row and its number are retained).
  - **What is _not_ guaranteed: gaplessness.** *Corrected in Phase 8 Slice 3.* This entry previously read "must never skip or reuse numbers", which the implementation cannot deliver: the increment commits independently of the caller's unit of work (D52), so a failure between reserving a number and committing the Invoice leaves that number unused. `CreateInvoiceCommandHandler` narrows the window by reserving last — after every guard that can be evaluated first — but cannot close it. See **D66** for the full reasoning and the rejected alternatives. The earlier wording also attributed the requirement to BR-5; BR-5 is the mandatory §14 UStG *field list*, and BR-9 is the numbering rule. **No claim is made here about what German law requires** — if legal gaplessness is confirmed as a requirement, it needs its own design.

---

## 9. File Storage Strategy

- v1: photos and generated PDFs are stored on local disk under a structured path (e.g. `/storage/inspections/{inspectionId}/{fileId}.jpg`), served back through an authenticated API endpoint rather than direct static file exposure (so Inspector-scoped access rules still apply).
- **Issued invoices (Phase 14 Slice 3a, D113, BR-15)** are stored at `invoices/{invoiceId}/{guid}.pdf` — a key computed in Application before any I/O, naming neither the invoice number nor the customer, recorded on `Invoice.DocumentFileUrl` and never exposed in a response. Written once (create-only), never overwritten, never deleted (only a key whose row failed to commit is removed). Served through `GET /api/v1/invoices/{id}/document` to an Admin, and since Phase 14 Slice 3b through `GET /api/v1/public/invoices/{token}/document` to the token holder (D114). Both read it with `IFileStorage.OpenReadAsync`; a missing file is a defect, reported and never repaired by regenerating. Inspection photos still have no serving endpoint. Durability, backup and retention of the storage root are deployment and legal questions (`DEPLOYMENT_CONFIGURATION.md`).
- All file access goes through an `IFileStorage` interface (`SaveAsync`, `DeleteAsync`, and — since Phase 14 Slice 3a — `OpenReadAsync`; grown on demand, CLAUDE.md §13) implemented by a `LocalDiskFileStorage` class in Infrastructure. A future `AzureBlobFileStorage` (or S3 equivalent) implementation can be swapped in via DI with no change to calling code — this satisfies "keep it simple now, without painting ourselves into a corner."
- **The Application layer is responsible for generating stable external resource identifiers before invoking external infrastructure, when doing so improves workflow consistency.** Discovered while implementing `UploadInspectionPhotoCommand` (Phase 2): the handler generates the photo's `FileUrl` itself (a GUID-based key) and passes it to `Inspection.AddPhoto(fileUrl, ...)` — which enforces BR-10 — *before* calling `IFileStorage.SaveAsync`, rather than letting the storage call invent and return a URL after the fact. This means a rejected business rule is caught before any irreversible external I/O runs, with no new Domain state exposed solely to ask "is this operation currently allowed" — the single existing invariant just runs earlier in the sequence. The same shape will likely recur for invoice PDFs, generated documents, or any other case where a Domain aggregate needs to reference a not-yet-created external resource by a value it can validate up front.

---

## 10. Email / Notification Service

- `IEmailSender` interface in Application, implemented in Infrastructure. **Transport resolved before Phase 9: SMTP via MailKit** (SRS OQ-3a, `ARCHITECTURE_DECISIONS.md` D68). Application never references SMTP, MailKit, a host, or a credential; the dependency is Application → `IEmailSender` → Infrastructure → MailKit/SMTP. A company mailbox and a transactional provider's SMTP relay are the same implementation with different configuration.
- **Every company-specific value is deployment configuration with no compiled-in default** — SMTP host/port/security mode/username/password, sender address, sender display name, optional `Reply-To`, and the Admin notification recipients. An absent required value fails startup naming the exact key, the same shape as the connection-string, JWT and token-link checks. SRS OQ-3b is deliberately left to deployment.
- **Templates (German) — six, not five.** Angebot token link (to the Lead), Invoice token link (to the Customer), "new website Lead" (to Admin), "Angebot submitted for review" (to Admin), "Lead decision received" (to Admin), and **"changes requested" (to the owning Inspector)**. The sixth comes from `Sequence Diagram.md` §5 and has existed as an `IEmailSender` method since Phase 2; this list previously named only five, which was a documentation gap rather than a design decision (`CLAUDE.md` §11 records the same SRS-completeness gap for FR-9.2).
- **The Invoice email attaches the issued PDF (Phase 14 Slice 3a, D113)** — the exact bytes archived at send, carried on `InvoiceReadyNotification.InvoicePdf`; a retry reads the archive back and never renders. The frozen German copy is unchanged; only the MIME structure becomes `multipart/mixed`. An invoice sent before Slice 3a has no archive and keeps its link-only email.
- **A failed email never fails an already-committed business operation.** The business commit and the notification are separate concerns: if the commit succeeds and delivery fails, the operation is a success, the notification is a failure, and the API does not turn one into the other. This applies equally on the anonymous customer flows, where no Admin is present in the request to be told anything.
- **The failure must not be invisible.** A notification's delivery state is persisted so an Admin can see failures and retry them; logging alone is insufficient, precisely because two of the six senders are anonymous public endpoints. See `ARCHITECTURE_DECISIONS.md` **D69** for the record shape and its ownership, and **D70** for retry semantics.
- **Retry is manual, Admin-triggered, synchronous, and retries only the notification** — it reconstructs the message from persisted business data and re-sends it, never re-executing the underlying command. There is no automatic retry, no backoff, no attempt cap, and no background worker.
- **This is deliberately not an Outbox and deliberately not queued.** The notification row is written *after* the business commit, not inside it, so a process crash in that window loses the record — an accepted, documented trade-off at this scale (D69), not an oversight. This paragraph supersedes the earlier wording here that called for a queue/background job: no message broker, no dispatcher exists or is planned for v1. The one `IHostedService`, `LeadRetentionWorker`, erases closed enquiries and has nothing to do with notifications (**D165**).

---

## 11. Database Design Notes

- SQL Server, EF Core Code-First with migrations checked into source control (clear history of schema evolution — useful for a portfolio repo).
- Monetary values stored as `decimal(18,2)`; VAT rate stored as `decimal(5,2)` (percentage) or as a small enum of allowed rates (0/7/16/19) per BR-6 — enum is simpler and safer for v1 given the company's real documents only use a known small set of rates.
- Soft status fields (enums) rather than free-text, to keep pipeline reporting reliable (SRS FR-2.4).
- Audit log as an independent table (`AuditLog`), written by a small `IAuditService` called from handlers at key transition points (mirrors the proven pattern from the earlier project).
- **`AuditLog` has no cross-entity linkage** — only `EntityType`/`EntityId` (ERD.md), with a recommended index on exactly that pair "for fetching an entity's full history efficiently." There is no separate column (e.g. a `LeadId` on an Inspection-typed row) that would let a query recover "everything that happened around this Lead" from child-entity rows. Combined with Wireframe C1's per-Lead "Activity Timeline" being the only documented audit UI, this settles a question that recurs across many Phase 2 handlers: **when a use case's real side effect is a business-meaningful transition on one aggregate (e.g. a Lead moving to `InspectionScheduled`), even though a *different* aggregate is what got created (e.g. the `Inspection` row), the audit entry is logged against the aggregate whose state the business cares about (`Lead`), not the incidentally-created entity** — otherwise that event would never surface on the one audit UI the docs actually describe. This is why `ScheduleInspectionCommandHandler` logs `entityType: nameof(Lead)` even though it also creates an `Inspection`.

---

## 12. Security Considerations

- HTTPS enforced everywhere (website, dashboard, API, token links).
- Token-link tokens: cryptographically random, not derived from predictable data (e.g. not `entityId + timestamp`).
- **A token-link URL is a credential, so it must reach no log sink, including through a framework's own logging (D101).** Both the API and the Website:
  - keep ASP.NET from creating its per-request `RequestPath` logging scope (`HostingRequestScopeSuppression`), which otherwise wrote the token into the Windows Application event log;
  - restore request tracing with an `ActivityListener` (`RequestActivityTracing`), so `TraceId`/`SpanId` and the W3C ProblemDetails `traceId` stay available. `TraceId` is the correlation key, and `RequestId` is not logged.
  - keep `Microsoft.AspNetCore` at `Warning`, because at `Information` MVC logs the post-decision redirect URL.

  The Website also removes `IHttpClientFactory`'s logging handlers. **Trace ids are caller-controlled** (inbound `traceparent` is honoured) and are correlation metadata only, never identity or an authorization input.
- Rate limiting / basic abuse protection on public endpoints (`/api/v1/public/...` and the contact form) to prevent scraping or brute-forcing token guesses. **Implemented for both surfaces, with separate policies:**
  - **Done — `/api/v1/public/*`.** One shared fixed-window policy, **30 requests per minute per client IP**, applied by an opt-in named policy on the public controller so no internal route can inherit it. GET and POST share one allowance; future public token routes (Phase 8 invoice links) inherit it. Rejections are 429 + RFC 7807 with `Retry-After` (`ARCHITECTURE_DECISIONS.md` D65).
  - **Done — `POST /api/v1/leads` (the contact form).** Its own policy since Phase 13 Slice 7: **5 submissions per 10 minutes per client**, in a separate bucket, with field lengths enforced and an empty 201 (**D109**).
  - **Website intake (D118).** The company website calls this endpoint **server-to-server**. Its backend presents the deployment's one shared key (`LeadIntake:WebsiteKey`) in `X-RenoTrack-Intake-Key`; once configured, a missing or wrong key is 401. Only beside a valid key does `X-RenoTrack-Visitor-IP` choose the rate-limit partition, and only on this endpoint. The website's address is **not** added to `TrustedForwarders`, which names RenoTrack's own proxies. Without a configured key the endpoint stays anonymous, for compatibility only: **production must configure the key before a company website is connected.**
  - **Trust boundary — the code half exists as of Phase 11 (`ARCHITECTURE_DECISIONS.md` D97); the deployment half is configuration.** The limiter still partitions on the connection's `RemoteIpAddress`, and `X-Forwarded-For` is still ignored unless `TrustedForwarders:KnownProxies`/`KnownNetworks` explicitly names the forwarder — **empty is the default and means trust nothing**, so an unconfigured deployment behaves exactly as it did before D97 rather than believing a header any caller can set. A malformed entry fails startup naming the key, because a trust list that silently shrinks yields a limiter that looks configured and is not. **Why it became urgent:** `RenoTrack.Website` now renders the customer's Angebot page server-side and calls the API on the customer's behalf, so without a named forwarder every customer would share one 30-per-minute bucket. The Website forwards the *connection's* address, never a header the customer supplied.
- CORS is **not** configured. The company website integration is server-to-server and needs none (D118); any other need belongs to the hardening work `PROJECT_ROADMAP.md` places in Phase 15.
- Standard input validation (FluentValidation or similar) on every Command, both for internal (Dashboard) and public (token-link) endpoints.
- CORS configured narrowly (Dashboard origin, Website origin) — public token-link endpoints are the only ones intentionally exposed beyond that.
- GDPR: Lead/Customer personal data has a clear owner (the company); an enquiry that did not become a job is erased automatically one month after it was closed (BR-17, **D165**). Export, and deletion on a person's request, stay a manual process for v1 (no self-service portal).

---

## 13. Deployment

- v1 target: a single Azure App Service (or equivalent VPS) hosting the API, plus the Dashboard and Website as static/served front-ends (Dashboard build output can be served by the same host or a separate static hosting target; Website is server-rendered by the same ASP.NET Core process or a sibling one).
- One SQL Server database (Azure SQL or a managed SQL Server instance).
- Environments: `Development` (local), `Staging` (optional), `Production`.
- Configuration (connection strings, email provider keys, JWT signing key) via environment variables / `appsettings.{Environment}.json` + secrets manager — never committed to source control.

### 13.1 Database migrations and startup (D63)

**Schema changes are applied by an explicit deployment step, never by the application at startup.** The running application only *verifies* readiness, which is read-only — so the application's runtime database login needs **no DDL permission**, and a short-lived deployment credential holds it instead.

Deployment order:

1. **Apply migrations.** Primary mechanism: an **EF migration bundle** (`dotnet ef migrations bundle`), a self-contained executable that CI builds into the runtime package (§13.3) and that needs no SDK on the target. It reads `ConnectionStrings__RenoTrackDb` from the environment. Supported alternative for DBA-controlled environments: an **idempotent SQL script** (`dotnet ef migrations script --idempotent`), reviewed and applied under change control.
2. **Create the roles** with the provisioning tool's `initialize-roles` operation (**D119**). It checks the migration history first, then creates the two roles in `PermissionMatrix.md` in one transaction. **It creates no user account.** The earlier instruction, to run a non-Production instance against the production database, is withdrawn.
3. **Create the first Admin** with the same tool's `provision-admin` (**D117**).
4. **Start the application**, which verifies and then serves.

`Database:Mode` has exactly two values:

| Mode | Behaviour |
|---|---|
| `Verify` | **Default when the key is absent.** Read-only check: migration history matches this build, and the required roles exist. Never writes. |
| `Migrate` | Apply migrations, seed roles, then verify. **Refused outright in Production** — startup fails rather than proceeding. |

Startup **refuses to serve** when the database is unreachable, the migration history is incompatible in either direction, or a required role is missing. Migration-history compatibility compares the migrations this build knows about against `__EFMigrationsHistory`: missing ones mean the database is behind, and applied-but-unknown ones mean it is newer than this build (typically a rollback). It is a history comparison, not a schema diff.

**A fresh database has schema and roles but no users, and startup never adds one.** The first Admin is created by an explicit deployment step after the roles exist: the provisioning tool `tools/RenoTrack.AccountProvisioning` (**D117**). Like Production startup, its account operations only verify the database first, and it refuses a second Admin unless `--additional-admin` is given. Inspectors are then created by that Admin in the Dashboard. See `DEPLOYMENT_CONFIGURATION.md`.

### 13.2 Development account bootstrap (D64)

Because the above leaves nobody able to log in, and every endpoint except `POST /api/v1/leads` and `POST /api/v1/auth/login` requires authentication, a separate startup step provisions **development** accounts (D64). It is a distinct component from the database initializer above, runs immediately after it, and checks its own preconditions — "the database is ready to serve" and "a convenience account exists" are different claims, and only the first belongs to a step whose Production posture is read-only.

Three conditions must **all** hold, or nothing is provisioned:

| Condition | Behaviour when unmet |
|---|---|
| `DevelopmentBootstrap:Enabled` is `true` | Absent or `false` ⇒ silent no-op (the normal state of every environment, including Production) |
| The environment is **Development** | Enabled anywhere else — Staging included — ⇒ **startup fails**, never a silent skip |
| A password is configured for each account | Missing ⇒ **startup fails**, naming the exact key |

The environment check is a **positive allowlist** (`IsDevelopment()`), deliberately stricter than `Database:Mode`'s `Migrate` guard (`!IsProduction()`): migrating a Staging database is recoverable, minting a known-credential Admin on a reachable non-development host is not.

Two accounts are provisioned — one Admin, one Inspector — because an Admin alone cannot exercise any ownership-scoped (`S`) permission. Each account's **role is fixed in code, never read from configuration**. Provisioning is **create-only**: an existing account is never modified, so a locally-changed password or a deliberately deactivated account survives a restart. It is still *inspected* — an existing account missing its expected role is reported with a warning and left alone, never repaired — and the two accounts must have distinct addresses, which is validated before anything is created.

Passwords have **no default and are never compiled in**. The recommended source is `dotnet user-secrets`, because the user-secrets configuration provider is registered only when the environment is Development — so the credential cannot reach a Production host at all, independently of the guard above. `appsettings.Development.json` (gitignored) and environment variables are also supported.

**This is not how real staff accounts are provisioned.** SRS OQ-1 is resolved by D117 (§7.1 and §13.1). Development passwords must satisfy the same 12-character policy, or startup fails naming the account.

### 13.3 Runtime package (D119)

CI builds one artifact per commit, `renotrack-<commit>`, from a clean checkout: `api/`, `website/`, `provisioning/`, `email-check/`, `operations/`, `migrations/`, `configuration/` and `RUNBOOK.md`. It contains no secret, no company value and no Development settings. Nothing in it depends on a hosting provider.

- **The API serves the Dashboard from its own origin**, which is what the Dashboard's relative API paths assume (D74). The built files are added at publish time (`-p:DashboardDist=...`); without them the API is exactly the API.
- **Deep links:** a GET or HEAD request that routing matched to nothing, is not under `/api` and names no file answers with `index.html`. Unknown API addresses stay 404 and wrong methods stay 405.
- **Headers:** a packaged Dashboard adds `X-Frame-Options: DENY` and `X-Content-Type-Options: nosniff`. Outside Development the API sends HSTS (30 days, no subdomains, no preload), after the trusted forwarded headers are applied.
- **CI installs the package and starts it in Production** against a real SQL Server (jobs `production-rehearsal` on Windows and `linux-rehearsal` on Ubuntu, **D152**), without the source tree.
- **Schema rollback is restoring the backup and starting the previous package.** Down-migrations are not a rollback mechanism.

Installation, update, backup and rollback steps: `RUNBOOK.md`.

---

## 14. Build Roadmap — Indicative Grouping Only (NOT the phase numbering)

> **`PROJECT_ROADMAP.md` is the canonical source for phase numbering and ownership** (settled during
> the Phase 8 completion sweep). The table below is the original architectural sketch of *what
> groups together*, written before the roadmap existed, and its numbers **do not correspond** to the
> real phases — its "6" is roughly the real Phases 7–8, its "11" is the real Phase 14, its "12" is
> the real Phase 15. It is kept as a record of the intended sequencing of concerns; **cite
> `PROJECT_ROADMAP.md`, never this table, for which phase owns what.** Neither list is renumbered:
> the roadmap is authoritative and the historical phases are already built and merged under their
> own numbers.

Kept intentionally small and sequential, so each phase is a shippable, demoable increment:

| Phase | Deliverable |
|---|---|
| 0 | Solution bootstrap: Clean Architecture skeleton, CI build, empty DB migration |
| 1 | Domain + Application: Lead, Inspection, Angebot (with sections/items) — the calculation core, unit-tested |
| 1b | Domain + Application: CatalogItem, and the "create AngebotItem from Catalog" / "save as Catalog item" use cases |
| 2 | Infrastructure: EF Core repositories, DB schema, Identity setup |
| 3 | API: Lead + Inspection endpoints, Auth (login, JWT) |
| 4 | API: Angebot builder + review workflow endpoints |
| 5 | Token-link mechanism + public Angebot decision endpoints |
| 6 | Project conversion + Invoice creation/splitting endpoints |
| 7 | Email service integration (token links + internal notifications) |
| 8 | Dashboard (Angular): Lead pipeline, Inspection screen, Angebot builder UI |
| 9 | Dashboard: Review workflow UI, Project/Invoice management UI |
| 10 | Public Website (Razor Pages): marketing pages, contact form, token-link customer pages |
| 11 | PDF generation for Angebot/Invoice |
| 12 | Polish: audit log UI, filtering/search, German legal pages (Impressum/Datenschutz) |

---

## 15. Non-Goals for v1 (Architectural)

- No microservices — one API, one database.
- No message broker/event bus — direct synchronous calls and simple retry logic are sufficient at this scale.
- No customer identity provider — token links only (§7.2).
- No payment gateway SDK integration — only a data model that won't need to change when one is added (SRS FR-8.5, Architecture §6.1's Invoice reuse of Angebot math already positions this well).
- No multi-tenancy — the schema assumes one company.
