# PROJECT_STATE.md — Where RenoTrack Actually Stands

> **2026-12-25 — Dashboard review fixes (D122–D143): on branch `claude/project-thread-84yd43`, not merged.** An independent review found 64 issues in the Dashboard; the Product Owner ordered them fixed. **No migration.** What was deliberately not built is in `NEXT_STEPS.md` §8l.
>
> **Verification before the pull request** (Linux, real SQL Server 2022 in place of LocalDB):
> - Domain **552**, Application **788**, Documents **39**, Api **816**, AccountProvisioning **36**, all passing. Infrastructure **580 of 583**: the three others test Windows path rules and pass only on Windows, before this work too. Website and MediaPrep are unchanged and run in CI.
> - Dashboard: lint clean, **346** specs, production build without budget warnings, `npm audit --omit=dev` clean.
> - End to end in Chromium against the published API: **23 of 23**.

> *History — the entry below describes Slice 5.*

> **2026-12-09 — Slice 5, Move an Inspection Appointment (D121): MERGED to `main` (PR #47, merge commit `50b712c`, production commit `ee33198`) and verified.** CI on the merge commit, run `48305756266`, all five jobs green. **Verify `origin/main` before relying on this entry.**
>
> **What it is:**
> - An Admin can move an open visit to another time while the Lead is `InspectionScheduled`: `PUT /api/v1/inspections/{id}/appointment`, "Termin verschieben" on the visit's page. The same row is updated; Inspector, notes, photos and Lead status stay. Nobody is notified, and the dialog says so.
> - The appointment in the Leads list links to its visit, which is how a missed one is reached. That list looks back 90 days.
> - The caller sends the appointment it read (`expectedScheduledAt`), and `Inspections.ScheduledAt` is now an optimistic-concurrency token. Migration 19, `AddInspectionScheduledAtConcurrencyToken`, is empty on purpose (D121).
> - A second visit is not part of it (`NEXT_STEPS.md` §8k).
>
> **Verification** (GitHub Actions run `48265651614`, on the temporary QA branch `qa/slice-5-move-inspection-appointment`, which is never merged; LocalDB suites on real LocalDB):
> - Build: 0 warnings, 0 errors. **3,958 backend tests, all passing:** Domain **524** · Application **722** · Website **1,321** · MediaPrep **20** · Documents **27** · Infrastructure **554** · Api **754** · AccountProvisioning **36**. Dashboard: lint clean, **212** specs, production build.
> - Race suite (`LeadConcurrencyTests`): **65 of 65**, with `READ_COMMITTED_SNAPSHOT` on and off, and in each of five repeated rounds. It covers two moves from the same appointment, a move against a disqualification and against a completion in both orders, a stale `expectedScheduledAt`, the exact round trip across the clock changes, and photos saved alongside a move.
> - Mutations: **22 of 22** caught. Removing the `ScheduledAt` concurrency token was caught in three of three runs.
> - Migration 19 on real LocalDB: applied with the `Inspections` schema unchanged, rolled back and re-applied. No model drift.
> - Browser QA: **8 of 8**.

> *History — the entry below describes the CI hardening.*

> **2026-12-08 — CI hardening: MERGED to `main` (PR #46, merge commit `4e974ea`, commit `357e030`).** CI on the merge commit, run `48160201978`, all five jobs green. The Infrastructure, Api and AccountProvisioning suites run as separate steps, because in the shared PowerShell step only the last suite's exit code decided the result. `InitializeRolesTests` joined the existing "Provisioning Database" collection. No production code changed.

> *History — the entry below describes Slice 4.*

> **2026-12-08 — Slice 4, Lead Disqualification (D120): MERGED to `main` (PR #45, merge commit `80b7ea4`, production commit `e45ae82`) and verified.**
>
> **What it is:**
> - An Admin can end a Lead that will not be pursued (`Disqualified`, German "Nicht weiterverfolgt"), with one of five reasons, before an Angebot exists. It is final, and nothing is deleted (BR-16).
> - Such a Lead is left out of the default list, the open-work counts and the Cockpit; its own filter finds it. Its open visits leave the schedule and can no longer be changed; completed ones stay readable. No email is sent.
> - `Leads.Status` is now an optimistic-concurrency token. This replaces D96's "no token on `Lead`", and it also closes an older race in which two simultaneous requests gave one Lead two active Angebote.
> - Migration 18, `AddLeadDisqualification`: two nullable columns on `Leads`.
>
> **Verification** (GitHub Actions run `48065966875`, on a temporary QA branch that is never merged; LocalDB suites on real LocalDB):
> - Build: 0 warnings, 0 errors. **3,895 backend tests, all passing:** Domain **513** · Application **710** · Website **1,321** · MediaPrep **20** · Documents **27** · Infrastructure **533** · Api **735** · AccountProvisioning **36**. Dashboard: lint clean, **205** specs, production build.
> - Six race pairs between Lead transitions, and five between disqualifying and work on the visit, ten rounds each, with `READ_COMMITTED_SNAPSHOT` on and off. Work that would commit after the disqualification is refused; without the check it was saved. The two-Angebote race also runs over real HTTP: one 201, one 409, one Angebot. Without the token, the same test gets two 201s and two Angebote.
> - Mutations: 38 of 38 caught on the backend, 9 of 9 in the Dashboard. Browser QA: 9 of 9. No model drift; the package and the Production rehearsal pass with 18 migrations.

> *History — the entry below describes Slice 3.*

> **2026-12-08 — Slice 3, Production Runtime Package (D119): MERGED to `main` (PR #44, merge commit `8f70526`, production commit `9c29798`) and verified.** CI on the merge commit, run `48047957862`, all five jobs green.
>
> **What it is:**
> - CI builds one package per commit, `renotrack-<commit>`: the API with the Dashboard inside it, the Website, the provisioning tool, the migration bundles and `RUNBOOK.md`.
> - The provisioning tool's new `initialize-roles` creates the two roles, both or neither, and no user. Production startup stays read-only.
> - Dashboard deep links reload; API 404s and 405s are unchanged. The API sends HSTS outside Development.
> - The CI job `production-rehearsal` installs the package without the source tree and starts it in Production. No migration, no Website code change.
>
> **Verification** (GitHub Actions on a temporary QA branch that is never merged; LocalDB suites on real LocalDB):
> - Build: 0 warnings, 0 errors. **3,777 backend tests, all passing:** Domain **493** · Application **690** · Website **1,321** · MediaPrep **20** · Documents **27** · Infrastructure **487** · Api **703** · AccountProvisioning **36**. Dashboard: lint clean, **197** specs, production build.
> - The package holds 280 files and passed its content check and a second, independent audit. The Production rehearsal passed from that package alone.
> - Both migration bundles apply exactly the 17 migrations, twice safely, and go only to the database they are given.
> - 17 mutations on LocalDB: 16 caught. The one survivor, dropping the GET/HEAD condition, is equivalent (D119).
> - **The first run found a gap in a test, not in the code.** Removing the application lock survived, because EF creates databases with `READ_COMMITTED_SNAPSHOT` on and the race test only used that setting. The test now runs with it on and off, and the mutation was caught three times out of three.

> *History — the entry below describes Slice 2.*

> **2026-12-08 — Slice 2, Website → Lead Intake Contract & Hardening (D118): MERGED to `main` (PR #43, merge commit `71ec96b`, production commit `6533421`) and verified.** CI on the merge commit, run `48029464825`, all three jobs green: **3,732 backend tests passing, 0 failing** — Domain 493 · Application 690 · Website 1,321 · MediaPrep 20 · Documents 27 · Infrastructure 484 · Api 674 · AccountProvisioning 23. Dashboard: 197 specs. The company's real website is not connected yet.
>
> **What it is:**
> - `POST /api/v1/leads` accepts one optional shared key per deployment (`LeadIntake:WebsiteKey`, header `X-RenoTrack-Intake-Key`). Configured: a missing or wrong key is 401. Not configured: unchanged, for compatibility only. **Production must configure it before a company website is connected.**
> - Beside a valid key, `X-RenoTrack-Visitor-IP` gives each visitor their own allowance. The limit (5 per 10 minutes) and the token-link limiter are unchanged.
> - `PUT /api/v1/leads/{id}` enforces the Lead's length limits: 400, no longer 500. No migration.
> - `LEAD_INTAKE_INTEGRATION.md` is the guide for the website's developer.
>
> **Verification, local:**
> - Full solution build: 0 warnings, 0 errors.
> - Domain **493** (+5) · Application **690** · Website **1,321** · MediaPrep **20** · Documents **27**, all passing. Dashboard: lint clean, **197** specs, production build.
> - The Lead and rate-limit API tests: **106 of 106** against the real `Program.cs`, in a throwaway harness outside the repository that uses **SQLite, because this machine has no LocalDB. That is supporting evidence, not a substitute (D40):** CI's `database-backed-tests` job must pass before the merge.
> - Mutations: **21 of 21 killed**, every file restored byte-identical. The constant-time comparison is not testable this way and was checked by reading.
>
> **Not run locally:** Infrastructure, AccountProvisioning and the full Api suite (LocalDB). CI ran them before the merge and on the merge commit, as above.

> *History — the entry below describes Slice 1.*

> **2026-12-08 — Slice 1, Production User Management (D117): MERGED AND VERIFIED.** `origin/main` is at **`33ab87a4b7fa152ab992b07a7d7f129732ad6d27`**, the merge of **PR #42** (parents `ffc12fc` and `94fab46`; its tree is identical to the PR head's). **Post-merge CI on that commit is green:** run `47955993353`, with `build-and-test`, `dashboard` and `database-backed-tests` all successful, 3,695 backend tests and 197 Dashboard specs passing. **Verify the actual branch and `origin/main` before relying on this entry.**
>
> **What it is:** SRS **OQ-1 is resolved**.
> - The first and any further Admins are created by `tools/RenoTrack.AccountProvisioning` after the deployment step. It verifies the database and never migrates, reads the password from stdin, and refuses a second Admin without `--additional-admin`.
> - Admins create, deactivate, reactivate and reset **Inspector** accounts from the Dashboard's `/benutzer`. Admin accounts are never managed there.
> - A temporary password forces a change at next login (`pwd_change_required`, `ForcedPasswordChangeMiddleware`, `/konto/passwort`).
> - Every user can change their own password.
> - Startup still creates no user. **Migration #17** is `AddUserMustChangePassword`. D117 is the full record.
>
> **Verification before the merge — all in GitHub Actions on the temporary, never-merged branch `qa/slice-1-user-management`, run `47951100787` (commit `3f4289f`, 32 of 32 jobs green). The permanent `ci.yml`, including the new `dashboard` job, passed on the same commit: run `47951100781`, 3 of 3 jobs green:**
> - **Backend: 3,695 passing, 0 failing.**
>   - Linux: Domain **488** · Application **690** · Website **1,321** · MediaPrep **20** · Documents **27**.
>   - Windows/LocalDB: Infrastructure **484** · Api **642** · AccountProvisioning **23** (new).
>   - Build 0 warnings and 0 errors on both runners.
> - **Model drift:** `dotnet ef migrations has-pending-model-changes` reports none; **17 migrations**.
> - **Dashboard** (first CI measurement): lint clean, **197 specs** passing, production build succeeds.
> - **Mutations: 29 of 29 killed.**
>   - 23 backend: fixed role, Admin-target refusal, the state 409s, all three refresh revocations, the forced-change middleware (three ways), the refresh claim, transaction rollback, `RequireUniqueEmail`, the length policy, audit secrecy, the create role gate, the 404 detail and instance, the tool's two refusals, and both directions of the refresh-reuse rule.
>   - 6 Dashboard: capabilities ×3, the forced-change guard, the fail-secure flag, and restore.
> - **Browser QA: 13 of 13 PASS**, with the real API (Verify mode, bootstrap disabled), real Dashboard, Chrome and LocalDB.
>   - Gates: zero users after startup; the tool's five exit-code checks.
>   - Cases: create; duplicate and policy refusals; the forced redirect; 403 on business endpoints, while refresh and the anonymous form stay allowed; own change; deactivation with open work and the access-token tail; the 404/409 contract; reactivation; reset; empty-body 403/401 role gates; audit rows by SQL; no password in logs or responses; English, focus, and 375 px.
>   - The scan found no run secret in any uploaded file.
>
> **Defects found by this verification — all fixed on the branch and recorded in D117:**
> 1. **Refresh-token reuse revoked the new pair after a password change** (Api test, real LocalDB). Reuse detection now fires only for a *rotated* token. CLAUDE.md §22 is updated.
> 2. **`RequireUniqueEmail` had no test of its own** (mutation M12 survived). A test now proves it independently of the UserName-is-email convention.
> 3. **The header overflowed a 375 px screen by 37 px** after the new password link (browser QA). The wordmark is now hidden visually below 600 px.
> 4. **Pre-existing since Phase 10: `Auth.restore()` rethrew on a refused refresh token**, leaving a blank page instead of the sign-in screen after a reload (browser QA). It now returns `false`.
> 5. **The account 404 named the requested id in `instance`** (browser QA case 7). `[IdFreeNotFoundResponse]` now publishes the route template there; `detail` was already correct.
> 6. **Pre-existing documentation gap:** `GET /api/v1/users` was missing from `Architecture.md` §5.2's inventory. Added.
>
> **Permanent CI now covers the Dashboard.** `ci.yml` gained a `dashboard` job (install, lint, unit tests, production build), so the older statements below that CI does not build or test the Dashboard are history.
>
> The QA branch and its artifacts (the latest run's expire 2026-12-22) are kept until deleted by decision.

> *History — the entry below describes `main` before Slice 1.*

> **2026-11-30 — Finding A (D115) is MERGED and VERIFIED.** `origin/main` is at **`d8bdee1eb0d69b82211f1632a228f466886ed13a`**, the merge of **PR #39**: a true merge commit with parents `1ee1809` (the previous `main`, PR #40) and `165c1bd` (the PR head). Its tree is identical to the PR head's. **Verify the actual `origin/main` before relying on this entry.**
>
> **Merged since PR #38 (`97cff8d`), in order:**
> - **PR #40 → `1ee1809` — D116.** `System.Security.Cryptography.Pkcs` pinned to 10.0.15 in `RenoTrack.Infrastructure.csproj`, a security fix rather than a suppression, for GHSA-2fmv-rv2c-59x7 and GHSA-846f-f764-76mx. Those advisories had broken restore for every new CI run.
> - **PR #39 → `d8bdee1` — Finding A, D115.** Admin editing of an Inspector-owned Angebot. D115 is the full record; the entry below is the verification record.
>
> **CI on `main`'s merge commit `d8bdee1` is fully green** — run `46523688846`, `build-and-test` and `database-backed-tests` both **success**. Measured there: **3,573 passing, 0 failing**.
> - Domain **488**
> - Application **659**
> - Infrastructure **467** (LocalDB)
> - Api **591** (LocalDB)
> - Website **1,321**
> - MediaPrep **20**
> - Documents **27**
>
> CI does not build or test the Dashboard. Its last local measurement, 134 specs on 2026-10-23, has not been re-measured since. **Migrations: 16.**
>
> **Browser QA of Finding A: 13/13 PASS** in run `46440689002`, with the real API, Dashboard, Chrome and LocalDB on `windows-latest`. The Product Owner reviewed the screenshots visually. The details are in the entry below. The temporary branch `qa/finding-a-browser` and its artifacts (expiring 2026-12-14) are kept until deleted by decision. They were never merged and are not part of `main`.
>
> **Finding A is no longer a candidate for next work.** No later slice has started — not Finding B, not the time-policy slice, not anything else in `NEXT_STEPS.md` §8. The next point is the Product Owner's choice, design review first. `HANDOFF_PROMPT.md` is current as of this entry.

> *History — the entry below was written in PR #39 before it was merged. Its "NOT MERGED" and "awaiting review and merge" statements are superseded by the entry above. Its verification record stands.*

> **2026-11-30 — Finding A, Admin editing of an Inspector-owned Angebot (D115): IMPLEMENTED, VERIFIED AND MERGE-READY. NOT MERGED.** It is **PR #39** (`feature/admin-angebot-editing`), **open and awaiting the Product Owner's review and merge**. Its code head is `fb8bfef2fca5b079f3ab847943809d79df612f8f`; this documentation-only commit sits on top of it and changes nothing else. **Verify the actual `origin/main` and PR #39 before relying on this entry.**
>
> **Branch and base:**
> - The Finding A commit is `68751a3` (branched from `main` at `97cff8d`). `fb8bfef` is a true merge of `main` at `1ee1809` into the branch, so the PR now contains **D116**.
> - **`main` is at `1ee1809ac7cbcf175afad34e3f978e17ac8d1976`** (PR #40, D116): `System.Security.Cryptography.Pkcs` pinned to 10.0.15, which closed GHSA-2fmv-rv2c-59x7 and GHSA-846f-f764-76mx. Those advisories had broken restore for every new CI run, PR #39's included.
> - The merge had one conflict, in `ARCHITECTURE_DECISIONS.md`, because D115 and D116 were both appended at the end. It was resolved as D115 then D116, both texts byte-identical to their sources. Relative to `main`, the PR's content is unchanged by the merge.
>
> **CI on PR #39 is fully green** — run `46166278194` on `fb8bfef` (2026-11-28): `build-and-test` **success**, `database-backed-tests` **success** (LocalDB). This is the first full run of every suite with the 409 sanitisation in place, so the "full re-run" the entry below left outstanding is done, by CI. Per-suite counts are in that run's logs and are not transcribed here.
>
> **Browser QA: COMPLETED — 13 of 13 cases PASS** in GitHub Actions run **`46440689002`** (2026-11-30, `windows-latest`). This was real application QA, not unit tests:
> - **Stack:** the real API (https launch profile, Development) on a fresh LocalDB database with all 16 migrations applied, and the real Dashboard (`ng serve` behind the unchanged `proxy.conf.json`), driven in installed Chrome by Playwright 1.65.1.
> - **Data:** seeded only through the real API — Admin, two Inspectors, five Leads with completed Inspections, four Angebote and a Catalog item.
> - **Startup gates:** seven, all passed — LocalDB, API, migrations, three logins with the expected roles, Dashboard, `/api` proxy, login page.
> - **The 13 cases:**
>   1. An Admin edits an Inspector's Draft: sections, manual and Catalog-picker lines, edit, remove. The UI totals equal the API's, and the stored net equals the sum of the lines.
>   2. An Admin edit in `ChangesRequested` returns the Angebot to `Draft`.
>   3. An Admin submit names the author and sends no review email (review-notification calls 1 → 1).
>   4. `InReview` offers no editing; "Zur Korrektur zurückholen" returns the Angebot to `Draft`, which is editable again.
>   5. The correcting Admin submits and approves (self-approval).
>   6. `ApprovedInternally` offers no editing.
>   7. An Admin cannot create, duplicate or save-as-Catalog: absent in the UI (present for the Inspector as control), and the API answers 403.
>   8. A stale write gets one generic 409 with no id in `instance`; the dialog closes, the tab re-reads, and the server keeps the winning value with the version moving by exactly one.
>   9. An Inspector edits and submits their own Angebot, and the review email is sent (1 → 2).
>   10. The Inspector is not offered return-for-correction, and the API answers an empty 403.
>   11. An Inspector cannot read or edit another Inspector's Angebot (403, with the other Inspector as control).
>   12. Audit rows checked by SQL: Admin edits and returns are logged with the Admin as performer, Inspector edits are not, and Details carry no amount or text.
>   13. German/English labels, a keyboard-visible focus ring on the new button, and no horizontal overflow at 375 px.
> - **Screenshots were reviewed visually by the Product Owner:** no visual or behavioural defect.
> - **Evidence:** artifacts `finding-a-qa-screenshots`, `finding-a-qa-traces` and `finding-a-qa-logs-and-results`, retained until 2026-12-14. Every output file was scanned for the run's secrets, with traces expanded, before upload, and none was found.
> - **The harness is temporary:** the branch `qa/finding-a-browser` adds only a workflow and a Playwright script, installs Playwright outside the repository, is never merged, and is kept until deleted by decision. No product file, package file or `proxy.conf.json` was changed for QA.
> - **Two earlier runs, `46304380060` and `46439481810`, are NOT RUN for Finding A, not failures of it.** The harness started the API in one step and used it in a later one. GitHub Actions ends a step's processes when the step finishes, so nothing listened on 7060 by Gate 6, and the proxied login answered 500. Fixed in the harness alone.
> - **Known harness-reporting defect, not a product defect:** the Case 12 step runs in Windows PowerShell 5.1, which read `results.json` in the wrong encoding and wrote it back. Non-ASCII characters (`€`, `ü`) in the artifact's `results.json` and in the job summary are therefore mojibake. The tests and their results are sound.
> - **Why CI rather than a local machine:** the current development machine has no working SQL Server LocalDB. The SQL Server 2022 LocalDB installer fails there with error 1920, its bundled SQL Server VSS Writer service not starting, so that route was closed by decision. The Smart App Control block in the entry below concerned an earlier environment.
>
> **No longer blocking the merge:** browser QA, the full test run and CI. **Remaining:** the Product Owner's review, then the merge — only with explicit permission. **D115's decisions and Finding A's scope are unchanged. No other slice has started** — not Finding B, not the time-policy slice, not anything else.

> *History — the entry below is the state on 2026-10-23, before Finding A was committed, opened as PR #39, run through CI or browser-QA'd. Its "uncommitted", "CI has not run", "full re-run outstanding" and "Browser QA blocked" statements are superseded by the entry above.*

> **2026-10-23 — Finding A, Admin editing of an Inspector-owned Angebot (D115): IMPLEMENTED AND TESTED, NOT FULLY VERIFIED, NOT READY TO MERGE.** It lives as uncommitted changes on `feature/admin-angebot-editing`, branched from `main` at `97cff8d` (PR #38). Nothing has been committed, pushed or opened as a PR. **Browser QA has NOT been executed**, and it remains an explicit outstanding gate (below). **Verify the actual `origin/main` and the branch before relying on this entry.**
>
> **What it does (approved before implementation; D115 is the full record):**
> - **Admin editing.** An Admin edits an Inspector's Angebot like its Inspector: sections, lines, the Catalog picker. This applies only while the Angebot is `Draft`/`ChangesRequested`, under the unchanged Domain edit lock. `ApprovedInternally` and every later state stay immutable.
> - **Return for correction.** New Admin-only "Zur Korrektur zurückholen" (`InReview → Draft`, SRS FR-5.5, `POST …/return-for-correction`). It records no comment and sends no email. The Angebot must then be submitted and approved again, and the correcting Admin may approve it.
> - **Admin submit.** An Admin may submit any editable Angebot; the confirmation names the author. No review email is sent for it (FR-9.2).
> - **Unchanged authorship.** `CreatedByInspectorId` never changes. Every Admin builder mutation is audited (`AngebotEditedByAdmin`), and so is every return for correction (`AngebotReturnedForCorrection`). Inspector edits stay unaudited.
> - **Admin non-goals:** create, duplicate and save-as-Catalog stay Inspector-only.
> - **Concurrency.** `Angebot.Version` is an explicit counter that each of the twelve public mutators increments, and it is the EF concurrency token. **Migration #16 `AddAngebotVersion`.** Every content or review write carries a required `expectedVersion`: in the body, or as a query parameter on a DELETE. On a 409 the Dashboard closes the dialog, shows one message and re-reads.
> - **One sanitised 409.** The nine versioned writes carry `[GenericConflictResponse]`. A stale version, an Angebot no longer editable and a lost race all publish one fixed detail, with the route template as `instance`, so no id or internal state reaches the response. The Domain's own message, which names the Angebot id and its status, is still logged with the exception. Sanitised at the API boundary: CLAUDE.md §17 forbids rewrapping a Domain exception in Application.
> - **Documents.** SRS §3.4 stands and PermissionMatrix §3/§4 were corrected to match. Also updated: StateMachine §2, Architecture §5.2/§5.3/§6.2, ERD, CLAUDE.md (§2, §6, §10, §16, §17, §21, §22, §23), D115, Sequence Diagram §4/§5, Wireframes D3 and NEXT_STEPS §8. BusinessRules is unchanged (BR-1 holds).
>
> **Baseline reproduced first.** The new LocalDB race suite (`AngebotConcurrencyTests`, 14 cases) was written and run against `main`'s model before any production change, and all 14 failed there. With lines adding up to €440.00, two concurrent line edits left a stored `NetTotal` of €370.00 or €190.00, and edits staged on a Draft committed after submission or approval. After the fix all 14 pass, on 3 runs, then the full suite, then 5 more runs.
>
> **Tests, measured locally and never by CI** (baselines are the PR #37 CI figures). These are the last runs that actually completed, recorded run by run rather than combined:
> - **Full suite on a clean build, 2026-10-13, before the 409 sanitisation was added:**
>   - Domain 455 → **488** (+33)
>   - Application 611 → **659** (+48)
>   - Infrastructure 453 → **467** (+14, LocalDB)
>   - Api 562 → **586** (+24, LocalDB)
>   - Website **1,321**, MediaPrep **20** and Documents **27** (unchanged)
>
>   That run totalled **3,568, all passing** (+119). Build: 0 warnings, 0 errors.
> - **After the 409 sanitisation, the Api suite only: 591, all passing** (+5 over 586: the new `AngebotConflictResponseTests`). The sanitisation touched only the Api project and the Api tests, so the other suites were not re-run.
> - **The suite has never been run as a whole with the 409 sanitisation in place.** A combined figure is therefore not recorded here; the final full re-run is an outstanding action, and it may meet the same Smart App Control block as the API (below).
> - **Migrations: 16**; `has-pending-model-changes` reports none. The generated migration has exactly one `AddColumn` and the matching `DropColumn`.
> - **Dashboard: 124 → 134 specs**, lint clean, build 395.21 kB. The sanitisation changed no Dashboard code.
> - **CI has not run.**
>
> **Mutations: 14, each caught and restored byte-identical (SHA-256 checked):**
> - removing the token;
> - one mutator skipping its increment, caught by both the Domain and race suites;
> - dropping the ownership guard;
> - inverting the Admin-audit condition;
> - dropping the approval's freshness check;
> - sending the review email on an Admin submit;
> - opening A3 to an Inspector;
> - making the scope helper fail open;
> - narrowing a builder role gate back to Inspector;
> - on the Dashboard: A3 offered to an Inspector, approve sending a fixed version, and removing the 409 handling;
> - removing the boundary's 409 rewrite (13 Api tests failed), and removing the marker from the line-correction endpoint (3 failed).
>
> Two first forms did not compile and were not counted: an `if (false)` audit mutation (unreachable code is an error under `TreatWarningsAsErrors`), and a marker mutation whose anchor missed the file's line endings.
>
> **HTTP QA** ran against a separate, freshly migrated database, **`RenoTrack_AdminEditQA`** (storage root `storage-admineditqa`), seeded through the real API: two Leads taken to Inspector-owned Angebote. As Admin:
> - a stale `expectedVersion` gave 409, with the generic detail and no id;
> - a missing one gave 400 on both a PUT and a DELETE;
> - a current one gave 200, with the version moving by one and the stored net total correct;
> - an Inspector's return-for-correction gave 403;
> - Admin create and duplicate gave 403.
>
> That HTTP pass ran **before** the 409 sanitisation was added; the sanitisation is covered by the Api suite and its two mutations, not by HTTP QA.
>
> **BROWSER QA: NOT EXECUTED — BLOCKED BY AN ENVIRONMENT CONDITION. This is not a test pass.**
> - **Blocker:** Windows **Smart App Control**, policy **`VerifiedAndReputableDesktop`** (GUID `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`), enforcing.
> - **Evidence:** Code Integrity **event 3077** with status **`0xc0e90002`**, each paired with **event 3033** ("did not meet the Enterprise signing level requirements"). The API fails with **`0x800711C7`** ("An Application Control policy has blocked this file") when loading the newly built, unsigned `RenoTrack.Domain.dll` / `RenoTrack.Application.dll`, whose hashes have no reputation.
> - **Persistence:** it is not path-based. The same worktree path, and the main checkout's unsigned copies, loaded on 2026-10-13/14, and Microsoft-signed dependencies are never blocked. Every controlled attempt on 2026-10-23 was blocked, including one after a full Windows restart; each was a single documented non-deterministic rebuild plus a single start.
> - **Not a RenoTrack defect.** No Windows security setting was changed, Smart App Control was not disabled or bypassed, no binary was signed or copied elsewhere, and no other environment was used.
> - **No main or shared database was touched.** The main checkout was not used for QA.
> - **Earlier, separately:** before the block appeared, a browser sign-in on the QA database was refused because the typed password did not match the configured development password. The account and the configured password were verified (a programmatic login returned 200), and no password was reset.
>
> **QA environment as left:** `RenoTrack_AdminEditQA` exists on `(localdb)\MSSQLLocalDB` with migration #16 applied, two seeded Draft Angebote and an active, unlocked development Admin. The worktree's gitignored `appsettings.Development.json` points at it. The temporary `api-https` launch entry used for QA has been reverted; `.claude/launch.json` is identical to `main`.
>
> **Remaining before commit:** browser QA once Smart App Control allows the build to load; a final full test run with the 409 sanitisation in place; then the Product Owner's review of the diff, and commit, push, PR and merge, each only with permission, the merge only after every CI check passes. **No other slice has started.**

> *History — the entry below is the state before finding A.*

> **2026-10-13 — Phase 14 Slice 3b (the customer's invoice page and token-based PDF download, D114) is MERGED and VERIFIED.** `origin/main` is at `d9cd6495934746d6a93b9a75c163c87b50605cfa` (PR #37, a true merge commit on top of `01bd289`). The slice's head commit is `912f5233c4d080794a922c4c1355a9af500d1d81`. The merge added no content beyond that head. **This completes the invoice side of Phase 14. No later slice has started.**
>
> **Tests, measured in CI — 3,449 passing, 0 failing,** both on PR #37 and on the push run for the merge commit on `main`. Both jobs passed (`build-and-test`, `database-backed-tests`):
> - Domain **455**
> - Application **611**
> - Infrastructure **453** (LocalDB)
> - Api **562** (LocalDB)
> - Website **1,321**
> - MediaPrep **20**
> - Documents **27**
>
> These match the local figures in the entry below. Build: 0 warnings, 0 errors. Migrations: **15** (3b added none). **Dashboard: 124 specs, lint clean, build succeeding — measured locally**, since CI does not build or test the Dashboard.
>
> **What 3b settled** is in the entry below and in D114, and was approved before implementation. **Recorded, not fixed:** the two pre-existing `customer.css` accessibility defects, and the unchanged invoice-link lifetime and re-issue gap (`NEXT_STEPS.md` §8g, §8h).
>
> **Next: chosen fresh from this `main` by the Product Owner, design review first.** No work on A, B, the time-policy slice, invoice link re-issue, the `customer.css` defects or Phase 15 has started. The candidates and their open decisions are in `NEXT_STEPS.md` §8, and their order is not decided. `HANDOFF_PROMPT.md` is current as of this entry and is what a fresh session should be given.

> *History — the entry below describes Slice 3b before it was merged and before CI ran. Superseded by the entry above.*

> **2026-10-12 — Phase 14 Slice 3b (the customer's invoice page and token-based PDF download, D114): implemented, tested, mutation-checked and QA'd on `feature/phase-14-slice-3b-customer-invoice`, branched from `main` at `01bd289` (PR #36, Slice 3a's merge).** Whether it has since been merged, and at which commit, is not recorded here. **Verify the actual `origin/main` and the Slice 3b PR before relying on this entry.**
>
> **What it does (approved before implementation; D114 is the full record):**
> - **The emailed `/invoice/{token}` link now resolves** to a server-rendered, read-only German page:
>   - **Open:** the amounts and the due date.
>   - **Paid:** a "bezahlt" banner and no due date.
>   - **Void:** a cancelled banner, no due date, and a note that the PDF shows the invoice as issued.
>   - **No archive:** the page says no PDF is available here.
>   - **Failures:** 404, 410 and 503 pages, with the expired page promising no new link.
> - **`/invoice/{token}/pdf`** passes through the new **`GET /api/v1/public/invoices/{token}/document`**. It serves **the PDF archived at send, byte for byte, for any status including Void**, never renders, and never consumes the link.
>   - The API's handler holds no PDF generator and no unit of work, which a reflection test pins.
>   - The Website buffers the response and checks `application/pdf`, the `%PDF-` signature and a 10 MiB bound before serving it. It re-derives the file name through the API's allowlist. Every failure becomes its own German page.
> - **The public read gained `documentAvailable` (boolean) only.** The storage key, the path and the internal id never leave the server.
> - **The read's 404s no longer name an internal id.** The Invoice lookup was approved. The Project and Customer lookups in the same handler are a small security-hardening addition, approved after it was found, and extend to no other endpoint.
> - **Both Website typed clients are registered through one helper** that always applies `RemoveAllLoggers()`, and `TokenExposure` and the marketing guards now cover `/invoice/`.
> - **Unchanged:** Slice 3a's send, archive, Admin download, email and retry; the Domain; the Dashboard; the token lifetime and re-issue; migrations.
> - **Accepted and documented:** whoever holds a valid link can download the PDF, including the customer's address it prints. `no-store` does **not** remove the token URL from browser history or a download list.
>
> **Verification blocker, then resolved:** Windows Application Control (`0x800711C7`) blocked every .NET assembly on this machine, including previously runnable ones, for part of the slice. Nothing was executed or counted while it held. After it cleared it recurred intermittently; each blocked run was discarded and rerun after the documented non-deterministic rebuild.
>
> **Tests, measured locally** (baselines are the Slice 3a figures):
> - Domain 455 (unchanged)
> - Application 588 → **611** (+23)
> - Infrastructure 453 (unchanged, LocalDB)
> - Api 535 → **562** (+27, LocalDB)
> - Website 1,136 → **1,321** (+185)
> - MediaPrep 20 and Documents 27 (unchanged)
>
> That is **3,449, all passing** (+235), run twice with identical counts: before the mutations, and after a clean rebuild of the restored tree. Build: 0 warnings, 0 errors. **Migrations: 15**; `has-pending-model-changes` reports none. Dashboard: 124 specs, lint clean, build 393.60 kB (unchanged). **CI has not run yet**; it is the authority, including for the Documents job.
>
> **Mutations: 19, each caught and restored byte-identical** (SHA-256 checked); D114 lists them. The first forms of four mutations did not compile, and an `[Authorize]` on the anonymous action cannot be built under the ASP0026 analyzer. None of these was counted.
>
> **Browser and HTTP QA** used a separate, freshly migrated database, **`RenoTrack_Slice3bQA`** (storage root `storage-slice3bqa`). It was seeded through the real API with five sent invoices, of which one was paid, one voided, one had its key cleared to stand for an invoice sent before archiving, and one had an expired link. The Website ran from its publish directory in Production. The results:
> - **States:** every state renders the approved copy with the right status.
> - **PDF downloads:** Open, Paid and Void PDF downloads are byte-identical to the archived files.
> - **Headers:** the token-route headers are present on every page and PDF response.
> - **Links:** none was consumed.
> - **Token exposure:** the token appears only in the same-origin `href`. No storage key or API origin appears in any page or header.
> - **Outage:** stopping the API gives 503 on both routes.
> - **Logs:** a search of both application logs for 19 needles (tokens, keys, file names, the storage root) found 0 hits.
> - **Layout and keyboard:** 375 px has no overflow, and keyboard focus is visible on the PDF link.
>
> **QA found two defects, both pre-existing (Phase 11 `customer.css`) and shared with the Angebot page, recorded rather than fixed by Product Owner decision (`NEXT_STEPS.md` §8h):** at 200 % text on 375 px the summary total row cannot wrap and the page scrolls sideways; in dark mode the primary button is 2.29:1 (WCAG AA fails).
>
> **Environment:** the LocalDB databases **`RenoTrack_Slice3bQA`** (this slice), **`RenoTrack_Slice3aQA`** and **`RenoTrack_Slice2bQA`** hold QA data only; ask before dropping any of them. The worktree's gitignored `appsettings.Development.json` points at the 3b QA database.
>
> **Next:** the Product Owner's diff and code review. Then commit, push, PR and merge, each only with permission, and the merge only after every CI check passes. **No later slice has started**; the candidates are in `NEXT_STEPS.md` §8.

> *History — the entry below is the state before Slice 3b.*

> **2026-10-04 — Phase 14 Slice 3a (the archived invoice PDF, D113, BR-15): implemented, tested, QA'd and reviewed on `feature/phase-14-slice-3a-invoice-archive`, branched from `main` at `fd9e52b` (PR #35).** Whether it has since been merged, and at which commit, is not recorded here — **verify the actual `origin/main` and the Slice 3a PR before relying on this entry.** Slice 3 was split by decision: 3a here; **3b — the customer's `/invoice/{token}` page and token-based PDF download — is the next slice, in its own chat.**
>
> **What it does (approved before implementation, with one correction):**
> - **Sending an invoice issues it as a PDF, once.** The send handler computes a storage key (`invoices/{id}/{guid}.pdf`), `Invoice.Send(key)` guards and records it, the document is assembled and rendered, the file is written **before** one `SaveChangesAsync` for the Invoice and its token link, and the customer's email carries **the same bytes** as an attachment. The commit is not cancellable by the request, and **only a lost concurrency race (a provable rollback) removes the written file** — any other commit failure keeps it, because the row may have committed (found and fixed in the pre-commit code review, D113).
> - **The archive is the issued invoice and is never regenerated (BR-15)** — not after Paid or Void, not after an address correction, not to repair a missing file. Invoices sent before 3a have none and get none.
> - **Admin-only download** `GET /api/v1/invoices/{id}/document` (Inspector: empty-body 403, because the document prints the customer's address); `hasDocument` on `InvoiceDto`/`ProjectInvoiceDto`, never the key.
> - **Email retry reads the archive**, never renders; a missing file is a recorded failure, never a silent link-only email.
> - **`Invoices.Status` is a concurrency token**: a losing concurrent send is a 409 and its PDF is removed; Send/Paid/Void races are 409 too (accepted).
> - **Errors separated by cause:** missing address/description/VAT lines ⇒ 409; missing `CompanyLegalIdentity` ⇒ `DocumentConfigurationException` ⇒ **500**; any rendering fault ⇒ `DocumentRenderingException` ⇒ **500** — no detail in the body.
> - **Migration #15** `AddInvoiceDocumentFileUrl`: one nullable column; the token is snapshot-only.
> - **Dashboard:** an Admin "PDF" button per archived invoice, the send dialog saying the PDF is archived and attached, and a refused send that closes its dialog and names the likely cause.
> - **Transitional, by decision:** the emailed `/invoice/{token}` link still points at a Website page that does not exist until 3b; the attachment carries the document meanwhile.
>
> **Tests, measured locally from clean builds** (baselines are the PR #34 CI figures): Domain 442 → **455** (+13), Application 552 → **588** (+36), Infrastructure 424 → **453** (+29, LocalDB), Api 517 → **535** (+18, LocalDB), Documents 23 → **27** (+4 — **ran locally this time**; the Application Control block is intermittent, and the documented `--no-incremental` rebuild cleared it), Website **1,136** and MediaPrep **20** unchanged — **3,214, all passing** (+100). 0 warnings, 0 errors. Migrations: **15**, no pending model changes. Dashboard: 108 → **124** specs (+16), lint clean, build 393.60 kB. Local runs hit the Application Control block several times (0x800711C7); each was cleared by the documented rebuild and rerun, and no blocked run was counted.
>
> **Concurrency:** a staged race through the real handler, LocalDB, disk and renderer — both sends held after their write until both had written — passed in five consecutive runs of 15 races each: one winner, one 409, one archived file, one token link every time.
>
> **Adversarial verification — 17 mutations, each caught and restored byte-identical (SHA-256 checked):** writing after the commit; no cleanup after a lost race (caught by the Application tests and, separately, by the real race on LocalDB and disk); cleanup after *any* commit failure; the commit taking the request's cancellation token; a fresh render as the attachment; no Status token; an anonymous download; `hasDocument` always true; the file name taken from the key; the configuration error as an `InvalidOperationException`; no rendering wrap; `Send` dropping the key; a missing-file error leaking its path; a link-only retry fallback; no partial-write cleanup; a Draft download not refused; and the Dashboard capability ignoring the role. One first attempt (the Draft-download mutation) did not compile and was rewritten before it counted.
>
> **Browser QA** against a separate, freshly migrated database (**`RenoTrack_Slice3aQA`**), seeded through the real API (a phone Lead with no address, a 7 % + 19 % Angebot through review, customer approval by token, conversion, invoices):
> - **Refused send:** with no billing address, both sends answered 409; the dialog closed with the new message; the invoices stayed Draft with no key, no token link and no file.
> - **Send and archive:** after adding a two-line address, the send succeeded and one PDF was archived. It printed the fictional company identity, the address as entered and the per-rate split. The no-op sender logged `AttachmentBytes` equal to the file's size.
> - **Download:** the PDF button appeared with an accessible label naming the invoice and saved `Rechnung-RE-2026-00001.pdf`. The API served `application/pdf`, `attachment`, `no-store` and `nosniff`, byte-identical to the file on disk. An Inspector got an empty 403, a Draft 409, anonymous 401.
> - **After void and correction:** voiding the invoice and correcting the address left it downloadable and byte-identical, still one file. A Draft sent afterwards printed the corrected address.
> - **Language and layout:** the English strings and the send dialog read correctly. At 375 px the page does not overflow and the table scrolls inside its wrapper.
> - **Inspector view:** every invoice row, with no PDF button, no actions and no billing panel. Their only request was `GET /projects/1`: no customer read and no document fetch.
> - **Logs:** the storage key appeared in no API log line.
>
> No defect was found in QA.
>
> **Environment:** the LocalDB databases **`RenoTrack_Slice3aQA`** (this slice) and **`RenoTrack_Slice2bQA`** (2b) both hold QA data only; ask before dropping either. The worktree's gitignored `appsettings.Development.json` points at the 3a QA database.
>
> **Next:** publishing 3a (commit, push, PR, merge) needs the Product Owner's permission for each step, and the merge waits for every CI check to pass, including the Documents job. Once it is merged, start **Slice 3b** in a new chat, from a freshly fetched `origin/main`.

> *History — the entry below is the state before Slice 3a.*

> **2026-10-04 — Phase 14 Slice 2b (customer address correction, D112) is MERGED and VERIFIED. `origin/main` is authoritative at `a87d7a57864dc805808df1a0f4339c9737b90b2c` (PR #34, a true merge commit); the slice's head commit is `62c749aabd743a4f838dcdb00d328c23cdb47096`. No later slice has started.**
>
> **Tests, measured in CI on PR #34 — 3,114 passing, 0 failing:** Domain **442**, Application **552**, Infrastructure **424** (LocalDB), Api **517** (LocalDB), Website **1,136**, MediaPrep **20**, **Documents 23/23** — the PDF tests that cannot run on the development machine ran and passed in CI's Linux job, which closes 2b's last open verification. Build 0 warnings, 0 errors. Migrations: **14**, no pending model changes (2b added none). **Dashboard: 108 specs, lint clean and build succeeding — measured locally**, since CI does not build or test the Dashboard.
>
> **What 2b settled (approved before implementation; D112 is the full record):** an Admin sets or corrects `Customer.Address` — the one BR-5 prints on every invoice, and which every Customer converted from a website Lead lacks. `Customer.CorrectAddress` is the aggregate's only mutator (required, trimmed, at most the Customer's own `MaxAddressLength` = 500, never cleared). Admin-only `GET /api/v1/customers/{id}` and `PUT /api/v1/customers/{id}/address`; `CustomerDto` is exactly `id, leadId, name, address`. Audited as `CustomerAddressCorrected`. Dashboard: an Admin-only "Rechnungsanschrift" panel on the Project detail. **Unchanged:** Invoice behaviour, Lead, conversion, the contact form, `ProjectDetailDto`. No name/email/phone correction, no Customers list.
>
> **Verification is complete:** seven production mutations caught and restored byte-identical, the two Dashboard fixes each guarded by their own spec, and browser QA against a separate database.
>
> **Carried forward, deliberately not fixed:** the API suite cannot detect a handler that omits its own `SaveChangesAsync` while it audits afterwards, because `AuditService` saves on the request's shared `DbContext` and flushes the pending change — a recorded **pre-existing** hazard (`NEXT_STEPS.md` §5a and §8f), caught only by the Application tests. Also recorded in §8f: customer name/email/phone correction, and the D109 length gap on `PUT /api/v1/leads/{id}`.
>
> **Environment:** the LocalDB database **`RenoTrack_Slice2bQA` still exists and holds QA data only**; ask before dropping it. (`RenoTrack_Slice2QA`, from Slice 2, no longer exists.)
>
> **Next: chosen fresh from this `main`.** No Slice 3 work, and no work on A, B or the time-policy slice, has started. Candidates and their open decisions are in `NEXT_STEPS.md` §8, and their order is the Product Owner's to decide; each starts with a design review.
>
> `HANDOFF_PROMPT.md` is current as of this entry and is what a fresh session should be given.

> *History — the entry below describes Slice 2b before it was committed, pushed and merged. Superseded by the entry above. (After that entry was written, review added two Dashboard fixes and a seventh mutation, bringing the Dashboard to 108 specs.)*

> **2026-10-03 — Phase 14 Slice 2b (customer address correction, D112) is implemented on `feature/phase-14-slice-2b-customer-address`, off `main` at `debbcbf` (PR #33). Not committed, not pushed, not merged.**
>
> **What it does:** an Admin sets or corrects a Customer's address — the one BR-5 prints on every invoice, and which every Customer converted from a website Lead lacks (the contact form collects none). Approved before implementation (H1–H6 plus one correction):
> - `Customer.CorrectAddress(string)` is the aggregate's **only** mutator: required, trimmed, at most **`Customer.MaxAddressLength` = 500**, never cleared. The constant is the Customer's own, not an alias of `Lead`'s; a Domain test pins `Lead.MaxAddressLength <= Customer.MaxAddressLength`.
> - **Admin only, role-based** (no ownership check): `GET /api/v1/customers/{id}` and `PUT /api/v1/customers/{id}/address`. `CustomerDto` is exactly `id, leadId, name, address` — no email, no phone. The address is **not** on `ProjectDetailDto`, which every Inspector may read.
> - Audited as `CustomerAddressCorrected` against the Customer, after the save, with no address in `details`.
> - Dashboard: an Admin-only "Rechnungsanschrift" panel on the Project detail with a multi-line textarea (`customer-capabilities.ts`).
> - **Unchanged:** Invoice behaviour (the document reads the Customer at render time), Lead, conversion, the contact form. No migration, no concurrency token, no notification, no Customers list. Name, email and phone stay uncorrectable.
>
> **Tests, measured locally from a clean rebuild** (baselines are the PR #32 CI figures): Domain 429 → **442** (+13), Application 530 → **552** (+22), Infrastructure 419 → **424** (+5, LocalDB), Api 498 → **517** (+19, LocalDB; 15 endpoint tests plus 4 cases the reflection-driven DI test discovered), Website **1,136** and MediaPrep **20** (unchanged) — **3,091 executed, all passing.** **Documents 23** (unchanged) could not run locally — Windows Application Control blocked a third-party DLL — so CI's Linux job is its verification. **Expected CI total: 3,114.** 0 warnings, 0 errors. Migrations: **14**, `has-pending-model-changes` reports none. Dashboard: 94 → **108** specs (+14), lint clean, build 392.71 kB.
>
> **Adversarial verification — six mutations, each caught and restored byte-identical (SHA-256 checked):** the controller's Admin role attribute (2 API tests), the Domain blank guard (4), the Domain length guard (1), the validator's maximum (1), the handler's save (2 Application tests — **the API suite cannot see it**, because `AuditService` saves on the shared `DbContext`; recorded in D112 and `NEXT_STEPS.md` §8f), and the Dashboard capability (2 specs).
>
> **Browser QA** against a separate, freshly migrated database (`RenoTrack_Slice2bQA`), seeded through the real API with a website Lead taken to a Project: the panel showed no address; a blank save was refused at the field with no request; a two-line address saved, persisted across a reload, printed both lines, and wrote one audit row by the Admin with no details; English strings correct; 501 characters refused at the field; a 500-character unbroken address and the dialog both fit a 375 px screen; the Inspector saw no panel and made no customer request, and the API answered the Inspector's GET and PUT with an empty 403. **One defect found and fixed:** the new panel sat flush against the invoices panel.
>
> **Next:** your review of the diff, then commit, push, PR and merge — each only with your permission, and merge only after CI (including the Documents job) is green.

> *History — the entry below is the state before Slice 2b.*

> **2026-10-01 — Phase 14 Slice 2 (the Invoice document, D111) is MERGED and VERIFIED. `main` is at `dff57c4165fdc3bb648a9b91c1c3a16379f69ba5` (PR #32). No later slice has started.**
>
> **Tests, measured in CI on PR #32 — 3,055 passing, 0 failing:** Domain **429**, Application **530**, Infrastructure **419** (LocalDB), Api **498** (LocalDB), Website **1,136**, MediaPrep **20**, **Documents 23** — the 23 PDF tests that cannot run on the development machine ran and passed in CI's Linux job, which closes Slice 2's open verification. Build 0 warnings, 0 errors. Migrations: **14**, no pending model changes. The Dashboard is not built or tested by CI; its figures are local: 94 specs (81 existing + 13 new), lint clean, build 391.77 kB.
>
> **What Slice 2 settled (all approved before implementation; D111 is the full record):**
> - **The Invoice calculates its own VAT** from the originating Angebot's rate mix: `Invoice.Create` takes the Admin's gross and the mix and stores **one `InvoiceVatLine` per VAT rate**; net and VAT are the lines' sums. No caller may send a net amount, a VAT amount, a rate or a line. An `InvoiceVatLine` is a calculated result, not an invoice line — `InvoiceLine` stays deferred.
> - **`GrossAmount` remains the Admin's input** (FR-8.1 instalments).
> - **`Description` is required, at most 500 characters** after trimming; an **optional service date or period**; **no quantity field** (a legal-review question, Q20).
> - **An issued invoice is immutable; a correction is void and reissue** (BR-9).
> - **The invoice date and number year come from one server instant read in Europe/Berlin** (D111 Part 6). The stored value is the UTC instant. **This covers the Invoice only** — the general UTC/time-policy questions remain future work (`NEXT_STEPS.md` §8e).
> - **PDF rendering is prepared, not wired:** `InvoiceDocument`, `InvoiceDocumentFactory` and `IPdfGenerator.RenderInvoice` exist with no production caller; Slice 3 wires them.
> - **Customer address correction is outside Slice 2** — the document assembler refuses an invoice whose customer has no address.
>
> **Next: the Product Owner chooses.** Candidates in `NEXT_STEPS.md` §8, **order not decided, none started**: Slice 3 (archive, download, email attachment); 2b (customer address correction); A (Admin editing of an Inspector's Angebot — design first); B (Angebot revisions after sending, SRS OQ-4 — design first); a time-policy slice for the remaining UTC dates (design first).
>
> `HANDOFF_PROMPT.md` is current as of this entry and is what a fresh session should be given.

> *History — the entry below describes Slice 2 before it was merged and before CI ran the Documents tests. Superseded by the entry above.*
>
> **2026-10-01 — Phase 14 Slice 2 (the Invoice document, D111) is implemented on `feature/phase-14-slice-2-invoice-document`, off `main` at `3f4f8f9`. Not merged.**
> - **VAT:** the Invoice aggregate now calculates its own per-rate split. `Invoice.Create` takes the Admin's gross and the originating Angebot's rate mix and stores one `InvoiceVatLine` per rate; net and VAT are the lines' sums. No caller can supply a net amount, a VAT amount, a rate or a line. "One VAT rate" (D110's first resolution) was replaced in design review, because it would have broken FR-8.2 and BR-6.
> - **New fields:** a required `Description` (≤ 500 characters, one constant for validator, Domain and schema) and an optional service date or period. No quantity, by decision — recorded for the legal reviewer (Q20). No invoice editing: void and reissue.
> - **Migration #14** `AddInvoiceDescriptionServicePeriodAndVatLines`: three `Invoices` columns, the `InvoiceVatLines` table, a unique `(InvoiceId, Rate)` index. Older rows keep an empty description and no lines; nothing is invented or recomputed for them.
> - **Invoice date and number year (D111 Part 6):** both are read in **Europe/Berlin** from **one** server instant (`TimeProvider`, read once after every guard — D66 unchanged), passed to `Invoice.Create` as `issuedAt`, never a request field. The stored value stays the UTC instant; no migration. The zone is resolved at startup and the API refuses to start without time-zone data. **Scope is the Invoice only** — the Angebot number year, overdue "today" and date serialisation stay UTC, recorded in `NEXT_STEPS.md` §8e.
> - **Document:** `InvoiceDocument`, `InvoiceDocumentFactory` (refuses a missing description, missing VAT lines or a missing customer address, naming each), `DocumentFormatting`, and `IPdfGenerator.RenderInvoice`. No production caller yet — that is Slice 3.
> - **Dashboard:** the invoice dialog gains the description and service period; the project's invoice table shows the description.
> - **Tests, executed locally (baselines are the Phase 14 Slice 1 figures):** Domain 396 → **429** (+33), Application 470 → **530** (+60), Infrastructure 412 → **419** (+7, LocalDB), Api 489 → **498** (+9, LocalDB), Website **1,136** and MediaPrep **20** (unchanged) — **3,032 executed, all passing.**
> - **`RenoTrack.Documents.Tests`: 23 tests compile (9 existing + 14 new), and 0 were executed locally.** Windows Application Control blocks `PdfSharp.System.dll` on this machine (D110), so every case fails to load. **CI's Linux job must run them before Slice 2 counts as verified.** Expected CI total: 3,055.
> - **Dashboard:** the 81 existing Dashboard specs pass on this branch, plus 13 new specs, for 94 in total; lint clean; build 391.77 kB.
> - 0 warnings, 0 errors. Migrations: **14**, no pending model changes (the date fix added none).
> - **Adversarial verification:** 10 mutations — the duplicate-rate guard, the Domain description limit, the lines not being stored, the validator's description and period rules, the factory's address check, the `de-DE` formatting, the unique index, the project row's description, and the Dashboard's trim — plus 8 for the date fix (D111 Part 6) — each caught and restored byte-identical.
> - **Browser QA** against a separate, freshly migrated database (never the shared development one), with a 7 % + 19 % Angebot taken through to a Project: the split, the stored lines across a reload and a send, the field errors and both languages were correct. It found three layout defects, all fixed — the invoice number wrapping, the description column crushed into mid-word breaks, and a pre-existing phone-width overflow that pushed every dialog off-screen (D111 Part 5). **Date QA:** the real handler and number sequence against the QA database with a fixed clock — 23:30 UTC on 31 December gave `RE-2027-…` dated 01.01.2027, 22:59 UTC gave `RE-2026-…` dated 31.12.2026 — and the running API with the system clock numbered `RE-2026-00004`. The Dashboard was not re-driven for the date fix, which changed no Dashboard code.
> - **Recorded, not built (`NEXT_STEPS.md` §8):** Admin editing of an Inspector's Angebot (A), revising an Angebot after it is sent (B, SRS OQ-4), correcting a customer's address (2b), and Slice 3. **Their order is not decided.**

> **2026-10-01 — Phase 14 Slice 1 is MERGED to `main` (`c18a541`, PR #30), and so are Phase 13's parking (PR #28) and Slice 7 (PR #29). All CI green.**
>
> **Tests, measured in CI — 2,932 passing, 0 failing:** Domain **396**, Application **470**, Infrastructure **412** (LocalDB), Api **489** (LocalDB), Website **1,136**, MediaPrep **20**, Documents **9** (new). Build 0 warnings, 0 errors. Migrations: 13, none added by this slice.
>
> **`RenoTrack.Documents.Tests` passed in CI's Linux job**, which was the open verification from this slice: it cannot run locally because Windows Application Control blocks `PdfSharp.System.dll` (`0x800711C7`), and that condition blocks a third-party assembly, so the non-deterministic-build workaround does not apply to it.
>
> **Next: Phase 14 Slice 2 — the Invoice document.** The Invoice aggregate cannot produce a §14 UStG compliant document today: it stores no description, no quantity and no VAT rate. The approved resolution is **one description and one VAT rate on the Invoice**, not an `InvoiceLine` collection. It needs Domain fields and guards, a migration, the creation path through to the Dashboard's invoice form, the document model and template, and tests. Legal sign-off on the rendered document remains the company's (SRS §5, Q20).
>
> **Then Slice 3:** archive the PDF at send time rather than regenerating it, the authenticated Dashboard download, the token-based customer download, and the email attachment.
>
> `HANDOFF_PROMPT.md` is current as of this entry and is what a fresh session should be given.

> **2026-10-01 — Phase 14 Slice 1 (PDF foundation and the Angebot document, D110) is implemented on `feature/phase-14-pdf-generation`.** Not committed to `main`.
> - **Library:** MigraDoc/PDFsharp 6.2.4 (**MIT**), composing a document model rather than rendering HTML — `Architecture.md` §4 updated in the same change. The alternatives either ship a browser into the deployment or carry a revenue-triggered licence inherited by every company this product is sold to.
> - **Fonts:** PDFsharp resolves none on its own, on any OS — measured. Liberation Sans (OFL 1.1) is embedded in the Infrastructure assembly with its licence, and `EmbeddedFontResolver` answers every request.
> - **Boundary:** `IPdfGenerator` takes an `AngebotDocument` whose figures are already formatted, and returns bytes. It stores nothing.
> - **Company legal identity:** `CompanyLegalIdentity` configuration — never invented, absent warns, and generation refuses naming every missing key.
> - **Tests:** `RenoTrack.Documents.Tests` (new, 9 cases, PdfPig text extraction) runs in CI's **Linux** job, because the font risk is cross-platform. **It could not be run locally** — Windows Application Control blocks `PdfSharp.System.dll` (`0x800711C7`), the same condition this file already records for other assemblies. **CI is the verification.**
> - **The finding that shapes the rest of the phase:** the Invoice aggregate cannot produce a §14-compliant document today — it stores no description, no quantity and **no VAT rate**. The approved resolution is one description plus one VAT rate on the Invoice, not a line collection. That is the next slice, and legal sign-off remains the company's (SRS §5).

> **2026-10-01 — Phase 13 Slice 7 (anonymous Lead intake hardening, D109) is implemented on `feature/phase-13-slice-7-lead-intake`.** The one slice taken out of the parking, because it is a product boundary rather than website work: it is how a Lead reaches RenoTrack from any website, including one this project did not build.
> - **Its own rate-limit policy:** `RateLimiting:LeadIntake`, 5 submissions per 10 minutes per client, a separate bucket from the token-link surface so neither can throttle the other. `Retry-After` reports the rejected policy's own window.
> - **Field limits are `Lead`'s constants**, read by the validator, the Domain guard and the EF configuration alike. An over-long value is a field-keyed 400 instead of a 500 at the database. No migration.
> - **The anonymous reply is 201 with no body and no `Location`** (Q17 resolved): no sequential id, no status, no assigned inspector. The Admin's manual-entry route is unchanged.
> - **Tests:** Api **489** (+11, measured). Domain gains **7** new cases (389 → **396 expected**) — the local run is refused by the Windows Application Control condition this file already records, so that figure is confirmed by CI, not locally. Application 470, Infrastructure 412, Website 1,136 and MediaPrep 20 are unchanged and were measured. 0 warnings, 0 errors.
> - **Deployment prerequisite, now in the checklist:** `TrustedForwarders` must name the real proxy, or every visitor shares one bucket and five submissions close the contact form for everyone.
> - **Next:** **Phase 14 — PDF generation** for Angebot and Invoice (BR-5 / §14 UStG), which is what makes the product legally sellable.

> **2026-10-01 — Phase 13 (Public Website) is PARKED BY DECISION after Slices 5a, 5v and 5h, all committed on `feature/phase-13-public-website`.** The Product Owner's call: finish RenoTrack itself first, then approach a company about its site. Nothing here is failing, and nothing company-specific was built — what exists is a site template driven by the content pack, so resuming means supplying a pack rather than writing code for a company.
> - **5a (D106):** media foundation — offline preparation tool, byte-level verification at startup, `/medien/` allowlist, split hero and card photos, `og:image`. **Real-media QA (S5-13) and the byte-budget freeze (S5-11) remain open; both need the owner's approvals.**
> - **5v (D107):** the visual system — six surface roles derived from two configured colours and contrast-checked at startup, dark bands framing the page, the layered hero, the fact panel, card treatment, and a band-alternation rule enforced by two independent checks.
> - **5h (D108):** the header composed to an approved reference — accent brand zone bleeding to the viewport edge with an angled notch, uppercase navigation of real pages only, an inverted phone CTA.
> - **Tests:** Website **1,136** (1,110 → 1,135 → 1,136); Domain 389, Application 470, Infrastructure 412, Api 478, MediaPrep 20 — all unchanged by these slices. 0 warnings, 0 errors.
> - **Browser QA** against the published build: 0 findings across three fictional packs × seven widths, plus 200 % text, true 400 % zoom, keyboard focus, reduced motion and print. It found four defects in the slices and four in the QA harness itself before it was trusted (D107 Part 5).
> - **Next, by decision:** **Slice 7** — hardening the anonymous `POST /api/v1/leads` (no rate limit, no maximum lengths, full `LeadDto` to an anonymous caller; `PHASE13_PROGRESS.md` §3.4). It is a product boundary rather than website work: every way a customer company's site can feed RenoTrack depends on it. Then **Phase 14 (PDF)**.

> **2026-09-17 — Phase 13 Slice 5a (media foundation, D106) is implemented on `feature/phase-13-public-website` and pending Tech Lead review. It is not committed and not pushed.** Slice 4 is committed (`91232e0`).
> - **Photos:** `tools/RenoTrack.MediaPrep` prepares owner-approved photos offline. The Website verifies every listed derivative byte by byte at startup (exact size, byte budget, no EXIF/GPS/XMP/IPTC) and serves only listed files at `/medien/`.
> - **Pages:** photos appear in a split hero on the homepage and photographed service pages; card photos are all-or-nothing; `og:image` only for a page's own photo. The text-only layouts are unchanged.
> - **Tests** (Release, one build): Website **1,110** (+153: 957 → 1,110), new MediaPrep **20**, Domain 389, Application 470, Infrastructure 412, Api 478. 0 warnings. 23 mutations, all caught.
> - **Browser QA** on synthetic derivatives found and fixed one defect (card chevron drawn on the photo).
> - **Still open before 5a closes:** the private QA with real owner-approved photos, and freezing the byte budgets from its evidence. Both need the owner's approvals first. Budgets remain provisional. See `PHASE13_PROGRESS.md` §5e.
>
> *Earlier status:* **2026-09-17 — Phase 13 Slice 4 (service pages, D105) is approved and closed (`91232e0`).** Slice 3 is committed (`8734bb9`).
> - **New pages:** `/leistungen` and one page per configured service at `/leistungen/{slug}`, matched exactly (ordinal, case-sensitive, no fallback).
> - **Titles:** every page's `<title>` is company-authored with no fallback (`Site:ServicesPage:MetaTitle`, `Site:Services[]:MetaTitle`). Titles and descriptions must be unique across pages.
> - **Service page content:** optional headline, meta description and descriptive sections, "Leistungsumfang" (at most 12 offerings), breadcrumb, contact section and "Weitere Leistungen".
> - **Site-wide changes:** the homepage cards link to the service pages, the navigation gains "Leistungen", and the footer lists every service.
> - **Shared markup:** partials whose heading levels and ids the page supplies; shared CSS renamed `home-*` → `page-*`.
> - **Unchanged:** no image, no JavaScript, no third-party request. Token pages are unchanged.
>
> **Tests, measured per project in Release on one non-deterministic build** (the known Application Control block refused the first, deterministic build):
> - Website **957** (+157: 800 → 957);
> - Domain 389, Application 470, Infrastructure 412 and Api 478, all unchanged by Slice 4;
> - 0 warnings, 0 errors.
>
> **Verification:** 21 mutations, all caught. Browser QA against the published build found and fixed two overflow defects at 200% text on 375 px (a section heading, and the footer's services column with long names). See `PHASE13_PROGRESS.md` §5d.
>
> *Earlier status:* **2026-09-17 — Phase 13 Slice 3 (homepage, D104) is approved and closed (`8734bb9`).** Slice 2 is committed (`1b6337a`). The homepage at `/` is built from the content pack's new `Site:Home` section:
> - a company-authored `MetaTitle`, required once the site is enabled, with no fallback to the company name;
> - an optional headline and subheadline;
> - optional advantages and process lists;
> - `Inhaber: {OwnerName}`.
>
> Services are listed unlinked, contact is `tel:`/`mailto:` only, and "Startseite" is the first navigation entry. There is no link ahead of its page, no image, no JavaScript and no third-party request. Token pages are unchanged.
>
> **Tests, measured per project:**
> - Website **800** (+79: 721 → 800), passed in Release, after the known Windows Application Control block refused the first builds;
> - Domain 389, Application 470, Infrastructure 412 and Api 478 passed in Release, all unchanged by Slice 3;
> - 0 warnings.
>
> Browser QA against the published build found and fixed two defects: a header squeezed at 200% text, and focus hidden behind the call bar at 400% zoom. The pre-commit review corrected print, so contact actions print as phone and address text. See `PHASE13_PROGRESS.md` §5c.
>
> *Earlier status:* **2026-09-16 — Phase 13 Slice 2 (site shell, D103) is approved and closed on `feature/phase-13-public-website` (not pushed).** Slice 1 is committed (`ff1d6cb`). Marketing pages get a startup-composed shell: metadata applied by a Razor Pages convention only when the site is enabled, every request-time decision read from the endpoint, two startup guards keeping it off token routes, CSP and Permissions-Policy, derived `www` alias and lower-case path redirects, a site 404, validated theme colours, self-hosted Figtree (OFL 1.1). Tests, per project and not as one unified run: **Website 721** (+135: 586 → 721) and Application 470 / Infrastructure 412 / Api 478 passed in Release; Domain 389 passed in Debug, with Release refused by the known Windows Application Control block. Those four projects are unchanged by Slice 2. 0 warnings. Accessibility QA (print, reduced motion, 200% text, true 400% zoom) found and fixed a print defect. See `PHASE13_PROGRESS.md` §5b.
>
> *Earlier status:* **2026-09-16 — Phase 13 Slice 1 (content model, D102) is approved and closed on `feature/phase-13-public-website` (not pushed).** Slice 0 is closed (`0d2f22a`). The Website now loads an isolated company content pack from outside the repository: pack files can contribute only `CompanyIdentity`/`Site`/`Legal`, never product configuration. Tests **2,335/2,335** (+210, all in Website: 376 → 586), 0 warnings. No migration, no package, no layer outside the Website. See `PHASE13_PROGRESS.md` §5a.
>
> *Earlier status:* **2026-09-16 — Phase 13 (Public Website) has started on `feature/phase-13-public-website`, off `main` at `2c39aee` (PR #27, the Checkpoint 4 merge).** The design review gate is approved and frozen, including the Search & AI Discoverability addendum. **Slice 0 (housekeeping) is done and pending Tech Lead review.** No code has changed. **Phase 11 Slice 8 is closed/parked by Tech Lead decision**, and `main` remains canonical. The company content pack will live in a separate private repository, with D100 unchanged. The next step is review of Slice 0. Slice 1 does not start without explicit approval. See `PHASE13_PROGRESS.md`.
>
> *Earlier status, kept for history:* **2026-09-14 — Phase 11 (Customer-Facing Workflow): Slices 1–7 are merged to `main` (PRs #18–#25), and Slice 8, the completion gate, is in progress.** The automated customer-workflow E2E is merged (PR #26, `main` at `d6cc324`). Manual Checkpoint 3 was run against it. Checkpoint 4's work is on `claude/phase-11-checkpoint-4-review-cc99b9`, **uncommitted and pending review**. It classified Checkpoint 3's findings: **A21 (logo) is configuration only; A22 (display names) is a deployment responsibility; the 3 Website test failures came from ignored leftover files in one checkout** (baseline 331/331 once removed). It also found and fixed **a real token disclosure in both applications** (**D101**): ASP.NET's per-request `RequestPath` logging scope wrote customer tokens into the Windows Application event log. Tracing was restored with an `ActivityListener`; `RequestId` is intentionally no longer logged. **FR-1.4 and company identity remain open, company- and deployment-owned.** See `PHASE11_PROGRESS.md` §11. **§3 now carries figures re-verified in Checkpoint 4**; other sections of this file still describe Phase 10 and earlier unless noted.
>
> *Earlier status, kept for history:* **2026-09-04 — Phase 11 in progress on `claude/customer-workflow-phase-rvh4rj`, off `main` at `a5124ca` (the Phase 10 merge, PR #17).** `PHASE11_PROGRESS.md` is the per-slice record and carries the eight design decisions (Q1–Q8) approved before any code was written. **Slices 1 and 2 of eight are implemented.** Slice 1 closes a real correctness defect (**D96**: two simultaneous customer decisions on the same token link both committed); Slice 2 builds the customer-facing Website skeleton, server-rendered, and gives the public rate limiter the trust boundary D65 declined to invent (**D97**). **The figures in §3 below are Phase 10's and are now stale**: one more migration (ten → eleven), ten backend tests from Slice 1, and a fifth test project — `RenoTrack.Website.Tests`, eighty test cases, running in CI's **Linux** job because it needs no database. They will be re-verified at the completion gate. Everything else in this file remains accurate.

**Last updated:** 2026-09-04, reconciling the documentation with the finished Phase 10 Dashboard — **Phases 0–9 are complete and merged to `main`; Phase 10 is complete on its branch and being published now.** `origin/main` is at `6cd8856` (PR #16, the Phase 9 merge). Earlier merges: Phase 8 as PR #14 (`0c12948`), Phase 7 as PR #13 (`697292b`), Phase 6 as PR #12 (`5a26c42`), Phase 5 as PR #11 (`18243ec`), Phase 4 as PR #8 (`e1a4d9e`), Phase 3 as PR #6 (`85df430`, handoff docs in PR #7 `babfff9`), Phase 2 as PR #5 (`dc85de1`), and the Development bootstrap as PR #10 (`7ce9774`).
**Purpose:** A precise, current snapshot — not a summary of history (see `PHASE2_PROGRESS.md` and `ARCHITECTURE_DECISIONS.md` for that). If a fact here conflicts with something you infer from reading old chat history, **this file and the actual code are authoritative.**

---

## 1. Current Phase

*Historical — this section describes the state at Phase 10 and is no longer current. The newest dated entry at the top of this file is the current state.*

**Phase 10 — Dashboard (Angular) — ✅ complete on `feature/phase-10-dashboard` (four commits, off `main` at `6cd8856`), accepted by the Product Owner after a manual end-to-end pass, and being published now.** See `PHASE10_PROGRESS.md`. It delivers the roadmap's Phase 10 **and** Phases 11–12 (Angebot builder, Catalog picker, Angebot review) **and** the Project/Invoice screens, because a Dashboard that stopped at the Lead pipeline could not reach the commercial workflow the system exists for. Every commercial workflow is real and integrated: Lead → Inspection → Angebot (build, submit, review, approve, send) → customer decision → Project → Invoice (create, send, mark paid, void) → Project completion with FR-8.6's override.

**The operational-completion session closed the last gaps between the documented permissions and the running product.** Every endpoint a Dashboard role is permitted to call now has a real workflow behind it — there are no API-client methods without callers. Two workspaces were added (**Katalog**, Wireframe F1; **Benachrichtigungen**, the §9 operational view), and Lead creation, Lead contact correction, Lead and Inspection reassignment, Project hold/resume and Angebot duplication all became usable.

**Phase 10 invented no business behaviour, but it did add five backend enablers** — each one a documented `PermissionMatrix.md` permission that had no route. Every one is a full vertical slice with tests and authorization: manual Lead creation (**D86**), Lead contact correction (**D87**/**D88**), Lead inspector assignment, Inspection reassignment (**D89**), and Project hold/resume (**D90**). **Three of the five needed no new Domain code at all** — `Lead.AssignInspector`, `Project.PutOnHold()` and `Project.Resume()` already existed with correct guards and were simply unreachable. **No new column and no migration — the count stays at nine.** Authorization remains enforced by the API; the Dashboard's guards and capability modules are presentation (**CLAUDE.md §23**) and were verified against real 403s in both role directions.

**One document conflict was resolved rather than absorbed:** `Sequence Diagram.md` §2 depicted manual Lead entry on the anonymous contact form's own route. It could not be implemented as drawn, and the diagram plus `Architecture.md` §5.2 were corrected in the same change (**D86**).

**Three QA rounds followed, and every defect they found was found by operating the product rather than by a test.** Round 1 (`ce91314`) corrected the Quote state machine and the Catalog relationship; round 2 (`5dea592`) added multi-photo upload and camera capture, reusable contact actions, the Leads appointment column and the reopen workflow; round 3 (`090aef0`) was a full browser pass that found two further defects. `PHASE10_PROGRESS.md` §1.4 is the itemised record. **Phase 10 therefore carries one schema change after all** — migration #10 `RelaxCatalogItemOriginFkToSetNull` (**D95**), which is why the count below is ten rather than nine.

**Documentation reconciliation performed in this phase:** `ARCHITECTURE_DECISIONS.md` gained **D72–D95** (D72–D79 were made in the first Phase 10 session and referenced by code but never written down; D92–D95 record the QA rounds' decisions), `CLAUDE.md` §2 and §23 were corrected and extended, `BusinessRules.md` BR-10 now records that the reopen action it anticipated exists, `StateMachine.md` §2.3 gained the `ChangesRequested → InReview` row, `PermissionMatrix.md` gained rows for reopening a visit and editing a line, and `Architecture.md` §5.2 gained rows for both new endpoints. **Verified on 2026-09-04 at `090aef0`:** backend **1,645 tests** (372 Domain + 441 Application + 390 Infrastructure + 442 Api), frontend **74 tests**, frontend build **389.68 kB**, 0 warnings, migrations **ten**.

**What Phase 10 does *not* deliver, and is the next phase's work:** the customer-facing half of the quote workflow — email delivery, the magic-token quote page, Accept/Decline and status propagation. The API behind it exists and is tested (`GET`/`POST /api/v1/public/angebote/{token}`, verified working in QA); what is missing is the customer-facing page and a configured mailbox (SRS **OQ-3b**, deployment configuration — `Email:Enabled` is `false` in development, so `LoggingNoOpEmailSender` is used and nothing is actually delivered).


**Phase 8 — API: Invoices, Splitting, Payment Tracking, Project Completion — ✅ complete and merged** (PR #14, merge commit `0c12948`, branch `feature/phase-8-invoices-payments-project-completion`, off `main` at `697292b`, tip `4218fcc`), per `PROJECT_ROADMAP.md`. **All seven slices are done, the completion gate is closed, and publication is done** — the `Invoice` aggregate and its `Payment` child, migration #8 `AddInvoicesAndPayments`, invoice creation with the per-rate VAT allocation and BR-3's remaining-balance read, sending an Invoice as a token link with its anonymous read-only view, the mark-paid and void transitions, and Project completion with its invoice guard plus FR-7.4's invoice information on the Project detail read. See `PHASE8_PROGRESS.md`, which records the thirteen design decisions approved before any code was written, including the approved VAT-allocation strategy, the `InvoiceLine` deferral, the full-payment-only semantics, and the deliberate absence of any overdue scheduler. **Slice 6 additionally settled a three-way contradiction over the completion guard and added two rules the documents never stated — `ARCHITECTURE_DECISIONS.md` D67 and `StateMachine.md` §4.4 are the record. Slice 7 confirmed the overdue capability needed nothing further (adding no production code) and ran the completion gate as a full cross-document audit; its findings and checklist are in `PHASE8_PROGRESS.md`.** The branch was publishable-complete and **has now been published and merged** — the merge commit added no content (`git diff 4218fcc..0c12948` is empty).

**Phase 9 — Email Service Integration — ✅ complete and merged** (PR #16, merge commit `6cd8856`). All six slices are done and the completion gate is closed: MailKit SMTP transport with the six frozen German templates and refuse-by-default production behaviour (Slice 1); the single delivery-failure boundary (Slice 2); the Infrastructure-owned `NotificationDeliveries` table and **migration #9** (Slice 3); `GET /api/v1/notification-deliveries` (Slice 4); and manual Admin retry via `POST /api/v1/notification-deliveries/{id}/retry` (Slice 5). **`PHASE9_PROGRESS.md` records the eight approved decisions (F1–F8), the per-slice decisions S1-* through S5-10, and the frozen email copy** — all written before the code they govern, in the same discipline as Phase 8's thirteen. Published and merged with explicit permission, per `CLAUDE.md` §19.

**SRS OQ-3 no longer blocks Phase 9.** It was split on 2026-08-09: **OQ-3a (transport) is resolved — SMTP via MailKit** behind the unchanged `IEmailSender` (`ARCHITECTURE_DECISIONS.md` **D68**); **OQ-3b (the real mailbox, sender identity and recipients) is deferred to deployment by decision**, since no company mailbox exists yet and no company-specific value is compiled in or defaulted. The other Phase 9 decisions are **D69** (notification persistence, Infrastructure-owned, written after the business commit, with an accepted crash window — no Outbox, no queue, no hosted service), **D70** (manual synchronous retry that re-sends only the notification), and **D71** (Admin recipients are a configured list, independent of the Identity Admin role). `PermissionMatrix.md` §9 adds the two new Admin-only operations.

- **Phase 7 (convert Angebot → Project) — ✅ complete and merged** (PR #13, merge commit `697292b`, branch `feature/phase-7-angebot-to-project`). Four slices: the `Customer` and `Project` Domain aggregates, their schema via migration #7 `AddCustomersAndProjects`, `ConvertAngebotToProjectCommand` with the explicit transaction boundary D48's amendment introduced, and the `ProjectsController` conversion + detail-read endpoints. `PHASE7_PROGRESS.md` is the per-slice record and carries the eight design decisions approved before any code was written — including the two that must not be silently reopened: **BR-2's guard belongs to `ConvertAngebotToProjectCommand`, not `Project.Create`**, and **Customer resolution is find-by-`LeadId`-then-create**.

- **Phase 6 (token links + public Angebot decision) — ✅ complete and merged** (PR #12, merge commit `5a26c42`, branch `feature/phase-6-token-links-public-angebot`). Four slices: the `TokenLink` aggregate and its schema (migration #6 `AddTokenLinks`), `POST /angebote/{id}/send`, the anonymous `GET /public/angebote/{token}`, and `POST /public/angebote/{token}/decision` with public-route rate limiting (D65). It also added a fourth Application exception type, `GoneException` → 410 — which shipped undocumented and was recorded in `CLAUDE.md` §17/§22 during Phase 7 Slice 1.

- **Phase 5 (Angebot builder + internal review) — ✅ complete and merged** (PR #11, merge commit `18243ec`, branch `feature/phase-5-angebot-builder-review`). Four slices: builder core endpoints and reads, the internal review loop plus comment history, the Catalog surface plus FR-4.10 save-as, and FR-4.11 duplication. See `PHASE5_PROGRESS.md` — written during Phase 6 to close a gap Phase 5 left, and labelled as such.
- Phase 0 (Solution bootstrap) — ✅ merged to `main`.
- Phase 1 (Domain core: Lead, Inspection, Angebot) — ✅ merged to `main`.
- Phase 1b (Domain: CatalogItem) — ✅ merged to `main`.
- **Phase 2 (Application layer) — ✅ merged to `main`** (PR #5, merge commit `dc85de1`; 15 vertical slices + documentation commits, branch `feature/phase-2-application-layer`). `CatalogItem`'s Application layer (Slices 11–14) was a justified in-scope insertion, needed by `AddAngebotItemCommand`. `SaveAngebotItemAsCatalogItemCommand` reviewed and confirmed out of scope (`ARCHITECTURE_DECISIONS.md` D39) — not a gap, a deliberate exclusion, to be revisited in Phase 3+.
- **Phase 3 (Infrastructure) — ✅ complete and merged to `main`** (PR #6, merge commit `85df430`, branch `feature/phase-3-infrastructure-efcore`). All 15 slices done (`RenoTrackDbContext` + entity configurations + `RenoTrack.Infrastructure.Tests`; `InitialCreate`/`AddAuditLog`/`AddNumberSequence`/`AddIdentity` migrations; `UnitOfWork`; `ILeadRepository`; `IInspectionRepository`; `IAngebotRepository`; `IAngebotReviewCommentRepository`; `ICatalogItemRepository`; `ICatalogItemQueries`; `IAuditService`; `INumberGeneratorService`; `IFileStorage` placeholder; `IEmailSender` placeholder; `AddInfrastructure()` + `Program.cs` wiring; Identity storage + role seeding). A pre-merge code review found three Should-Fix issues, all fixed (`c085058`). A real concurrency bug in `IdentityRoleSeeder`, found during final CI verification (not by the original review), was root-caused and fixed with a genuine design change — `IdentityRoleSeeder` became a dedicated DI service (D55) — rather than patched around. CI was split into a Linux job (build + non-Infrastructure tests) and a Windows job (Infrastructure tests against real LocalDB) to fix an environmental CI failure without weakening D40 (D56). See `PHASE3_PROGRESS.md` and §11 below for the full closeout record.

- **Phase 4 (API layer) — ✅ complete and merged to `main`** (PR #8, merge commit `e1a4d9e`, branch `feature/phase-4-api-auth-leads-inspections`, off `babfff9`). Scope confirmed against `PROJECT_ROADMAP.md`'s own Phase 4 entry (narrower than "the whole API layer"): API foundation, JWT authentication, Lead endpoints, Inspection endpoints, global exception handling, `LocalDiskFileStorage`, `AddApplication()` DI. Angebot/Catalog (Phase 5), token links (Phase 6), Projects (Phase 7), Invoices (Phase 8) are explicitly out of scope. **all 11 slices complete** (API foundation/conventions/docs — D57, D58; global exception-handling middleware — D59; `AddApplication()` DI extension; JWT authentication with persisted rotating refresh tokens — D60, plus a fifth migration `AddRefreshTokens`; public Lead creation — D61; Lead read endpoints with fail-secure role scoping and pagination; Inspection scheduling with assignee-eligibility enforcement — D62; Inspection photo upload with the real `LocalDiskFileStorage`, extension validation, and best-effort compensation after a failed commit; Inspection completion, the first endpoint needing no request record and no Application-layer change at all; Inspection notes via `PATCH`, a slice redefined during design review, which also reassigned Lead Won/Lost to Phase 6 and reconciled a real `Architecture.md`/`PermissionMatrix.md` contradiction; and the database bootstrap policy — D63 — closing the standing gap that **nothing had ever applied a migration in production**). Full slice list and log in `PHASE4_PROGRESS.md`.

**Phase 4's eleven agreed slices are all complete, reviewed, and merged.** See §9 and §12.

## 2. Current Branch State

*Historical — this section describes branches up to Phase 13 Slice 0 and is no longer current. The newest dated entry at the top of this file is the current state.*

- **2026-09-16 — `feature/phase-13-public-website` is the current branch.** It is off `main` at `2c39aee`, has no upstream set and has not been pushed. It carries Slice 0's documentation only, pending Tech Lead review. `claude/phase-11-checkpoint-4-review-cc99b9` is merged (PR #27), and Phase 11 Slice 8 is parked. The entries below are kept for history.
- **`feature/phase-10-dashboard` is the current branch** (Phase 10, above), off `main` at `6cd8856`, carrying **four commits** (`1eed2e2` the Dashboard, then `ce91314`/`5dea592`/`090aef0`, the three QA rounds) plus this documentation reconciliation. Working tree clean; **being pushed and opened as a PR now, with the Product Owner's explicit permission.**
- **`feature/phase-9-email-integration` — merged** via **PR #16** (`6cd8856`). The branch has deliberately not been deleted.
- `feature/phase-8-invoices-payments-project-completion` (off `origin/main` at `697292b`, tip `4218fcc`) **was pushed and merged via PR #14**; `origin/main` is at `0c12948`. Local `main` has been fast-forwarded to `0c12948`. The branch has deliberately **not** been deleted.
- Every earlier feature branch is merged and no longer active: Phase 7 (`feature/phase-7-angebot-to-project`), Phase 6 (`feature/phase-6-token-links-public-angebot`), Phase 5 (`feature/phase-5-angebot-builder-review`), the Development bootstrap (`feature/phase-5-development-bootstrap`), Phase 4 (`feature/phase-4-api-auth-leads-inspections`), Phase 3 (`feature/phase-3-infrastructure-efcore`, final commit `f5d3108`) and Phase 2 (`feature/phase-2-application-layer`).
- **`feature/phase-10-dashboard` — merged** via **PR #17** (`a5124ca`).
- **`claude/customer-workflow-phase-rvh4rj` — Slices 1–7 and the automated E2E merged** via PRs #18–#26; `main` is at `d6cc324`.
- **`claude/phase-11-checkpoint-4-review-cc99b9` is the current working branch**, off `main` at `d6cc324`. It carries Checkpoint 4's changes **uncommitted, pending Product Owner review**:
  - D101's two classes in both applications;
  - the corrected logo warning;
  - the token-logging and scope test suites;
  - the re-issue HTTP tests;
  - this documentation reconciliation.
- **Next step:** review, then commit and publish only with explicit permission. Then close Slice 8, with FR-1.4 recorded as open. **No slice starts before the previous one is reviewed.**
- **Standing environment caveat:** Slice 1's local `dotnet test` and `dotnet ef` runs were blocked by Windows Code Integrity refusing to load `RenoTrack.Application.dll` (`0x800711C7`), accepted by explicit decision. The `has-pending-model-changes` check on migration #11 is therefore still outstanding. Per `CLAUDE.md` §19, no direct commits to `main`, no force-push ever, and no push or PR without explicit permission.

## 3. Build & Test Status (verify this yourself before trusting it — it may be stale)

*Historical — the figures below are from Phase 10 and Phase 11 Checkpoint 4. The current figures are in the newest dated entry at the top of this file.*

**Re-verified on 2026-09-14 in Phase 11 Checkpoint 4**, on `claude/phase-11-checkpoint-4-review-cc99b9`: `main` at `d6cc324` plus the uncommitted Checkpoint 4 changes, from a clean `--no-incremental` Release rebuild.
- `dotnet build RenoTrack.slnx -c Release` → **0 Warnings, 0 Errors.**
- `dotnet test RenoTrack.slnx -c Release` → **2,125 passing, 0 failing, 0 skipped.** Of these, Checkpoint 4 added **45** Website test cases (the Website suite measured **331** on `d6cc324` before any change) and **10** API test cases. The API's own pre-Checkpoint-4 total was not separately measured.

| Project | Tests |
|---|---|
| `RenoTrack.Domain.Tests` | **389** |
| `RenoTrack.Application.Tests` | **470** |
| `RenoTrack.Infrastructure.Tests` (LocalDB) | **412** |
| `RenoTrack.Api.Tests` (LocalDB) | **478** |
| `RenoTrack.Website.Tests` (no database; CI Linux job) | **376** |

- **Migrations: 13**, counted from `src/RenoTrack.Infrastructure/Persistence/Migrations`. Phase 11 added `AddTokenLinkConcurrencyToken`, `AddAngebotDecisionReason` and `AddTokenLinkExpiresAtConcurrencyToken`.
- **Not re-verified in this checkpoint:** the Dashboard (`ng test`/`ng lint`/`ng build`), which Checkpoint 4 did not touch, and `dotnet ef migrations has-pending-model-changes`. Their last verified figures are the Phase 10 ones below.

**Historical — re-verified on 2026-09-04 at `090aef0`, on `feature/phase-10-dashboard`:**
- `dotnet build RenoTrack.slnx` → **0 Warnings, 0 Errors.**
- `dotnet test RenoTrack.slnx` → **1,645 tests passing, 0 failing, 0 skipped.** (Phase 9 merge baseline **1,534**; the Dashboard and its five enablers +68, QA round 1 +36, round 2 +4, round 3 +3.)
- **Frontend** (`src/RenoTrack.Dashboard`): `ng test` → **74 passing**; `ng lint` → clean at `--max-warnings=0`; `ng build` → **389.68 kB** initial, 0 warnings, no budget change.
- **Environment caveat, verified on 2026-08-09:** Smart App Control on this machine intermittently blocks freshly-built unsigned assemblies with `FileLoadException 0x800711C7`, which xUnit reports as a catastrophic failure and **zero tests** — not a test failure. During Slice 6 it hit `RenoTrack.Application.dll` in Debug and `RenoTrack.Infrastructure.Tests.dll` / `RenoTrack.Api.dll` in Release, and cleared on retry. **The figures above come from a genuine full Release run with all four projects executing.** If a run reports zero tests for a project, retry before believing anything; never weaken Smart App Control.
- `dotnet ef migrations has-pending-model-changes` → no pending changes (**ten** migrations: `InitialCreate`, `AddAuditLog`, `AddNumberSequence`, `AddIdentity`, `AddRefreshTokens`, `AddTokenLinks`, `AddCustomersAndProjects`, `AddInvoicesAndPayments`, `AddNotificationDeliveries`, `RelaxCatalogItemOriginFkToSetNull`). **Phase 9 Slice 5 added the `Sending` status with no migration** — `NotificationDeliveries.Status` is string-converted, so a new enum member costs nothing. **Phase 10's tenth migration is a referential-action change only** (`Restrict` → `SetNull` on `CatalogItems.CreatedFromAngebotItemId`, **D95**); no table, column or data changed.
  - `RenoTrack.Domain.Tests`: **372 tests.**
  - `RenoTrack.Application.Tests`: **441 tests.**
  - `RenoTrack.Infrastructure.Tests`: **390 tests** (real SQL Server LocalDB integration tests; `LoggingNoOpEmailSenderTests`/`DependencyInjectionTests`/`LocalDiskFileStorageTests`/`TokenLinkServiceTests` open no database connection — `LocalDiskFileStorageTests` uses real disk I/O in a temporary root).
  - `RenoTrack.Api.Tests`: **442 tests** (real `WebApplicationFactory<Program>` against real LocalDB, schema via `MigrateAsync`, D58 — including Phase 6's public token-link surface and rate-limiting coverage; `PublicRateLimitPartitionTests` is the one class here that runs against plain `HttpContext` objects rather than the host, deliberately, because `TestServer` supplies no `RemoteIpAddress`).
- **Run both commands again yourself at the start of any new session before writing code.** Do not trust this count without re-verifying; it reflects only what existed when this file was written.

## 4. Domain Layer — Complete Inventory

### 4.1 Aggregate Roots

| Aggregate | File | Children | Key methods |
|---|---|---|---|
| `Lead` | `src/RenoTrack.Domain/Entities/Lead.cs` | none (owns nothing; references by id) | `Create`, `MarkInspectionScheduled`, `MarkInspectionDone`, `MarkAngebotInProgress`, `MarkAngebotSent`, `MarkWon`, `MarkLost`, `AssignInspector` (no status guard — see `CLAUDE.md` §2 and `ARCHITECTURE_DECISIONS.md`) |
| `Inspection` | `src/RenoTrack.Domain/Entities/Inspection.cs` | `InspectionPhoto` | `Schedule`, `AddPhoto` (returns the created `InspectionPhoto`), `UpdateNotes`, `Complete` — all except `Schedule` guarded by BR-10 (immutable once `CompletedAt` is set) |
| `Angebot` | `src/RenoTrack.Domain/Entities/Angebot.cs` | `AngebotSection` → `AngebotItem` | `Create`, `AddSection`, `AddItemToSection(AngebotSection section, ...)` (takes the section object, not an id — see `CLAUDE.md` §2), `SubmitForReview`, `Approve`, `RequestChanges`, `Send`, `RecordCustomerApproval`, `RecordCustomerRejection` |
| `CatalogItem` | `src/RenoTrack.Domain/Entities/CatalogItem.cs` | none (independent) | `Create`, `Update`, `Retire` (BR-12 — sets `IsRetired`, no delete method exists) |
| `AngebotReviewComment` | `src/RenoTrack.Domain/Entities/AngebotReviewComment.cs` | none (independent) | `Create` only — append-only, no update/delete (ERD.md: "append-only log") |
| `TokenLink` | `src/RenoTrack.Domain/Entities/TokenLink.cs` | none (independent) | `Create`, `IsExpired(asOf)`, `MarkUsed` (BR-4). Polymorphic `EntityType`/`EntityId`, no DB-level FK. Guards live in `Create`, never the constructor — see `CLAUDE.md` §2 (Phase 6) |
| `Customer` | `src/RenoTrack.Domain/Entities/Customer.cs` | none (independent) | `Create` only — no mutator at all. `Address` is nullable, because `Lead.Address` is (Phase 7 Slice 1) |
| `Project` | `src/RenoTrack.Domain/Entities/Project.cs` | none (references Customer/Angebot by id) | `Create`, `PutOnHold`, `Resume`, `Complete` (StateMachine §4.3). `Complete` only from `Active`; its invoice precondition lives in `CompleteProjectCommandHandler` (Phase 8 Slice 6), not this aggregate, and **no override reaches the `Active` guard**. `AgreedTotal` has no mutator — the ERD snapshot guarantee is structural |
| `Invoice` | `src/RenoTrack.Domain/Entities/Invoice.cs` | `Payment`, `InvoiceVatLine` | `Create`, `Send`, `MarkOverdue(asOf)`, `MarkPaid`, `Void(reason)` (StateMachine §3.3). **Since Phase 14 Slice 2 (D111) `Create` takes the Admin's gross and the Angebot's rate mix and calculates the per-rate `VatLines` itself**, with a required `Description` (`MaxDescriptionLength` 500) and an optional service period; `Net + VAT == Gross` holds by construction; **no `SentAt`** (ERD defines no column); a void reason is required from every source state; `MarkPaid` takes no amount — Phase 8 is full-payment-only (Phase 8 Slice 1) |

### 4.2 Child Entities

| Entity | Parent | Notes |
|---|---|---|
| `InspectionPhoto` | `Inspection` | `internal` constructor; `Id, FileUrl, Caption, UploadedAt` |
| `AngebotSection` | `Angebot` | `internal` constructor + `internal AddItem`; `Subtotal` is a computed property (never stored) |
| `InvoiceVatLine` | `Invoice` | Phase 14 Slice 2 (D111). `internal` constructor; `Rate, NetAmount, VatAmount` — the per-rate split `Invoice.Create` calculates. A result, not an invoice line (no description, quantity or price). EF Core owned collection, unique `(InvoiceId, Rate)` |
| `Payment` | `Invoice` | `internal` constructor; `Amount, Method, PaidAt, RecordedByAdminId`. Reachable only via `Invoice.MarkPaid`, which always passes the Invoice's own `GrossAmount` — the one-to-many ERD shape is forward-compatibility, **not** partial-payment support (Phase 8 Slice 1) |
| `AngebotItem` | `AngebotSection` | `internal` constructor; **no update/remove method** (deliberately left open, not a documented rule — see `CLAUDE.md` §2); `LineTotal` is a computed property; `CatalogItemId` is nullable, passive traceability data only (BR-8) |

### 4.3 Value Objects

| Type | File | Purpose |
|---|---|---|
| `Money` | `src/RenoTrack.Domain/ValueObjects/Money.cs` | Always exact to 2 decimal places (intrinsic invariant). `FromExact(decimal)` wraps an already-exact value; `RoundedPerBR11(decimal)` applies BR-11's rounding policy to a raw calculation result — the only two ways to construct one. `+`, `-` and `Sum(...)` never re-round (adding or subtracting already-rounded values can't create new precision). `-` was added in Phase 8 Slice 1 for BR-3's remaining balance and **may produce a negative** — an over-invoiced Project's negative balance *is* BR-3's warning, so clamping it would hide the mistake BR-3 exists to catch. No `*` operator (deliberately removed — see `ARCHITECTURE_DECISIONS.md`). |
| `ItemUnit` | `src/RenoTrack.Domain/ValueObjects/ItemUnit.cs` | Five standard units (`SquareMeter, Piece, LinearMeter, LumpSum, Meter`) matching SRS FR-4.3's literal codes (`m2, Stk, lfm, pauschal, m`), plus an open `Custom(label)` escape hatch. `Custom` rejects (case-insensitively) any label colliding with a reserved standard code, making stored ambiguity structurally impossible. `Code`/`FromCode` are the single round-trip surface Infrastructure will use in Phase 3 — Domain has zero EF Core awareness. |
| `UnitKind` | `src/RenoTrack.Domain/ValueObjects/UnitKind.cs` | The enum backing `ItemUnit`; not used directly outside it. |
| `VatBreakdownLine` | `src/RenoTrack.Domain/ValueObjects/VatBreakdownLine.cs` | `record(VatRate Rate, Money NetAmount, Money VatAmount)` — one row of `Angebot.VatBreakdown`, always computed, never stored (no ERD column exists for it). |

### 4.4 Enums

| Enum | File | Values |
|---|---|---|
| `LeadStatus` | `Enums/LeadStatus.cs` | `New, InspectionScheduled, InspectionDone, AngebotInProgress, AngebotSent, Won, Lost` |
| `AngebotStatus` | `Enums/AngebotStatus.cs` | `Draft, InReview, ChangesRequested, ApprovedInternally, Sent, CustomerApproved, CustomerRejected` |
| `LeadSource` | `Enums/LeadSource.cs` | `Website, Phone, Email` |
| `VatRate` | `Enums/VatRate.cs` | `Zero=0, Reduced=7, Sixteen=16, Standard=19` (+ `VatRateExtensions.ToPercentage()`) |
| `ProjectStatus` | `Enums/ProjectStatus.cs` | `Active, OnHold, Completed` — exactly StateMachine §4.1's three states (Phase 7 Slice 1) |
| `InvoiceStatus` | `Enums/InvoiceStatus.cs` | `Draft, Sent, Paid, Overdue, Void` — exactly StateMachine §3.1's five states (Phase 8 Slice 1) |
| `PaymentMethod` | `Enums/PaymentMethod.cs` | `BankTransfer, Cash, Other` — exactly SRS FR-8.4's three. **No gateway value**, deliberately (Phase 8 Slice 1) |

### 4.5 Domain Test Coverage (`RenoTrack.Domain.Tests` — see §3 for the current count)

One test class per entity/value-object, in `tests/RenoTrack.Domain.Tests/{Entities,ValueObjects}/`: `ItemUnitTests`, `MoneyTests`, `LeadTests`, `InspectionTests`, `InspectionPhotoTests`, `AngebotItemTests`, `AngebotSectionTests`, `AngebotTests`, `CatalogItemTests`, `AngebotReviewCommentTests`, `TokenLinkTests`, `CustomerTests`, `ProjectTests`, `InvoiceTests`, `PaymentTests`. `RenoTrack.Domain.csproj` has `<InternalsVisibleTo Include="RenoTrack.Domain.Tests" />` so tests can exercise `internal` constructors directly.

---

## 5. Application Layer — Complete Inventory

### 5.1 Common Infrastructure (`RenoTrack.Application.Common`)

| Item | Location | Notes |
|---|---|---|
| `ICommandHandler<TCommand, TResult>` | `Common/ICommandHandler.cs` | The write-side dispatch abstraction — no MediatR |
| `IQueryHandler<TQuery, TResult>` | `Common/IQueryHandler.cs` | The read-side counterpart — a deliberate second abstraction, not a reuse of `ICommandHandler` (`ARCHITECTURE_DECISIONS.md` D36). First (and so far only) consumer: `SearchCatalogItemsQuery`. |
| `AuditAction` (enum) | `Common/AuditAction.cs` | Current values: `LeadCreated, InspectionScheduled, InspectionDone, AngebotCreated, AngebotSubmittedForReview, AngebotApproved, AngebotChangesRequested, CatalogItemCreated, CatalogItemUpdated, CatalogItemRetired` |
| `OwnershipValidator` : `IOwnershipValidator` | `Common/OwnershipValidator.cs` | Implemented directly in Application (no external dependency); methods: `EnsureInspectionOwnership`, `EnsureLeadOwnership`, `EnsureAngebotOwnership` |
| `NotFoundException` | `Common/Exceptions/NotFoundException.cs` | → 404 (Phase 4) |
| `ForbiddenException` | `Common/Exceptions/ForbiddenException.cs` | → 403 (Phase 4) |
| `ConflictException` | `Common/Exceptions/ConflictException.cs` | → 409 (Phase 4) |

### 5.2 Repository & Service Interfaces (`Common/Interfaces/`)

| Interface | Methods (all as of this writing) |
|---|---|
| `ILeadRepository` | `AddAsync`, `GetByIdAsync` |
| `IInspectionRepository` | `AddAsync`, `GetByIdAsync` |
| `IAngebotRepository` | `AddAsync`, `GetByIdAsync`, `HasActiveAngebotForLeadAsync` |
| `IAngebotReviewCommentRepository` | `AddAsync` only |
| `IUnitOfWork` | `SaveChangesAsync`, `BeginTransactionAsync` (Phase 7 Slice 3 — D48 amendment) |
| `IUnitOfWorkTransaction` | `CommitAsync` + `IAsyncDisposable`; no `RollbackAsync` — disposal rolls back |
| `ICustomerRepository` | `AddAsync`, `FindByLeadIdAsync` (both Phase 7 Slice 3), `GetByIdAsync` (Phase 8 Slice 4 — `SendInvoiceCommand` needs the customer's email) |
| `IProjectRepository` | `AddAsync`, `ExistsForAngebotAsync` (Phase 7 Slice 3), `GetByIdAsync` (Phase 8 Slice 3) |
| `IInvoiceRepository` | `AddAsync` (Slice 3), `GetByIdAsync` (Slice 4 — eagerly loads `Payments`), `HasCompletionBlockingInvoicesForProjectAsync` (Slice 6 — the two-clause completion predicate, D67) |
| `ITokenLinkRepository` | `AddAsync`, `FindByTokenAsync` (Phase 6 Slice 1) |
| `ITokenLinkService` | `GenerateAsync` (Phase 6 Slice 1 — cryptographic token + expiry, Infrastructure-side) |
| `IAuditService` | `LogAsync` |
| `IEmailSender` | `SendNewWebsiteLeadNotificationAsync`, `SendAngebotSubmittedForReviewNotificationAsync`, `SendAngebotChangesRequestedNotificationAsync`, `SendAngebotReadyNotificationAsync` (Phase 6), `SendAngebotDecisionNotificationAsync` (Phase 6), `SendInvoiceReadyNotificationAsync` (Phase 8 Slice 4) — **six**, one per documented notification (FR-9.1/FR-9.2) |
| `IFileStorage` | `SaveAsync`, `DeleteAsync` (**`GetAsync` still not built** — nothing reads a stored file back; see §8) |
| `INumberGeneratorService` | `NextAngebotNumberAsync`, `NextInvoiceNumberAsync` (Phase 8 Slice 3 — same mechanism, own sequence row; unique and never reused, **not gapless**, D66) |
| `IOwnershipValidator` | `EnsureInspectionOwnership`, `EnsureLeadOwnership`, `EnsureAngebotOwnership` |
| `ICatalogItemRepository` | `AddAsync`, `GetByIdAsync` |
| `IUserQueries` | `IsActiveInspectorAsync` (Phase 4 Slice 7, D62 — one combined question, deliberately not splittable) |

**Query interfaces live in their feature folder, not `Common/Interfaces/`**, because their return types are feature DTOs and `Common` must not depend on a feature folder (D23). `IUserQueries` *does* live in `Common/Interfaces/` because it returns a `bool`, so the constraint does not apply. The full set: `ICatalogItemQueries` (`SearchAsync`), `ILeadQueries` (`GetPagedAsync`), `IAngebotQueries` (`GetByIdAsync`, `GetForLeadAsync`, `GetPublicByTokenAsync`), `IAngebotReviewCommentQueries` (`GetForAngebotAsync`), `IProjectQueries` (`GetByIdAsync`, `GetInvoiceBalanceAsync`).

**Verified in the Phase 8 completion sweep: every method on all 18 interfaces has at least one production consumer.** No speculative interface growth exists anywhere (CLAUDE.md §4).

### 5.3 Notification Models (`Common/Notifications/`)

Six models, one per `IEmailSender` method — never a feature DTO (CLAUDE.md §11):

- `NewWebsiteLeadNotification` (FR-9.2)
- `AngebotSubmittedForReviewNotification` (FR-9.2)
- `AngebotChangesRequestedNotification` (Sequence Diagram §5)
- `AngebotReadyNotification` (Phase 6 — FR-9.1, the customer's token link)
- `AngebotDecisionNotification` (Phase 6 — FR-9.2's third trigger)
- `InvoiceReadyNotification` (Phase 8 Slice 4 — FR-9.1's Invoice half; carries **no** bank details, G-5)

### 5.4 Commands & Queries Implemented — complete inventory as of Phase 8

*Reconciled in the Phase 8 completion sweep. This section previously listed Phase 2's fifteen slices
only and carried nothing from Phases 5–8.* **26 commands + 10 queries = 36 handlers**, each with a
Command/Query + Validator (where applicable) + Handler + tests. **Every one is reachable from
exactly one endpoint** — the 36 non-auth actions across 8 controllers map 1:1, verified by audit, so
the unreachable-handler defect Phase 4 Slice 10 had to close has not recurred. Authentication's two
endpoints deliberately have no command (D60).

**Phases 5–8 additions** (the Phase 2 list follows below, unchanged):

- **Angebote:** `RemoveAngebotSectionCommand`, `RemoveAngebotItemCommand`, `DuplicateAngebotCommand` (FR-4.11), `SendAngebotCommand` (Phase 6, FR-6.1), `RecordAngebotDecisionCommand` (Phase 6, FR-6.3/6.5 — the only path to Lead `Won`/`Lost`); queries `GetAngebotByIdQuery`, `GetLeadAngeboteQuery`, `GetAngebotReviewCommentsQuery`, `GetPublicAngebotByTokenQuery`
- **CatalogItems:** `SaveAngebotItemAsCatalogItemCommand` (FR-4.10 — D39's deferral, resolved in Phase 5)
- **Leads:** queries `GetLeadByIdQuery`, `GetLeadsQuery` (paged, server-forced Inspector scope, FR-2.4 filtering by status/inspector/date)
- **Projects:** `ConvertAngebotToProjectCommand` (Phase 7, BR-2), `CompleteProjectCommand` (Phase 8 Slice 6, FR-7.3/FR-8.6, D67); queries `GetProjectByIdQuery` (FR-7.4), `GetProjectInvoiceBalanceQuery` (BR-3)
- **Invoices:** `CreateInvoiceCommand` (FR-8.1/8.2), `SendInvoiceCommand` (FR-8.3), `RecordPaymentCommand` (FR-8.4, full payment only), `VoidInvoiceCommand` (BR-9); query `GetPublicInvoiceByTokenQuery`

#### Phase 2's original fifteen

**Leads** (`Application/Leads/`):
- `CreateLeadCommand` → `LeadDto`

**Inspections** (`Application/Inspections/`):
- `ScheduleInspectionCommand` → `InspectionDto`
- `CompleteInspectionCommand` → `InspectionDto`
- `UploadInspectionPhotoCommand` → `PhotoDto`
- `UpdateInspectionNotesCommand` → `InspectionDto`

**Angebote** (`Application/Angebote/`):
- `CreateAngebotCommand` → `AngebotDto`
- `AddAngebotSectionCommand` → `SectionDto`
- `SubmitAngebotForReviewCommand` → `AngebotDto`
- `ApproveAngebotCommand` → `AngebotDto`
- `RequestAngebotChangesCommand` → `AngebotDto`
- `AddAngebotItemCommand` → `AddAngebotItemResult` (`ItemDto` + `AngebotSummaryDto`) — both the custom and Catalog-sourced paths, from the start (BR-8, BR-14)

**CatalogItems** (`Application/CatalogItems/`):
- `CreateCatalogItemCommand` → `CatalogItemDto`
- `UpdateCatalogItemCommand` → `CatalogItemDto`
- `RetireCatalogItemCommand` → `CatalogItemDto`
- `SearchCatalogItemsQuery` → `IReadOnlyList<CatalogItemDto>` — **the first query in the codebase**, using `IQueryHandler<TQuery, TResult>` instead of `ICommandHandler`; always excludes retired items (BR-12); no parameters (see `ARCHITECTURE_DECISIONS.md` D36/D37)

~~**Not yet implemented (deliberately out of Phase 2's scope):** `SaveAngebotItemAsCatalogItemCommand`~~ — **built in Phase 5 Slice 3**, resolving D39's deferral. `UploadInspectionPhotoCommand`'s `IFileStorage.GetAsync` companion **is still not built** and remains a known gap (§8).

### 5.5 DTOs

| DTO | Location | Notes |
|---|---|---|
| `LeadDto` | `Leads/Dtos/LeadDto.cs` | |
| `InspectionDto` | `Inspections/Dtos/InspectionDto.cs` | |
| `PhotoDto` | `Inspections/Dtos/PhotoDto.cs` | |
| `AngebotDto` | `Angebote/Dtos/AngebotDto.cs` | Header-level only — **no nested `Sections`.** `NetTotal`/`GrossTotal` exposed as plain `decimal` |
| `SectionDto` | `Angebote/Dtos/SectionDto.cs` | No nested `Items` |
| `CatalogItemDto` | `CatalogItems/Dtos/CatalogItemDto.cs` | Header/scalar only; `DefaultUnit`/`SuggestedUnitPrice` unwrapped from `ItemUnit`/`Money` |
| `ItemDto` | `Angebote/Dtos/ItemDto.cs` | No `SectionId` — `AngebotItem` has no such property to map from |
| `AngebotSummaryDto` | `Angebote/Dtos/AngebotSummaryDto.cs` | Lighter than `AngebotDto` — Id/AngebotNumber/Status/NetTotal/GrossTotal only |
| `AngebotDetailDto` | `Angebote/Dtos/AngebotDetailDto.cs` | Phase 5 — the full tree (header, sections, items, VAT breakdown) for `GET /angebote/{id}` |
| `AngebotReviewCommentDto` | `Angebote/Dtos/AngebotReviewCommentDto.cs` | Phase 5 — the internal review history |
| `PublicAngebotDto` | `Angebote/Dtos/PublicAngebotDto.cs` | **Phase 6 — a separate hierarchy, never a projection of `AngebotDetailDto`.** Internal ids, staff ids, `CatalogItemId` and timestamps deliberately absent, pinned against raw JSON |
| `ProjectDto` | `Projects/Dtos/ProjectDto.cs` | Phase 7 — what conversion and completion return |
| `ProjectDetailDto` | `Projects/Dtos/ProjectDetailDto.cs` | Phase 7, extended Phase 8 Slice 6 — FR-7.4 in full: origin ids, `AlreadyInvoiced`, `Remaining`, and the `Invoices` list |
| `ProjectInvoiceDto` | `Projects/Dtos/ProjectInvoiceDto.cs` | Phase 8 Slice 6 — one row of Wireframe E1's invoice table (id, number, gross, status, due date) |
| `ProjectInvoiceBalanceDto` | `Projects/Dtos/ProjectInvoiceBalanceDto.cs` | Phase 8 Slice 3 — BR-3's three figures; `Remaining` may be negative and is never clamped |
| `InvoiceDto` | `Invoices/Dtos/InvoiceDto.cs` | Phase 8 Slice 3 — every ERD `Invoices` column, no `Payments` list |
| `PublicInvoiceDto` | `Invoices/Dtos/PublicInvoiceDto.cs` | **Phase 8 Slice 4/5 — a separate hierarchy.** Carries a dedicated `PublicInvoiceStatus` (`Open`/`Paid`/`Void`), never the internal enum; no internal ids, no issue date, no void reason, no payments, no bank details (G-5) |

**17 DTO files in total.** *Reconciled in the Phase 8 completion sweep — this table previously listed only the eight from Phase 2.*

**Not yet created:** a `CatalogItemDto` equivalent for `SaveAngebotItemAsCatalogItemCommand`'s response is unnecessary — it already reuses the existing `CatalogItemDto`.

### 5.6 Application Test Coverage (`RenoTrack.Application.Tests` — see §3 for the current count)

- `RenoTrack.Application.Tests.csproj` references `RenoTrack.Domain` explicitly (added when the first handler test needed to assert on Domain state).
- **20 fakes** in `tests/RenoTrack.Application.Tests/Fakes/` — one per interface, hand-written, never a mocking framework (CLAUDE.md §14): `FakeLeadRepository`, `FakeInspectionRepository`, `FakeAngebotRepository`, `FakeAngebotReviewCommentRepository`, `FakeCatalogItemRepository`, `FakeCustomerRepository`, `FakeProjectRepository`, `FakeInvoiceRepository`, `FakeTokenLinkRepository`, `FakeCatalogItemQueries`, `FakeAngebotQueries`, `FakeAngebotReviewCommentQueries`, `FakeProjectQueries`, `FakeUserQueries`, `FakeUnitOfWork`, `FakeAuditService`, `FakeEmailSender`, `FakeFileStorage`, `FakeNumberGeneratorService`, `FakeTokenLinkService`. *(Count reconciled in the Phase 8 completion sweep — this list previously named 11.)* `FakeLeadRepository`/`FakeInspectionRepository`/`FakeAngebotRepository`/`FakeCatalogItemRepository` each expose a `Seed(entity)` helper (reflection-based id assignment — test-only). `FakeCatalogItemQueries` implements the same BR-12 retired-item filtering a real implementation must perform, not a dumb passthrough. `AddAngebotItemCommandHandlerTests` additionally assigns `AngebotSection.Id` via the same reflection pattern, inline in the test class — the first test needing to distinguish between sibling child entities by id.
- One test class per handler, in `tests/RenoTrack.Application.Tests/{Leads,Inspections,Angebote,CatalogItems}/Commands/<CommandName>/`, plus `tests/RenoTrack.Application.Tests/CatalogItems/Queries/SearchCatalogItems/` (the first query test) and `tests/RenoTrack.Application.Tests/Common/OwnershipValidatorTests.cs`.

---

## 6. Infrastructure Layer — Complete Inventory (Phase 3, complete)

### 6.1 `RenoTrackDbContext` (`src/RenoTrack.Infrastructure/Persistence/RenoTrackDbContext.cs`)

One `DbSet<T>` per aggregate root only: `Leads`, `Inspections`, `Angebote`, `CatalogItems`, `AngebotReviewComments`, `TokenLinks`, `Customers`, `Projects`, `Invoices`. No `DbSet` for child entities (`AngebotSection`, `AngebotItem`, `InspectionPhoto`, `Payment`) — reachable only through their aggregate root's navigation. `OnModelCreating` calls `ApplyConfigurationsFromAssembly` — no configuration inlined there. `AuditLog`, `NumberSequence`, `RefreshToken` and the Identity tables were each added by the later slice that actually needed them (Phase 3 Slices 10, 11 and 15; Phase 4 Slice 4), never speculatively — see §6.4 and `CLAUDE.md` §21.

**`InitialCreate` migration** (`Persistence/Migrations/`) — the first real migration, generated via `RenoTrackDbContextFactory` (`IDesignTimeDbContextFactory<RenoTrackDbContext>`, design-time only — DI composition is still Slice 14). Creates exactly 8 tables (matching §6.1's `DbSet`s + child entities); confirmed via `InitialCreateMigrationTests` to apply cleanly to a fresh LocalDB database and to have zero pending model changes (i.e., the migration and the current EF model are in sync). Not yet applied to any shared/persistent database.

### 6.2 Entity Configurations (`src/RenoTrack.Infrastructure/Persistence/Configurations/`)

| Configuration | Notes |
|---|---|
| `LeadConfiguration` | `Source`/`Status` stored as string enums (ERD.md's own stated reason: readability in raw SQL). Index on `(Status, AssignedInspectorId)` for pipeline filtering. `AssignedInspectorId` has no FK yet (Identity slice). |
| `InspectionConfiguration` | `Photos` navigation bound to its backing field (`PropertyAccessMode.Field`) — see D43. `InspectorId` has no FK yet. |
| `InspectionPhotoConfiguration` | `InspectionId` FK is a shadow property. |
| `AngebotConfiguration` | `AngebotNumber` unique index; `Status` index; `Status` stored as string. `NetTotal`/`GrossTotal` via `MoneyConverter`, `decimal(18,2)`. `VatBreakdown` ignored (no ERD column, always computed). `Sections` navigation bound to its backing field. `CreatedByInspectorId`/`ReviewedByAdminId` have no FK yet. |
| `AngebotSectionConfiguration` | `Subtotal` ignored — computed property, no column (D41). `Items` navigation bound to its backing field. |
| `AngebotItemConfiguration` | `LineTotal` ignored (D41). `Unit` via `ItemUnitConverter`; `UnitPrice` via `MoneyConverter`; `VatRate` uses EF's default enum-to-int mapping. `CatalogItemId` **has** a real FK to `CatalogItems` (`DeleteBehavior.Restrict`) — both tables exist today, unlike the Users-referencing columns. |
| `CatalogItemConfiguration` | `DefaultUnit`/`SuggestedUnitPrice` via the same converters. `CreatedFromAngebotItemId` **has** a real FK to `AngebotItems` (`DeleteBehavior.Restrict`). |
| `AngebotReviewCommentConfiguration` | `AngebotId` **has** a real FK to `Angebote` (`DeleteBehavior.Restrict`). `AdminUserId` has no FK yet. |
| `CustomerConfiguration` (Phase 7 Slice 2) | `LeadId` FK → `Leads` (`Restrict`) plus a **unique** index — ERD.md's "One Customer per Lead". `Address` **nullable**. String lengths match `LeadConfiguration`'s exactly, since every value is copied verbatim from a Lead. |
| `InvoiceConfiguration` (Phase 8 Slice 2) | `ProjectId` FK → `Projects` (`Restrict`), deliberately **not** unique (ERD §4: one Project, many Invoices — FR-8.1's splitting depends on it). `InvoiceNumber` **unique** index (BR-9), `nvarchar(30)` matching `AngebotNumber`. `Status` stored as string; `Net`/`Vat`/`GrossAmount` all via `MoneyConverter` at `decimal(18,2)`; `VoidReason` nullable `nvarchar(4000)`. Composite `(Status, DueDate)` index per ERD §3. `Payments` child collection bound to its backing field, `IsRequired()`, **`Cascade`** — aggregate composition, matching `Angebot`→`Sections` and `Inspection`→`Photos`. **No `CreatedAt` column** (ERD defines none; `IssueDate` is the timestamp) |
| `PaymentConfiguration` (Phase 8 Slice 2) | `InvoiceId` FK is a shadow property (configured from `InvoiceConfiguration`). `RecordedByAdminId` FK → `AspNetUsers` (`Restrict`). `Amount` via `MoneyConverter`, `decimal(18,2)`; `Method` stored as string, `nvarchar(50)`. No `DbSet` — child of the Invoice aggregate |
| `ProjectConfiguration` (Phase 7 Slice 2) | `CustomerId` FK → `Customers` and `AngebotId` FK → `Angebote`, both `Restrict`; **unique** index on `AngebotId` only ("one Angebot converts to exactly one Project"), deliberately **not** on `CustomerId` (ERD.md §4: one Customer, many Projects). `Status` stored as string; `AgreedTotal` via `MoneyConverter`, `decimal(18,2)`. No navigation property on either relationship. |

### 6.3 Value Converters (`src/RenoTrack.Infrastructure/Persistence/ValueConverters/`)

`MoneyConverter` (`Money` ↔ `decimal`, via `.Amount`/`Money.FromExact`), `ItemUnitConverter` (`ItemUnit` ↔ `string`, via `.Code`/`ItemUnit.FromCode` — the exact round-trip surface `ItemUnit`'s own Domain doc comment anticipated).

### 6.4 Repository & Service Interfaces — Implementation Status

- **`IUnitOfWork` → `UnitOfWork` — ✅ done (Slice 3).** One-line wrapper over `RenoTrackDbContext.SaveChangesAsync` — confirmed intentionally thin by explicit design review, `ARCHITECTURE_DECISIONS.md` D48. No `IDisposable` (doesn't own the injected `DbContext`).
- **`ILeadRepository` → `LeadRepository` — ✅ done (Slice 4).** `src/RenoTrack.Infrastructure/Persistence/Repositories/LeadRepository.cs` — the first concrete repository, establishing the `Persistence/Repositories/` folder. `AddAsync`/`GetByIdAsync` only, matching the interface exactly. `GetByIdAsync` uses `DbSet<Lead>.FindAsync` (no `Include` needed — Lead has no navigation properties); its tracked result is relied upon by every handler that loads-then-mutates a Lead, since no `UpdateAsync` exists anywhere in this project. `AddAsync` performs no validation (Domain already guards its own invariants) and never calls `SaveChangesAsync` — that stays exclusively `IUnitOfWork`'s job, verified by a dedicated test.
- **`IInspectionRepository` → `InspectionRepository` — ✅ done (Slice 5).** `src/RenoTrack.Infrastructure/Persistence/Repositories/InspectionRepository.cs` — the first repository with a child collection. `GetByIdAsync` eagerly `.Include(i => i.Photos)`s (CLAUDE.md §4's "full aggregate" rule, `FindAsync` doesn't support `Include` so `FirstOrDefaultAsync` is used instead). A photo added via `Inspection.AddPhoto(...)` on an aggregate loaded through this repository is persisted by `IUnitOfWork.SaveChangesAsync()` alone, verified by a dedicated test.
- **`IAngebotRepository` → `AngebotRepository` — ✅ done (Slice 6).** `src/RenoTrack.Infrastructure/Persistence/Repositories/AngebotRepository.cs` — the first repository for a two-level aggregate (`Sections` → `Items`). `GetByIdAsync` uses `.Include(a => a.Sections).ThenInclude(s => s.Items)` (`AsSplitQuery` deliberately not used — a single chain, not sibling collections, so no cartesian-product concern at this aggregate size). `HasActiveAngebotForLeadAsync` is a plain `AnyAsync` existence check over `LeadId`/`Status` only (StateMachine.md §2.4's non-terminal definition), no `Include`.
- **`IAngebotReviewCommentRepository` → `AngebotReviewCommentRepository` — ✅ done (Slice 7).** `src/RenoTrack.Infrastructure/Persistence/Repositories/AngebotReviewCommentRepository.cs` — `AddAsync` only, matching the interface exactly. No design review beyond confirming it's a strict subset of already-approved `AddAsync` patterns.
- **`ICatalogItemRepository` → `CatalogItemRepository` — ✅ done (Slice 8).** `src/RenoTrack.Infrastructure/Persistence/Repositories/CatalogItemRepository.cs` — same `AddAsync`/`GetByIdAsync` shape as `LeadRepository` (no children, no navigation). `GetByIdAsync` deliberately does not filter by `IsRetired` (BR-14/D38 — a retired item remains a valid direct reference); that filtering belongs to `ICatalogItemQueries.SearchAsync` (Slice 9), not this repository.
- **`ICatalogItemQueries` → `CatalogItemQueries` — ✅ done (Slice 9).** `src/RenoTrack.Infrastructure/Persistence/Queries/CatalogItemQueries.cs` — the first query implementation (new `Persistence/Queries/` folder, parallel to `Persistence/Repositories/`). Projects directly to `CatalogItemDto` inside `Select(...)` (not via `.ToDto()`, which would force full-entity materialization) — verified genuinely SQL-translatable by the integration tests actually running. `AsNoTracking()`, no `IUnitOfWork` dependency, always excludes `IsRetired` (BR-12/D37, the only place this filter is applied), no parameters (zero-parameter shape already settled in Phase 2).
- **`IAuditService` → `AuditService` — ✅ done (Slice 10).** `src/RenoTrack.Infrastructure/Persistence/AuditService.cs`, backed by `AuditLog` (`src/RenoTrack.Infrastructure/Persistence/Entities/AuditLog.cs`) — an Infrastructure-only persistence model, not a Domain entity (D49). Implements the **Best-Effort Audit strategy** (D50): commits its own write independently of `IUnitOfWork` (nothing else would ever persist it, since every handler calls `LogAsync` after its own `SaveChangesAsync`), catches and logs any failure as a warning, never rethrows — an audit-write fault can never invalidate an already-committed business operation.
- **`INumberGeneratorService` → `NumberGeneratorService` — ✅ done (Slice 11).** `src/RenoTrack.Infrastructure/Persistence/NumberGeneratorService.cs`, backed by `NumberSequence` (Infrastructure-only, D51). Implements an atomic single-statement increment (`UPDATE ... OUTPUT`, raw SQL — a deliberate, narrowly-scoped exception to the EF-Core-only convention, D52), decoupled from the Angebot's own `SaveChangesAsync` (not achievable given `CreateAngebotCommandHandler`'s call order — `Architecture.md`/`ERD.md` corrected accordingly). Proven collision-free under real concurrent load by a 50-parallel-caller integration test, resolving the project's highest-risk unverified assumption (D34).
- **`IFileStorage` → `LocalDiskFileStorage` — ✅ done, superseding Phase 3's placeholder (Phase 4 Slice 8).** `src/RenoTrack.Infrastructure/FileStorage/LocalDiskFileStorage.cs`, configured by `FileStorageOptions` (`FileStorage:RootPath`, validated eagerly at startup). Independently enforces root containment on every key, refuses to overwrite an existing file, and has an idempotent `DeleteAsync`. **Phase 3's `PlaceholderFileStorage` and its test were deleted** as superseded — `PHASE3_PROGRESS.md` Slice 12 remains an accurate historical record of why the placeholder existed, but the class no longer does.
- **`IEmailSender` → `LoggingNoOpEmailSender` — ✅ done (Slice 13).** `src/RenoTrack.Infrastructure/Email/LoggingNoOpEmailSender.cs` — never throws (unlike `PlaceholderFileStorage`; the interface's own doc comment explicitly sanctions a no-op/logging placeholder here so Phase 2's handlers run end-to-end without SMTP), but logs a `Warning` on every call so it's never silent. **Superseded as the default by Phase 9's `SmtpEmailSender` (MailKit, D68), and deliberately retained**: it is still what resolves whenever `Email:Enabled` is false, which is every test host and every non-production one.
- **`AddInfrastructure()` + `Program.cs` wiring — ✅ done (Slice 14).** `src/RenoTrack.Infrastructure/DependencyInjection.cs` registers `RenoTrackDbContext` (Scoped, from `ConnectionStrings:RenoTrackDb`) and all 11 repository/query/service interfaces above, every one Scoped. Deliberately excludes `IOwnershipValidator` (Application-layer implementation, CLAUDE.md §9) and all Application-layer DI (validators, command handlers) — out of scope, belongs to a future `AddApplication()` extension. `Program.cs` calls `AddInfrastructure(builder.Configuration)`.
- **Identity storage + role seeding — ✅ done (Slice 15, the last Phase 3 slice).** `ApplicationUser : IdentityUser<int>` (`src/RenoTrack.Infrastructure/Identity/ApplicationUser.cs`, Infrastructure-only per D53) adds `Name`/`IsActive`/`CreatedAt`. `RenoTrackDbContext` now inherits `IdentityDbContext<ApplicationUser, IdentityRole<int>, int>`. `AddIdentityCore` (not `AddIdentity`, D54) registered inside the existing `AddInfrastructure()`. `IdentityRoleSeeder` seeds `Admin`/`Inspector` only, idempotently and safely under concurrent startup (D54's race mitigation, proven by a 10-concurrent-instance test). The five deferred user-referencing FKs from D44 are now real constraints (`Lead.AssignedInspectorId`, `Inspection.InspectorId`, `Angebot.CreatedByInspectorId`/`ReviewedByAdminId`, `AngebotReviewComment.AdminUserId`), all `Restrict`. No authentication/JWT wiring — storage only, per the standing Phase 3 scope.
- **Every Application interface now has exactly one Infrastructure implementation, and every planned Phase 3 slice is done.**

**Added after Phase 3** *(reconciled in the Phase 8 completion sweep — the list above stops at Phase 4)*:

- **`ITokenLinkRepository` → `TokenLinkRepository`, `ITokenLinkService` → `TokenLinkService` (Phase 6 Slice 1).** Cryptographically random token, configurable expiry. `TokenLinks` is the one table with no FK on its entity reference — the polymorphic `EntityType` + `EntityId` design is Architecture §7.2's explicit choice, pinned by a test asserting a dangling `EntityId` is accepted.
- **`ICustomerRepository` → `CustomerRepository`, `IProjectRepository` → `ProjectRepository` (Phase 7 Slice 3).** `ProjectRepository.ExistsForAngebotAsync` is the business question behind ERD's one-Angebot-one-Project rule; the unique index remains the concurrency backstop (D62's principle).
- **`IProjectQueries` → `ProjectQueries` (Phase 7 Slice 4, extended Phase 8 Slices 3 and 6).** `GetByIdAsync` joins three tables explicitly (no navigation properties exist to `Include`) and, since Slice 6, also projects the Project's Invoices and derives `AlreadyInvoiced`/`Remaining` from the fetched rows. `GetInvoiceBalanceAsync` uses `EF.Property<decimal>` and two statements because **a value-converted `Money` does not translate inside an EF Core aggregate or correlated subquery** — found by failing tests, not inspection.
- **`IInvoiceRepository` → `InvoiceRepository` (Phase 8 Slices 3–6).** `GetByIdAsync` eagerly includes `Payments`; `HasCompletionBlockingInvoicesForProjectAsync` answers D67's two-clause predicate with two indexed existence probes, both backed by `IX_Invoices_ProjectId`.
- **`IAngebotQueries` → `AngebotQueries`, `IAngebotReviewCommentQueries` → `AngebotReviewCommentQueries` (Phase 5).** DTO projections, `AsNoTracking`, no aggregate hydration (D36).
- **`INumberGeneratorService`** gained `NextInvoiceNumberAsync` (Phase 8 Slice 3) — the same `UPDATE … OUTPUT` mechanism as Angebot numbers, its own sequence row, proven collision-free by a 50-parallel-caller test. Unique and never reused; **not gapless** (D66).
- **Identity/auth infrastructure (Phase 4):** `ITokenService`, `RefreshToken` storage, `DatabaseInitializer` (D63), `DevelopmentBootstrap` (D64). `ITokenService` lives in `RenoTrack.Infrastructure.Identity`, **not** `Application.Common.Interfaces` — Application neither consumes nor could consume it (D60).

### 6.5 Infrastructure Test Coverage (`RenoTrack.Infrastructure.Tests` — see §3 for the current count)

> **Reconciled in the Phase 8 completion sweep.** The narrative below stops at Phase 4. Test classes
> added since, all in the shared `"Infrastructure Database"` collection against real LocalDB:
> `TokenLinkPersistenceTests`, `TokenLinkRepositoryTests`, `TokenLinkServiceTests` (Phase 6);
> `CustomerPersistenceTests`, `ProjectPersistenceTests`, `ProjectQueriesTests`,
> `ConversionTransactionTests` (Phase 7 — the last of these proves a real rollback, and its
> "disposal does not count as a rollback test" shape must be preserved);
> `InvoicePersistenceTests`, `InvoiceRepositoryTests`, `ProjectInvoiceBalanceQueriesTests`
> (Phase 8), plus `AngebotQueriesTests`, `AngebotReviewCommentQueriesTests`, `CatalogItemSearchTests`
> and `DevelopmentBootstrapTests`. `InitialCreateMigrationTests.EveryDefinedMigration_IsAppliedToAFreshDatabase`
> (Phase 7 Slice 2) picks up each new migration automatically, which is why migrations #7 and #8
> needed no per-migration test of their own.
>
> **`RenoTrack.Api.Tests` (Phase 4+, not covered anywhere else in this file):** 21 test classes —
> `ApiFoundationTests`, `ProblemDetailsExceptionHandlerTests`, `DependencyInjectionTests` (the
> reflection-driven registration check), `AuthenticationTests`, `CreateLeadEndpointTests`,
> `LeadReadEndpointsTests`, `ScheduleInspectionEndpointTests`, `UploadInspectionPhotoEndpointTests`,
> `CompleteInspectionEndpointTests`, `UpdateInspectionNotesEndpointTests`,
> `AngebotBuilderEndpointsTests`, `AngebotReviewEndpointsTests`, `DuplicateAngebotEndpointTests`,
> `CatalogItemEndpointsTests`, `SendAngebotEndpointTests`, `PublicAngebotViewEndpointTests`,
> `PublicAngebotDecisionEndpointTests`, `PublicRateLimitEndpointTests`,
> `PublicRateLimitPartitionTests`, `ProjectEndpointsTests`, `InvoiceEndpointsTests`.

Real SQL Server LocalDB integration tests, never the EF Core InMemory provider (`ARCHITECTURE_DECISIONS.md` D40). `RenoTrackDbContextFixture` (`IAsyncLifetime` + `ICollectionFixture<T>`) creates/drops one shared LocalDB database (`RenoTrackInfrastructureTests`) per test run; every test class in the shared `"Infrastructure Database"` collection also seeds a real `Lead` row (via a `SeedLeadAsync` helper) before referencing its id, rather than a hardcoded placeholder — needed once real FKs made a coincidental id-match insufficient. Test classes: `LeadPersistenceTests`, `InspectionPersistenceTests`, `AngebotPersistenceTests`, `CatalogItemPersistenceTests`, `AngebotReviewCommentPersistenceTests` (15 tests total, including the 3 FK-rejection tests added in Slice 2, `EnsureCreated`-based schema), `UnitOfWorkTests` (3 tests), `InitialCreateMigrationTests` (2 tests, its own throwaway database, exercises `Database.MigrateAsync()` and `HasPendingModelChanges()` directly), `LeadRepositoryTests` (4 tests, Slice 4), `InspectionRepositoryTests` (5 tests, Slice 5 — `GetByIdAsync` eagerly loads `Photos`; a photo added post-load persists via `SaveChangesAsync` alone), `AngebotRepositoryTests` (9 tests, Slice 6 — `GetByIdAsync`'s two-level `Include`/`ThenInclude`, a section+item added post-load persisting via `SaveChangesAsync` alone, and `HasActiveAngebotForLeadAsync`'s non-terminal-status semantics driven directly via EF's change tracker since `Angebot.Status`'s only reachable terminal states through Domain methods require a `Sent` precondition), `AngebotReviewCommentRepositoryTests` (3 tests, Slice 7 — `AddAsync`-only contract), `CatalogItemRepositoryTests` (5 tests, Slice 8 — same `AddAsync`/`GetByIdAsync` shape as `LeadRepositoryTests`, plus a BR-14/D38 confirmation that `GetByIdAsync` still returns a retired item), `CatalogItemQueriesTests` (3 tests, Slice 9 — proves the DTO projection is genuinely SQL-translatable and that `IsRetired` is excluded), `AuditServiceTests` (4 tests, Slice 10 — proves `LogAsync` commits independently of `IUnitOfWork`, and that a real underlying write failure is caught and swallowed per the Best-Effort Audit strategy, D50), `NumberGeneratorServiceTests` (4 tests, Slice 11 — including a 50-parallel-caller concurrency test proving no duplicate numbers under real concurrent load against LocalDB), plus `DatabaseInitializerTests` (12 tests, Phase 4 Slice 11 — `Migrate`/`Verify` behaviour, both history directions, the Production refusal), all under `tests/RenoTrack.Infrastructure.Tests/Persistence/`, `LocalDiskFileStorageTests` (Phase 4 Slice 8, under `tests/RenoTrack.Infrastructure.Tests/FileStorage/` — real disk I/O in a temporary root, no database; it replaced Phase 3's `PlaceholderFileStorageTests`, deleted along with the placeholder itself), `LoggingNoOpEmailSenderTests` (3 tests, Slice 13, under `tests/RenoTrack.Infrastructure.Tests/Email/` — no database involved, uses a capturing `ILogger` fake to verify the Warning log is actually emitted), `DependencyInjectionTests` (4 tests, Slice 14, at the project root — builds the real DI container with `ValidateOnBuild`/`ValidateScopes` and resolves every registered service; no database connection is ever actually opened, only a `DbContext` object constructed), plus (Slice 15, `tests/RenoTrack.Infrastructure.Tests/Identity/`) `IdentityRoleSeederTests` (3 tests, including a 10-concurrent-instance race proof) and `ApplicationUserTests` (1 test, password-hasher sanity check) — both against real LocalDB via a DI-built `UserManager`/`RoleManager`.

---

## 7. Documentation State

All eight original spec documents live in the repo root and have been actively maintained (not just written once in Phase 0).

**Phase 5–8 changes, reconciled in the Phase 8 completion sweep** (the table below covers Phases 1–3 and was never extended):

| Document | Changed in Phases 5–8 | What changed |
|---|---|---|
| `SRS.md` | **No** — still unmodified since Phase 0 | Open questions OQ-1…OQ-4 remain open |
| `Wireframes.md` | **No** — still unmodified since Phase 0 | E1's project title and A4's bank details/PDF remain unbacked by schema; recorded, not invented |
| `Architecture.md` | **Yes** | §5.2 grew a row per endpoint through Phases 5–8 and was **retitled from "Representative Endpoints" to "API Endpoint Inventory"** in the completion sweep, with the three missing rows (`review-comments`, `auth/login`, `auth/refresh`) added; §7.2 settled the post-decision viewing question; §8 corrected to state the numbering guarantee that exists (unique, never reused — **not** gapless, D66) and the BR-5→BR-9 mis-citation fixed; §6 corrected for the `InvoiceLine` deferral; §14 reframed as an indicative grouping, **not** a second phase-numbering source |
| `StateMachine.md` | **Yes** | §3.3's `Draft → Void` guard reconciled (G-10); §3.1/§3.4's BR-5→BR-9 mis-citations fixed; §3.4 corrected and **new §4.4** added for the completion guard's three-way reconciliation, the zero-invoice rule and the override's exact reach (D67) |
| `PermissionMatrix.md` | **Yes** | §1's "Change Lead status directly" corrected to `—`/`—`; §5 gained the financial-summary row (Slice 3) and its "View Project detail" row was clarified to cover the invoice list (Slice 6); §7's Angebot-viewing row corrected for BR-4 |
| `ERD.md` | **Yes** | `TokenLinks`, `Customers`, `Projects`, `Invoices`, `Payments`, `RefreshTokens` rows; the `InvoiceLines` deferral and its revisit trigger; the `Customers.LeadId UK` repeat-customer limitation |
| `Sequence Diagram.md` | **Yes** | §6/§7 corrected for the single path to Lead `Won`; §8 and §12 corrected in the completion sweep (`GetProjectInvoiceBalanceQuery`; `ValidateTokenLinkHandler` never existed); §9 annotated for the `IPdfGenerator` deferral; §10 annotated for the completion guard |
| `BusinessRules.md` | **Yes** | BR-3 and BR-4's "Enforced by" lines corrected in the completion sweep. **No new rule since BR-14** — Slice 6's two new rules are state-transition rules and live in `StateMachine.md` §4.4 + D67, per this document's own "How to add a new rule" guidance |
| `PROJECT_ROADMAP.md` | **Yes**, first time | Phase 8's scheduler promise reconciled with G-3; its two "Phase 11" PDF references corrected to **Phase 14**; the balance-query name corrected. **It is the canonical source for phase numbering** |

#### Original Phase 1–3 record (unchanged)

| Document | Modified during Phase 1/2? | What changed |
|---|---|---|
| `SRS.md` | No | Unmodified since Phase 0 |
| `Architecture.md` | **Yes, extensively** | §6.1/§6.2 (Domain design decisions), §7.3 (role vs. ownership — new), §9 (stable external resource identifiers — new), §11 (audit-target principle — new). Phase 3: §3's solution structure updated to add `RenoTrack.Infrastructure.Tests` |
| `ERD.md` | **Yes** | `CatalogItem.IsRetired` column added (BR-12). Phase 3: `Subtotal`/`LineTotal`/`DecisionResult` removed to match confirmed Domain state (D41); `NumberSequences`' transaction-boundary wording corrected (D52); `USER`/`ROLE` corrected from a simplified single-table sketch to the real `AspNetUsers`/`AspNetRoles`/`AspNetUserRoles` Identity schema, and all five deferred user-referencing FK notes updated from "deferred" to "resolved" (D44/D53) |
| `Sequence Diagram.md` | **Yes** | §4 corrected (added missing AuditLog step for Angebot creation; fixed stale `CreateDraft` → `Create` reference) |
| `StateMachine.md` | **Yes** | §1.3 `ScheduleInspection` row's side-effects updated for BR-13 |
| `BusinessRules.md` | **Yes, extensively** | BR-10, BR-11, BR-12, BR-13, BR-14 all added, each with a Changelog row |
| `PermissionMatrix.md` | **Yes** | §1 "Assign/reassign Inspector" row clarified for BR-13; §6 "Delete/retire" row clarified for BR-12 and cross-referenced to BR-14 |
| `Wireframes.md` | No | Unmodified since Phase 0 |
| `PROJECT_ROADMAP.md` | No (but see below) | Still reflects the original phase plan; **does not yet reflect** that AngebotReviewComment work happened inside Phase 2 rather than a dedicated earlier phase, or that Phase 2's Angebot-workflow ordering deferred `AddAngebotItemCommand`. Notably, its own Phase 2 command list is what the Slice 15 closeout review used to confirm `SaveAngebotItemAsCatalogItemCommand` was never in scope — this document's original scoping held up under scrutiny. |

**New permanent documentation (this handoff):** `CLAUDE.md`, `ARCHITECTURE_DECISIONS.md`, `PHASE2_PROGRESS.md`, `PHASE3_PROGRESS.md`, `NEXT_STEPS.md`, this file, and `HANDOFF_PROMPT.md`.

Current `BusinessRules.md` rule count: **BR-1 through BR-14** (BR-1–BR-9 from original SRS extraction; BR-10–BR-14 added during Phase 1/Phase 2).

---

## 8. Deferred / Known-Incomplete Work (do not treat these as bugs — they are intentional, documented deferrals)

> **`NEXT_STEPS.md` §1g and §5a are the authoritative, current deferred list.** The numbered items
> below are the Phase 2/3-era record, re-verified in the Phase 8 completion sweep: items 1, 2, 8, 9,
> 10 and 11 are **resolved**; item 3 (`SaveAngebotItemAsCatalogItemCommand`) was **built in Phase 5
> Slice 3**; item 4 is superseded (10 queries now exist); items 5, 6 and 7 stand, with item 6
> resolved for `Angebot.Send`/decisions in Phase 6. Read `NEXT_STEPS.md` first; this list is kept
> for its reasoning, not as a current status board.

1. **`AddAngebotItemCommand` — ✅ complete (Slice 15).** Both the Catalog-sourced and custom-item paths implemented from the start, per the standing decision. See `PHASE2_PROGRESS.md` Slice 15 for the full design-review record, including BR-14 and the `NEXT_STEPS.md` §2 wording correction.
2. **CatalogItem Application layer — ✅ complete.** `CreateCatalogItemCommand`, `UpdateCatalogItemCommand`, `RetireCatalogItemCommand`, `SearchCatalogItemsQuery` all done (Slices 11–14).
3. **`SaveAngebotItemAsCatalogItemCommand` (SRS FR-4.10) — deliberately deferred, confirmed out of Phase 2's scope.** Reviewed explicitly rather than assumed-in-scope: `PROJECT_ROADMAP.md`'s Phase 2 command list never included it, and building it now would force a new, single-purpose Application-layer lookup capability (resolving an `AngebotItem`'s owning `Angebot` from the item's id alone) with no other justification. See `ARCHITECTURE_DECISIONS.md` D39. Revisit when a phase that actually needs it arrives (most naturally Phase 3, once real EF ids exist).
4. **`SearchCatalogItemsQuery` is the only query in the codebase so far.** Every command still returns a DTO built from the same aggregate it just mutated. Other read-side needs (list views, a Lead pipeline query, etc.) have not been started — this is normal for where Phase 2 currently stands, not a gap to rush to fill.
5. **`IFileStorage.DeleteAsync` — ✅ built (Phase 4 Slice 8)**, because compensation after a failed commit needs it. **`GetAsync` is still not built, and this is now a real gap rather than a neutral deferral:** Architecture §9 says photos are "served back through an authenticated API endpoint", but no such endpoint exists and nothing can read a stored file. **The system can store photos it cannot serve.** Awaiting a documents-first decision, not a silent scope expansion.
6. **`Angebot.Send()`, `RecordCustomerApproval()`, `RecordCustomerRejection()`** exist in the Domain (built in Phase 1) but have **no Application-layer commands yet** — deliberately deferred to Phase 6 (Token-link mechanism) per `PROJECT_ROADMAP.md`, since they depend on `ITokenLinkService`, which doesn't exist yet.
7. **`AngebotItem` has no update/remove method** — an open question, not a bug (see `CLAUDE.md` §2). Revisit only if real evidence (a documented endpoint or explicit business decision) appears.
8. **Infrastructure project — ✅ complete (all 15 slices done).** `RenoTrackDbContext` + entity configurations + `InitialCreate` migration + `UnitOfWork` + all 6 repositories/queries + `IAuditService` + `INumberGeneratorService` + `IFileStorage`/`IEmailSender` placeholders + `AddInfrastructure()` DI wiring + Identity storage all exist and are tested against real LocalDB. Every Application interface listed in §5.2 (except the deliberately-Application-side `IOwnershipValidator`, CLAUDE.md §9) now has exactly one Infrastructure implementation. See §6.4 and `PHASE3_PROGRESS.md`.
9. **`INumberGeneratorService`'s atomic-uniqueness requirement (Architecture §8) is now verified** — the single highest-risk assumption carried since Phase 2 (D34), resolved and proven by a 50-parallel-caller concurrency integration test in Slice 11 (D52).
10. **`LocalDiskFileStorage` — ✅ built in Phase 4 Slice 8** (D42's deferral resolved). **Real `IEmailSender` — ✅ built in Phase 9 Slice 1** as `SmtpEmailSender` over MailKit (D68); OQ-3a is resolved and OQ-3b is deployment configuration. `LoggingNoOpEmailSender` is retained deliberately as the `Email:Enabled=false` implementation, not as a placeholder.
11. **User-referencing FK constraints** (`Lead.AssignedInspectorId`, `Inspection.InspectorId`, `Angebot.CreatedByInspectorId`/`ReviewedByAdminId`, `AngebotReviewComment.AdminUserId`) — deferred until the Identity slice (`ARCHITECTURE_DECISIONS.md` D44), and now resolved: all five have real `Restrict` FK constraints as of Slice 15 (D53/D54).

---

## 9. Immediate Next Step

**Phase 9 — Email Service Integration. ✅ complete; all six slices done and the completion gate closed.** Design approved 2026-08-09, implemented on `feature/phase-9-email-integration` (six commits), merged as PR #16. The delivered scope is the *complete* delivery workflow, not SMTP integration alone: MailKit transport and configuration with the six frozen German templates (Slice 1), the single delivery-failure boundary (Slice 2), `NotificationDeliveries` + migration #9 (Slice 3), `GET /api/v1/notification-deliveries` (Slice 4), and manual Admin retry (Slice 5). **OQ-3a is resolved** (SMTP + MailKit, D68); **OQ-3b is deployment configuration** by decision — no company mailbox, address, host or credential is compiled in and none has a default. **Published and merged.** Decisions and per-slice record: **`PHASE9_PROGRESS.md`**; permanent record: **D68–D71**.

**One deliberate, documented constraint carried out of Phase 9:** the two customer-facing emails link to `https://<public-site>/angebot/{token}` and `/invoice/{token}`, and **the Website pages those URLs point at do not exist yet — Phase 13 builds them** (`PHASE9_PROGRESS.md` D4.2). Production customer-facing use of those two notifications therefore depends on Phase 13. This is a sequencing constraint that was agreed in advance, not a gap.

**Phase 8 (API: Invoices, splitting, payment tracking, project completion) is COMPLETE AND MERGED** (PR #14, merge commit `0c12948`) from `feature/phase-8-invoices-payments-project-completion` (off `main` at `697292b`, tip `4218fcc`). **All seven slices are done, the completion gate is closed, and publication is done.** Slice 6 added `POST /api/v1/projects/{id}/complete` and FR-7.4's invoice information on the Project detail read; it also settled a three-way contradiction over which Invoice statuses block completion (**`Draft`/`Sent`/`Overdue` block, `Paid`/`Void` do not**) and added two rules no document stated — **a Project with zero Invoices is blocked**, and **`forceOverride` with nothing to override is a 400 that writes no audit entry**. `ARCHITECTURE_DECISIONS.md` **D67** and `StateMachine.md` **§4.4** are the record; do not reopen either without new evidence. `PHASE8_PROGRESS.md` is the per-slice record and carries the thirteen design decisions approved before any code was written. Four of them a later slice must not silently reopen: **`InvoiceLine` is deferred entirely**; **Phase 8 is full-payment-only** (`Payment.Amount` is always the Invoice's gross, and the one-to-many ERD shape is not partial-payment support); **no overdue scheduler of any kind is to be invented** — the transition exists, automatic execution is a recorded gap awaiting a job-hosting decision; and **invoice numbering guarantees uniqueness and non-reuse but not gaplessness**.

**Phase 7 (API: Convert Angebot → Project) is complete and merged** (PR #13, merge commit `697292b`). See §1 above and `PHASE7_PROGRESS.md`, which carries the eight design decisions approved before any code was written — including the two that must not be silently reopened: **BR-2's guard belongs to `ConvertAngebotToProjectCommand`, not `Project.Create`** (`BusinessRules.md` must not be edited to move it), and **Customer resolution is find-by-`LeadId`-then-create**, with no matching by email/phone/name.

**Phase 6 is complete and merged** (PR #12, `5a26c42`). Four slices: the `TokenLink` aggregate with migration #6 `AddTokenLinks`; `POST /angebote/{id}/send`; the anonymous `GET /public/angebote/{token}`; and `POST /public/angebote/{token}/decision` with public-route rate limiting (D65). One documentation gap survived its completion gate and was closed in Phase 7 Slice 1: `GoneException` (→410) shipped in code and in the exception-handler switch while `CLAUDE.md` §17 still asserted that three Application exception types existed.

**Phase 5 is complete and merged** (PR #11, `18243ec`). Its four slices — builder core, the internal review loop, the Catalog surface plus FR-4.10 save-as, and FR-4.11 duplication — are recorded in `PHASE5_PROGRESS.md`, written during Phase 6 to close a gap Phase 5 left and labelled as a post-hoc reconstruction from the commit record. The Development bootstrap merged separately as PR #10 (`7ce9774`, D64); it provisions accounts in **Development only** and **does not resolve SRS OQ-1**.

Highlights of Phase 6 worth knowing without opening `PHASE6_PROGRESS.md`: **two real defects were found by tests rather than inspection** — a time-dependent constructor guard made every expired `TokenLink` unreadable, because EF Core materialises rows through the same private constructor (now a rule in `CLAUDE.md` §2); and diagnostic surfaces were writing live customer tokens into logs and ProblemDetails, where the *first* fix silently did nothing because ASP.NET's exception middleware clears the endpoint before any handler runs. **Architecture §12 is only half closed**: `/api/v1/public/*` is rate-limited, `POST /api/v1/leads` is not.

**Slice 11 closed the long-standing bootstrap gap (D63).** Until it landed, **nothing in `src/` had ever applied a migration** while `Program.cs` seeded Identity roles at startup, so a fresh production database failed with `Invalid object name 'AspNetRoles'` — reproduced directly, not inferred. Production now applies migrations as an explicit deployment step and startup only *verifies* (migration history in both directions, plus required roles), refusing to serve if the database is not ready. `Migrate` is a Development opt-in and is hard-refused in Production. **No user was provisioned in any environment** at that point, so a fresh database had schema and roles and nobody able to log in — the SRS OQ-1 gap. Phase 5's `DevelopmentBootstrap` (D64) later closed that for **Development only**; Production is unchanged and OQ-1 remains open.

**Slice 10 was redefined during its design review, and that outcome must not be quietly reversed.** It was planned as "Lead status update (Won/Lost)"; the plan did not survive contact with the repository, and the slice became `PATCH /api/v1/inspections/{id}` (Inspection notes) instead. **Lead `Won`/`Lost` is now formally Phase 6 work.** `Lead.MarkAngebotSent()` is called by nothing, so `AngebotSent` is unreachable and such an endpoint would be 409 for every Lead; and the transition is the customer's token-link decision, not a staff action (`StateMachine.md` §5, SRS FR-6.3/FR-6.5, Sequence Diagram §6). **Do not create Admin `MarkWon`/`MarkLost` commands or endpoints.** The same slice reconciled a real document contradiction: `Architecture.md` §5.2's obsolete `PATCH /api/v1/leads/{id}/status` row was removed and `PermissionMatrix.md` §1's self-contradictory status row corrected to `— | —`.

Everything Phase 4 resolved is recorded per-slice in `PHASE4_PROGRESS.md`, with the cross-cutting rules folded into `CLAUDE.md` §22 and decisions D57–D63 in `ARCHITECTURE_DECISIONS.md`. Highlights worth knowing without opening those files:

- A **fail-open authorization defect** was found and fixed in Slice 6 — "not Inspector" must never be read as "Admin". Unrestricted access is only ever reached by positively establishing the Admin role. The vulnerability was reproduced before being fixed.
- D61's own wording was **corrected in Slice 7**: only values describing *the caller* are server-derived; an Admin-selected `InspectorId` is legitimate request input.
- Slice 8's photo upload writes the file only after every Domain/ownership guard has passed, and compensates with a best-effort delete if the commit then fails — **compensation, not atomicity**.
- Slice 9's completion, by contrast, **is** genuinely atomic across its two aggregates: both repositories and `UnitOfWork` share the one request-scoped `DbContext`, so a single `SaveChangesAsync` writes both in EF Core's implicit transaction. The **audit row is deliberately outside** that guarantee (D50).
- Slice 9 also found two things empirically that were previously assumed: **`AuditService` shares the request's `DbContext`**, so its own `SaveChangesAsync` can flush unrelated pending changes (benign today, since every handler audits after committing); and **a status-code-only authorization test cannot tell a role-gate 403 from an ownership 403**, which let a deliberately-weakened role attribute go undetected until the test also asserted an empty response body.

- The closeout's second review pass then found a **fully reproducible refresh-token rotation race** — see §12. It is the single most consequential finding of the phase and post-dates every slice narrative in `PHASE4_PROGRESS.md`.

**Open items carried forward (all deliberate, none forgotten)** are enumerated in `NEXT_STEPS.md` §5a: rate limiting on the public Lead endpoint (required by Architecture §12, deferred to a hardening slice); production user provisioning (blocked on SRS OQ-1 — login works but is unusable outside tests); `GET /api/v1/inspections/{id}`; an authenticated photo-serving endpoint plus `IFileStorage.GetAsync` (**photos can be stored but not served**); Lead `Won`/`Lost` (Phase 6, and deliberately not an Admin action); the non-isolated audit write; and the `Roles.cs` folder/namespace mismatch. **`PATCH /api/v1/inspections/{id}` is no longer among them — Slice 10 built it**, so `UpdateInspectionNotesCommand` is no longer a registered-but-unreachable handler.

§10, §11 and §12 below remain the historical closeout records for Phases 2, 3 and 4 — they describe what was true at those merges and are deliberately not updated.

---

## 10. Phase 2 Closeout Review

Performed 2026-07-30, immediately before opening the PR.

**1. Every Phase 2 roadmap item complete?** Yes. `PROJECT_ROADMAP.md`'s Phase 2 command list — `CreateLeadCommand`, `ScheduleInspectionCommand`, `CompleteInspectionCommand`, `CreateAngebotCommand`, `AddAngebotSectionCommand`, `AddAngebotItemCommand`, `SubmitAngebotForReviewCommand`, `RequestAngebotChangesCommand`, `ApproveAngebotCommand` — all nine are implemented, tested, and committed (§5.4). `CatalogItem`'s Application layer, while not itself on that list, was a necessary and justified prerequisite for `AddAngebotItemCommand` and is also complete.

**2. Every deferred item explicitly documented with a reason?** Yes — cross-checked against §7 above and `NEXT_STEPS.md` §2:
- `SaveAngebotItemAsCatalogItemCommand` — out of scope, `ARCHITECTURE_DECISIONS.md` D39 (roadmap-scope check + premature-lookup-capability reasoning).
- `IFileStorage.GetAsync`/`DeleteAsync` — no current command needs them (`CLAUDE.md` §4).
- `Angebot.Send()`/`RecordCustomerApproval()`/`RecordCustomerRejection()` Application commands — deferred to Phase 6, depend on `ITokenLinkService`.
- `AngebotItem` update/remove methods — open question, not a rule, `ARCHITECTURE_DECISIONS.md` D12.
- HTTP status-code mapping for Domain exceptions — deferred to Phase 4.
- `INumberGeneratorService`'s atomic-transaction guarantee — unverified, flagged as highest-risk, to be tested in Phase 3.

None of these are silent gaps; each has a named reason and a named future trigger for revisiting.

**3. Are `PROJECT_STATE.md`, `NEXT_STEPS.md`, and `PHASE2_PROGRESS.md` internally consistent?** Yes, verified by cross-reading all three just now: all three agree Phase 2's roadmap scope (§5.4's fifteen slices) is complete, all three agree `SaveAngebotItemAsCatalogItemCommand` is deferred (not "the next slice"), and all three point to the same `ARCHITECTURE_DECISIONS.md` D39 for the reasoning. `PHASE2_PROGRESS.md` gained its own closing "Phase 2 Scope Correction & Closeout" section recording the same decision in slice-log form.

**4. Final test count?** **297 tests, 0 failing** — 153 `RenoTrack.Domain.Tests` + 144 `RenoTrack.Application.Tests` (`RenoTrack.Api.Tests` still empty, Phase 4 not started).

**5. Build clean?** **Yes — 0 Warnings, 0 Errors** (`TreatWarningsAsErrors` solution-wide, `CLAUDE.md` §14).

**6. Recommended PR title and commit range:**
- **Title:** `Phase 2: Application layer — Lead/Inspection/Angebot commands, queries, and guards` (matches `PROJECT_ROADMAP.md`'s own pre-named PR title for this phase, line 92 — no reason to deviate).
- **Commit range:** `main..feature/phase-2-application-layer`, starting at `ef9bc27` (Slice 1, `CreateLeadCommand`) — 15 vertical-slice commits plus a small number of documentation-only commits (mid-phase handoff docs, closeout docs, and closeout sanity-review corrections). Let `git log main..feature/phase-2-application-layer` at PR-open time be the source of truth for the exact count — it was already drifting across this very closeout review as fix commits landed, which is itself the reason not to hardcode it in prose.
- **PR description should note explicitly:** `CatalogItem`'s Application layer was an in-scope, justified insertion (needed by `AddAngebotItemCommand`); `SaveAngebotItemAsCatalogItemCommand` was reviewed and confirmed out of scope (D39), not overlooked.

---

## 11. Phase 3 Closeout Review

Performed 2026-07-30, immediately after Slice 15 (Identity), before opening a PR. Every finding below was checked directly (build/test run, migration CLI, file inspection), not assumed from memory. **§11.7 below records what happened after this review** — the code review's Should-Fix fixes, the CI environmental fix, the `IdentityRoleSeeder` redesign, and the actual merge — since none of that had happened yet when §11.1–§11.6 were written.

### 11.1 Documentation Audit

- **`PROJECT_STATE.md`/`NEXT_STEPS.md`/`PHASE3_PROGRESS.md`** cross-checked for consistency: all three agree all 15 slices are done, all three cite the same decision numbers (D40–D54) for the same facts, none references a "next slice" that's already been built.
- **`ARCHITECTURE_DECISIONS.md`**: D40 through D54 all present, in order, no gaps (`grep` confirms 15 consecutive headers). Each of D49/D51/D53 (Infrastructure-only placement) and D50/D54 (best-effort/race-tolerant behavior) explicitly references its precedent rather than re-deriving the reasoning from scratch.
- **`ERD.md`** corrected three times during Phase 3 (D41 — computed properties; D52 — `NumberSequences`' transaction-boundary wording; D53 — `USER`/`ROLE` real Identity schema) — each correction made in the same commit as the code it describes, per `CLAUDE.md` §15's documentation-first discipline, not batched up for this closeout.
- **`Architecture.md`** §8 corrected (D52) to describe the actual atomic-statement number-generation design rather than literal same-transaction wording that the already-built handler ordering made impossible.
- **`CLAUDE.md`** §13 remains correct from its Slice 1 correction (D42 — `LocalDiskFileStorage` is Phase 4's); no further correction needed during Slices 2–15.
- **No stale cross-references found** — spot-checked every `ARCHITECTURE_DECISIONS.md` reference added in Slices 10–15 against the actual decision numbers; all resolve correctly.

### 11.2 Architecture Decision Audit

15 decisions recorded in Phase 3 (D40–D54), grouped by theme:

| Theme | Decisions |
|---|---|
| Test infrastructure / migration process | D40 (new test project), D45/D46 (schema-review + migration-review catching two real bugs), D47 (design-time factory) |
| Documentation corrections (ERD/CLAUDE.md corrected to match confirmed reality) | D41, D42 |
| EF Core mapping techniques | D43 (backing-field navigation) |
| Deferred-until-Identity FKs | D44 (deferred), resolved in Slice 15 |
| `IUnitOfWork` scope | D48 (confirmed thin) |
| Infrastructure-only persistence models (forced or chosen) | D49 (`AuditLog`, judgment call), D51 (`NumberSequence`, judgment call), D53 (`ApplicationUser`, forced by D1) |
| Best-effort / race-tolerant behavior patterns | D50 (audit), D52 (number generation), D54 (role seeding) — the same "catch, re-verify, treat as benign" shape reused three times for three genuinely different problems, not copy-pasted blindly each time |
| DI/composition choices | D54 (`AddIdentityCore` vs `AddIdentity`) |

Every decision that changed already-written documentation (D41, D42, D52, D53) did so in the same commit as the code change — verified by checking each commit's diff includes both.

### 11.3 Migration Audit

Four migrations, applied in this order (verified via `dotnet ef migrations list`, all currently `(Pending)` — none applied to any shared/persistent database, consistent with every prior status note in this file):

1. `InitialCreate` (Slice 1–2) — the 8 core business tables.
2. `AddAuditLog` (Slice 10) — `AuditLogs`, no FK (deliberately, D50's "no cross-entity linkage").
3. `AddNumberSequence` (Slice 11) — `NumberSequences`, no FK.
4. `AddIdentity` (Slice 15) — 7 `AspNetX` tables, plus 5 retroactive FKs on `Leads`/`Inspections`/`Angebote`(×2)/`AngebotReviewComments`.

**`dotnet ef migrations has-pending-model-changes` → "No changes have been made to the model since the last migration."** — confirmed directly, not assumed: the current C# model and the migration history are in sync. Every migration was manually reviewed at the time it was generated (Slice 2 caught two real bugs this way — D45/D46 — proving the review step itself has caught real issues, not just theoretical ones).

### 11.4 DI Audit

`AddInfrastructure()` registers all 11 Infrastructure-implemented Application interfaces — `ILeadRepository`, `IInspectionRepository`, `IAngebotRepository`, `IAngebotReviewCommentRepository`, `ICatalogItemRepository`, `ICatalogItemQueries`, `IUnitOfWork`, `IAuditService`, `INumberGeneratorService`, `IFileStorage`, `IEmailSender` — every one Scoped, verified by direct comparison against every `public interface I...` declared in `Common/Interfaces/` and `CatalogItems/ICatalogItemQueries.cs` (12 found; 11 registered; the 12th, `IOwnershipValidator`, correctly excluded per CLAUDE.md §9 — its implementation lives in `RenoTrack.Application`, not here). `RenoTrackDbContext` registered via `AddDbContext` (Scoped default); `AddIdentityCore<ApplicationUser>().AddRoles<IdentityRole<int>>().AddEntityFrameworkStores<RenoTrackDbContext>()` added alongside with no new composition root. `DependencyInjectionTests` proves this container actually builds with `ValidateOnBuild`/`ValidateScopes` enabled (would fail if any Singleton captured the Scoped `DbContext`) and resolves every registration inside a real scope.

### 11.5 Test Summary

**`dotnet build RenoTrack.slnx` → 0 Warnings, 0 Errors.** **`dotnet test RenoTrack.slnx` → 371 tests passing, 0 failing:**

| Project | Tests |
|---|---|
| `RenoTrack.Domain.Tests` | 153 |
| `RenoTrack.Application.Tests` | 144 |
| `RenoTrack.Infrastructure.Tests` | 74 |
| `RenoTrack.Api.Tests` | 0 (Phase 4 not started) |
| **Total** | **371** |

`RenoTrack.Infrastructure.Tests`' 74 break down as: 15 Slice-1 persistence tests, 5 migration/schema tests (Slice 2), 3 `UnitOfWork` tests, 4 `LeadRepository`, 5 `InspectionRepository`, 9 `AngebotRepository`, 3 `AngebotReviewCommentRepository`, 5 `CatalogItemRepository`, 3 `CatalogItemQueries`, 4 `AuditService`, 4 `NumberGeneratorService` (including the 50-parallel-caller concurrency proof), 1 `PlaceholderFileStorage`, 3 `LoggingNoOpEmailSender`, 4 `DependencyInjection`, 4 `Identity` (including the 10-concurrent-instance role-seeding race proof) — plus the net effect of Slice 15's real-FK retrofit, which required fixing (not just adding) 19 previously-passing tests across 7 files. Every test class runs against real SQL Server LocalDB except the four classes with genuinely no database concern (`PlaceholderFileStorageTests`, `LoggingNoOpEmailSenderTests`, `DependencyInjectionTests`'s container-build check, and the password-hasher sanity check) — the standing decision (D40) that `RenoTrack.Infrastructure.Tests` never uses the EF Core InMemory provider held for all 15 slices.

### 11.6 Merge Readiness Report

- **Branch:** `feature/phase-3-infrastructure-efcore`, 17 commits ahead of `main`, working tree clean, `origin/main` and local `main` match exactly (`git fetch` confirmed no drift) — safe to open a PR against current `main`.
- **Build/test:** clean, as above.
- **Scope:** every item in Phase 3's approved 15-slice dependency map is done — no partial slices, no "configure this later" left anywhere.
- **Known, deliberate deferrals carried past this phase (not gaps):** real `LocalDiskFileStorage` (Phase 4, D42); real SMTP `IEmailSender` (Phase 9, `CLAUDE.md` §11); `AddApplication()` DI extension for `IOwnershipValidator`/validators/command handlers (Phase 4, since `RenoTrack.Api` has no controllers yet to need them); HTTP status-code mapping for Domain exceptions (Phase 4); authentication/JWT issuance (Phase 4, Architecture.md §7.1) — Slice 15 deliberately stopped at storage.
- **Recommended PR title:** `Phase 3: Infrastructure layer — EF Core persistence, repositories, and Identity storage` (matches the `Phase N: <layer> — <one-line scope>` pattern Phase 2's PR title established).
- **Recommended commit range:** `main..feature/phase-3-infrastructure-efcore`, `1edccae` (Slice 1) through `b6d4d48` (Slice 15) — 15 feature commits, one docs-sync commit (`fca7eb8`, mid-phase).
- **PR description should note explicitly:** the retroactive-FK test breakage in Slice 15 (19 tests, expected and fixed, not a late-discovered bug); the three narrow, explicitly-scoped exceptions to "EF Core only" (raw SQL in `NumberGeneratorService`, D52) and "no custom auth cookies" (`AddIdentityCore`, D54); that `INumberGeneratorService`'s concurrency guarantee (the single highest-risk item flagged since Phase 2, D34) is now proven, not just implemented.
- **Verdict at the time this section was written: ready to open as a PR**, pending the user's own final read-through and explicit go-ahead to push/open. (Superseded — see §11.7: additional work happened between opening the PR and merging it.)

### 11.7 What Happened Between This Review and the Actual Merge

This section records everything that happened *after* §11.1–§11.6 were written — a separate code-review pass, an environmental CI fix, and a real bug found and fixed with a genuine design change — none of which existed yet when the verdict above was recorded.

**Code review (lead-reviewer pass, role-reversed: reviewer only, no implementation until findings were presented):** three Should-Fix findings, no Must-Fix findings:
1. `HANDOFF_PROMPT.md` described the PR as "not yet opened" — stale by the time of review.
2. `tests/RenoTrack.Infrastructure.Tests.csproj` had no explicit `<ProjectReference>` to `RenoTrack.Application` — it compiled only via implicit transitive resolution through `RenoTrack.Infrastructure`, which this project's own layering discipline treats as fragile (explicit references only, `CLAUDE.md` §1).
3. `tests/RenoTrack.Infrastructure.Tests/Identity/IdentityTestServices.cs` duplicated `AddInfrastructure()`'s DI registrations by hand instead of calling the real extension method — a maintenance hazard (two places to keep in sync).

All three fixed in commit `c085058`, followed by a full rebuild/retest/`has-pending-model-changes` re-verification before pushing.

**CI environmental failure, fixed without touching tests or replacing LocalDB (D56):** the first CI run failed because the single Linux job couldn't run `RenoTrack.Infrastructure.Tests` (LocalDB is Windows-only, D40). `.github/workflows/ci.yml` was split into `build-and-test` (`ubuntu-latest`) and `infrastructure-tests` (`windows-latest`, `needs: build-and-test`, starts `sqllocaldb start MSSQLLocalDB`). Verified via the GitHub Actions API: both jobs green.

**A real, previously-undetected concurrency bug found and fixed with a genuine design change (D55), not a patch:** re-running `IdentityRoleSeederTests`'s concurrency test repeatedly during local Release-config verification (not something the original review or a single CI run would have caught) surfaced a ~66% failure rate, caused by `RoleManager`/`DbContext` tracking state from a failed role-seed attempt bleeding into the next role's `SaveChangesAsync()` call. Rather than patch around it (a `DbContext` parameter, or reflection into `RoleManager.Store`), the design was reworked: `IdentityRoleSeeder` became a dedicated `AddScoped` DI service with `IServiceScopeFactory` injected via its constructor, creating one fresh `IServiceScope` per role internally, keeping the public `SeedRolesAsync()` parameterless. Verified empirically: 32 consecutive runs (22 Debug, 10 Release) all passed after the fix, versus the prior ~2-in-3 failure rate. Full alternatives-considered record in `ARCHITECTURE_DECISIONS.md` D55.

**Final push and merge:** the Should-Fix fixes, the CI split, and the `IdentityRoleSeeder` fix were pushed together (`f5d3108`, once everything was consistently green), the PR was marked ready for review, and **PR #6 was merged into `main` via merge commit `85df430`** on 2026-07-31. `feature/phase-3-infrastructure-efcore` remains on the remote (merged, not deleted) but is no longer the active branch.

**Post-merge verification on `main` itself** (not just on the feature branch before merge): `dotnet build RenoTrack.slnx` → 0 Warnings, 0 Errors; `dotnet test RenoTrack.slnx` → 371 passing, 0 failing (153 Domain + 144 Application + 74 Infrastructure); `dotnet ef migrations has-pending-model-changes` → no pending changes. All three checked directly against the merged `main`, not carried over from the pre-merge branch state.

**Final verdict: Phase 3 is done. `main` is green, clean, and ready for Phase 4 to begin.**

---

## 12. Phase 4 Closeout Review

Phase 4 went through **two separate review passes** after its eleventh slice, and they are easy to confuse because both numbered their findings `B1`, `B2`, … They are recorded separately here because the second pass changed production authentication code, while the first did not.

### 12.1 Pass one — internal closeout review (`5371fe9`, "docs/test: close Phase 4 review findings")

**No Must-Fix findings. Six Should-Fix findings, all closed.** The only `src/` change was a doc comment; no production behaviour changed.

| # | Finding | Resolution |
|---|---|---|
| B1 | The Slice 8 Admin role-gate test asserted only a status code, so it could not tell which layer produced the 403 — meaning the action's `[Authorize(Roles = Inspector)]` was pinned by no test at all | Asserts an empty body (role-gate rejections carry none; a `ForbiddenException` yields ProblemDetails) and renamed to say so, matching the pattern Slices 9 and 10 already used. Verified adversarially: removing the action's role requirement made it fail with a ProblemDetails body, then the attribute was restored byte-identically |
| B2 | `HANDOFF_PROMPT.md` still described 8 of 11 slices and "YOUR FIRST TASK: SLICE 9", while `NEXT_STEPS.md` §6 calls it the canonical starting point | Rewritten for 11/11 slices; `NEXT_STEPS.md` §6 reconciled, including removing a reference to `AGENTS.md`, which no longer exists |
| B3 | `README.md` said Phase 4 "is next", and Getting Started listed only build/test — a fresh clone running the API failed with no guidance, sharper after Slice 11 since an empty development database now also needs `Database:Mode=Migrate` | Status corrected; a Configuration section added covering all six settings, distinguishing tracked defaults, required values, secrets, the Development `Migrate` bootstrap, and Production's `Verify`-plus-separate-migrations path. States explicitly that no user account is created in any environment and that OQ-1 remains open |
| B4 | Two `RenoTrackApiFactory` comments still described `Program.cs` as seeding Identity roles at startup | Reworded for the Slice 11 path. D58 unchanged — the fixture still owns its database lifetime |
| B5 | D50 was accurate, but the *consequence* — that `AuditService.LogAsync` calls `SaveChangesAsync` on the same scoped `DbContext` — was recorded only in `NEXT_STEPS.md` §5a, not where the code is read | The class now documents it directly: intended usage is after the primary business commit, and unrelated tracked changes pending at that moment will be flushed too. Best-effort semantics unchanged; no redesign |
| B6 | `PROJECT_STATE.md` "Last updated" stale | Corrected |

State after this pass: **549 tests passing** (153 / 165 / 101 / 130).

### 12.2 Pass two — PR review findings (`e908c7d`, "fix(auth): close PR review findings B1-B4")

This pass **did** change production code, all of it authentication.

**B1 — refresh-token rotation could be raced. This is the most consequential finding of Phase 4.** `RevokedAt` is now an **EF concurrency token**, so the database arbitrates "a token transitions from active to revoked exactly once". The losing `UPDATE` matches zero rows and raises `DbUpdateConcurrencyException`; because EF wraps `SaveChanges` in one transaction, the loser's replacement `INSERT` rolls back with it — **revocation and its successor are always committed together**.

**The race was not theoretical, and the PR review had under-stated it as a narrow window.** With the protection removed, **all 8 concurrent refreshes of one token succeeded**, producing 8 live chains from a single token and bypassing reuse detection entirely — reproduced **3 of 3 runs**.

A loser is deliberately **not** treated as reuse: it is a legitimate concurrent request, not a replay, and revoking the chain there would let a client's double-submit log itself out. It returns the same 401 as every other refresh failure, so unknown / revoked / raced stay indistinguishable. Its tracked entities are detached, since the request-scoped `DbContext` is shared and a failed `INSERT` left in `Added` could be committed by a later `SaveChangesAsync` — the Slice 9 hazard.

**No migration was required:** a concurrency token on a non-`rowversion` column is model metadata only, confirmed by `has-pending-model-changes`.

**B1 follow-on, found by the new test rather than by inspection.** Making `RevokedAt` a concurrency token meant `RevokeAllForUserAsync`'s load-mutate-save could throw `DbUpdateConcurrencyException` when a concurrent request revoked the same rows — surfacing as an **unmapped 500** and rolling back the whole batch. Replaced with a set-based `ExecuteUpdateAsync`, which states the intent exactly, is atomic at the database, and bypasses the change tracker. Measured: the old implementation failed **2 of 6** full-suite runs; the replacement passed **6 of 6**.

**B2** — login and refresh 401s were a bare JSON string, the one place the API did not honour its own RFC 7807 contract. Now `ProblemDetails` via `ControllerBase.Problem`, verified to flow through `CustomizeProblemDetails` so `traceId` is present. Status, message text and non-enumeration behaviour unchanged.

**B3** — the no-role Lead test was proving the class-level role gate, not the fail-secure helper it was named for; the helper's final refusal is unreachable through HTTP while the attribute stands. Renamed and documented honestly, and its one HTTP-reachable rule — **narrower role wins for a dual-role account** — is now pinned by a real test using a newly seeded dual-role user.

**B4** — real framework behaviour was observed before anything was changed: omitting the multipart file part yields **400, not 500**, because implicit-required binding rejects it before the action. Production code unchanged; the test was retained to pin it.

**Adversarial verification, each observed then restored byte-identically:**

| Broken implementation | Observed failure |
|---|---|
| Concurrency token removed | 8 of 8 rotations succeeded (3/3 runs) |
| Set-based revoke reverted | 500 in the distribution (2 of 6 runs) |
| Role-check order reversed | A dual-role account saw other inspectors' Leads |

### 12.3 Merge and post-merge verification

**PR #8 was merged into `main` via merge commit `e1a4d9e`** ("Phase 4: API — JWT auth, Lead & Inspection endpoints with role-scoped access"). `feature/phase-4-api-auth-leads-inspections` remains on the remote, merged, with its local copy deleted — the same treatment the Phase 2 and Phase 3 branches received.

**Verified directly on merged `main`, not carried over from the branch:** `dotnet build RenoTrack.slnx` → 0 Warnings, 0 Errors; `dotnet test RenoTrack.slnx` → **553 passing, 0 failing** (153 Domain + 165 Application + 101 Infrastructure + 134 Api); `dotnet ef migrations has-pending-model-changes` → no changes; five migrations, none regenerated, squashed, renamed, or edited by Phase 4 beyond adding `AddRefreshTokens`.

**Final verdict: Phase 4 is done. `main` is green, clean, and ready for Phase 5 to begin.**
