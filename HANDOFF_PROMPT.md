# HANDOFF_PROMPT.md

Copy everything in the code block below into the first message of a brand-new conversation.

**Last updated: 2026-12-08, after Slice 3's merge (PR #44, `8f70526`).** It describes `main` at
that merge. A later documentation-only merge may sit on top of it; verify origin/main before relying
on anything below. Keep this file current whenever a phase or slice is merged — it is the one file a
fresh session is pointed at first.

---

```
You are continuing work on RenoTrack — a renovation company's system: an admin/inspector dashboard,
a customer token-link portal, a public marketing website, and the API behind all three. This is an
existing, actively-developed project, not a fresh start. A prior conversation ended deliberately and
persisted everything into the repository, so you depend on the files, not on any chat history.

IF THIS TEXT WAS PASTED INTO THE CHAT, COMPARE IT WITH HANDOFF_PROMPT.md ON origin/main FIRST. If they
disagree, the repository wins — a stale local copy of this file has been pasted before, and it
pointed a session at work that was already finished. Say so to the user before doing anything.

READ FIRST, IN THIS ORDER, AND READ THEM IN FULL:
1. CLAUDE.md — the binding engineering rules (§1–§26). Every rule is settled unless the user
   reopens it with new evidence.
2. PROJECT_STATE.md — where the project actually stands, newest entry first.
3. NEXT_STEPS.md — known gaps and requirements that exist in the documents but are not built.
   §8 is the current list of candidate slices and recorded findings.
4. ARCHITECTURE_DECISIONS.md — D1–D121 (D121 on the Slice 5 branch until it merges). Read at least D100 onwards.
5. PROJECT_ROADMAP.md — the phase map and what remains.

CURRENT STATE AT A GLANCE — verify every line yourself; the repository is authoritative.

- origin/main: 4e974ea4e4f80fd7bff0eab451c5ad408dc6d262 — PR #46 (CI hardening), a true merge commit
  on top of 80b7ea4 (PR #45, Slice 4, D120). Its second parent is 357e030 (the PR head). A later documentation-only merge may sit on top. VERIFY origin/main yourself.
- PRs #28 (Phase 13 parked), #29 (Slice 7), #30 (Phase 14 Slice 1), #31, #33 and #35 (handoffs),
  #32 (Phase 14 Slice 2), #34 (Phase 14 Slice 2b), #36 (Phase 14 Slice 3a), #37 (Phase 14
  Slice 3b), #38 (documentation reconciliation), #40 (D116, Pkcs security pin) and #39 (finding A,
  D115) are MERGED, in that order for the last three: #38, then #40, then #39. #41 (documentation),
  #42 (Slice 1, D117), #43 (Slice 2, D118), #44 (Slice 3, D119), #45 (Slice 4, D120) and #46 (CI
  hardening) followed.
- Build: 0 Warnings, 0 Errors (TreatWarningsAsErrors solution-wide).
- CI on main's merge commit 4e974ea: run 48160201978, all five jobs green. Test counts, measured for
  Slice 4 (run 48065966875) — 3,895 passing, 0 failing: Domain 513 · Application 710 ·
  Infrastructure 533 (LocalDB) · Api 735 (LocalDB) · AccountProvisioning 36 (LocalDB) ·
  Website 1,321 · MediaPrep 20 · Documents 27. Dashboard: 205 specs. Re-run everything yourself
  before relying on it.
- Browser QA of finding A: 13/13 cases PASS in GitHub Actions run 46440689002 (windows-latest,
  real API + Dashboard + Chrome + LocalDB), from the temporary, never-merged branch
  qa/finding-a-browser. See 8.
- Migrations: 18 on main (#18 AddLeadDisqualification, D120). The Slice 5 branch adds #19, which is
  empty on purpose (D121).
- SLICE 1, PRODUCTION USER MANAGEMENT (D117, resolves SRS OQ-1): MERGED (PR #42) and
  verified. Before the merge, on the temporary branch qa/slice-1-user-management (run 47951100787):
  29/29 mutations killed, browser QA 13/13, no model drift. The permanent ci.yml now also lints,
  tests and builds the Dashboard (job `dashboard`).
- SLICE 2, WEBSITE -> LEAD INTAKE (D118): MERGED (PR #43) and verified. The company's real website is
  not connected yet; LEAD_INTAKE_INTEGRATION.md is the guide for its developer.
- SLICE 3, PRODUCTION RUNTIME PACKAGE (D119): MERGED (PR #44) and verified. Installing and operating:
  RUNBOOK.md. Open items: NEXT_STEPS.md §8i.
- SLICE 4, LEAD DISQUALIFICATION (D120): MERGED (PR #45) and verified. Open items: NEXT_STEPS.md §8j.
- SLICE 5, MOVE AN INSPECTION APPOINTMENT (D121): implemented on
  feature/slice-5-move-inspection-appointment, not merged and not yet verified in CI. See
  PROJECT_STATE.md's top entry. The second visit is NOT part of it: NEXT_STEPS.md §8k.

PHASES: 0–12 complete and merged. Phase 13 (public website) is PARKED BY DECISION after Slices
5a/5v/5h — see below. Phase 14 (PDF): Slices 1, 2, 2b, 3a and 3b are COMPLETE and MERGED, which
completes the INVOICE side of the phase. Angebot archiving is NOT part of it: it belongs to finding
B's design. FINDING A (ADMIN EDITING, D115) IS COMPLETE, VERIFIED AND MERGED (PR #39) — see 8 —
and is no longer a candidate for next work. D116 (a security pin) is merged too — see 9. NOTHING
ELSE HAS STARTED — not B, not the time-policy slice, not anything else in NEXT_STEPS.md §8.

PHASE 14 SLICES 3a AND 3b ARE CLOSED. Do not re-review them: their designs, implementations, tests,
QA, mutations and documents were all reviewed and approved before merge (D113 and D114 are the
records). Start from the next design-first decision instead.

WHAT EARLIER SESSIONS DID, AND WHY

1. Phase 13 was PARKED BY DECISION (PR #28), not abandoned and not failing. The Product Owner's
   call: finish RenoTrack itself to 100% first, then approach a company about its public website.
   Parked: marketing pages, projects, about, FAQ, contact form, discoverability, legal content.
   What exists is a site TEMPLATE driven by the content pack (D100/D102) — resuming means supplying
   a pack, not writing code for a company. See PHASE13_PROGRESS.md §0.
   Still open there: the real-media QA (S5-13) and the byte-budget freeze (S5-11), both needing the
   owner's approvals; and the owner-approved reversed logo (V-5), without which the header and
   footer correctly show the company name alone.

2. Slice 7 came OUT of that parking deliberately and was merged (PR #29, D109), because it is a
   product boundary rather than website work: POST /api/v1/leads is how a Lead reaches RenoTrack
   from ANY website. It added its own rate limit (5 per 10 minutes), maximum lengths read from
   Lead's own constants by validator, Domain and EF alike, and an anonymous reply of 201 with no
   body and no Location (Q17 resolved).

3. Phase 14 Slice 1 was merged (PR #30, D110): MigraDoc/PDFsharp (MIT) composing a document model
   rather than HTML→PDF, an embedded Liberation Sans with its own font resolver, IPdfGenerator taking
   a pre-formatted document model and returning bytes, CompanyLegalIdentity configuration that is
   never invented and refuses generation naming every missing key, and the Angebot document.

4. Phase 14 Slice 2 — THE INVOICE DOCUMENT (D111) — was merged (PR #32) and verified in CI. These
   decisions were approved by the Product Owner before implementation and must not be silently
   reopened:
   - THE INVOICE CALCULATES ITS OWN VAT FROM THE ORIGINATING ANGEBOT'S RATE MIX. Invoice.Create takes
     the Admin's gross and the rate mix and stores ONE InvoiceVatLine PER VAT RATE; net and VAT are
     the lines' sums. NO caller — handler, API request, Dashboard — may send a net amount, a VAT
     amount, a rate or a line. "One VAT rate per invoice" was considered and REJECTED: it would have
     broken FR-8.2 and BR-6 for every mixed-rate Angebot.
   - An InvoiceVatLine is a calculated result, NOT an invoice line. InvoiceLine stays deferred.
     One line per rate is enforced twice: a Domain guard and a unique (InvoiceId, Rate) index.
   - GROSSAMOUNT REMAINS THE ADMIN'S INPUT (FR-8.1's instalments). The Admin decides how much an
     invoice bills; the Invoice decides how it splits.
   - DESCRIPTION REQUIRED, MAX 500 after trimming — one constant (Invoice.MaxDescriptionLength) for
     validator, Domain and schema; no default text. OPTIONAL SERVICE DATE OR PERIOD, printed only
     when given, never assumed. NO QUANTITY FIELD — nothing claims the description satisfies §14
     UStG's "Menge und Art"; that is the legal reviewer's question (Q20).
   - AN ISSUED INVOICE IS IMMUTABLE. A correction is VOID AND REISSUE; the voided number is kept
     (BR-9). There is no invoice edit.
   - THE INVOICE DATE AND NUMBER YEAR COME FROM ONE SERVER INSTANT READ IN EUROPE/BERLIN (D111
     Part 6): TimeProvider is read once, after every guard (D66's order unchanged), the number year
     comes from InvoiceCalendar.YearOf, and the same instant is passed to Invoice.Create as issuedAt —
     never a request field. The stored value stays the UTC instant; no migration. The zone is
     resolved at startup; a host without time-zone data refuses to start (deployment prerequisite).
     THIS COVERS THE INVOICE ONLY. The Angebot number year, overdue/receivables "today", date
     serialisation and every other UTC date are STILL UTC and are FUTURE WORK (NEXT_STEPS.md §8e).
     Do not change them in passing.
   - PDF RENDERING IS PREPARED, NOT WIRED: InvoiceDocument, InvoiceDocumentFactory and
     IPdfGenerator.RenderInvoice exist with no production caller, deliberately. Slice 3 wires them.
     (Historical: Slice 3a has since wired them — the send handler renders and archives; see 6.)
     The factory refuses an invoice with no description, no VAT lines (historical rows) or a
     customer without an address — it never invents or recomputes anything.
   - CUSTOMER ADDRESS CORRECTION IS OUTSIDE SLICE 2 (it is 2b, below).

5. Phase 14 Slice 2b — CUSTOMER ADDRESS CORRECTION (D112, SRS FR-7.5) — merged (PR #34) and
   verified in CI. Approved before implementation; do not reopen silently:
   - Customer.CorrectAddress(string) is the aggregate's ONLY mutator: required, trimmed, at most
     Customer.MaxAddressLength = 500 (the Customer's OWN constant, not an alias of Lead's; a test
     pins Lead.MaxAddressLength <= Customer.MaxAddressLength), never cleared.
   - ADMIN ONLY, role-based, no ownership check: GET /api/v1/customers/{id} and
     PUT /api/v1/customers/{id}/address. CustomerDto is exactly id, leadId, name, address — NO email
     or phone. The address is NOT on ProjectDetailDto, which every Inspector may read.
   - Audited as CustomerAddressCorrected after the save, with no address in the details.
   - NOT built: name/email/phone correction, clearing, structured addresses, normalisation, a
     Customers list or search, Lead <-> Customer propagation, any Invoice change, any PDF wiring,
     a migration, a concurrency token, a notification.
   - The invoice document reads the Customer at render time, so a correction needs no Invoice
     change. Slice 3 must decide what an archived PDF freezes (the address as sent).
   - CARRIED FORWARD, NOT FIXED: the API suite cannot detect a handler that omits its own
     SaveChangesAsync while it audits afterwards — AuditService saves on the request's shared
     DbContext and flushes the pending change. A pre-existing hazard (NEXT_STEPS.md §5a, §8f); only
     the Application tests catch it. Also in §8f: customer name/email/phone correction, and the D109
     length gap on PUT /api/v1/leads/{id}.

6. Phase 14 Slice 3a — THE ARCHIVED INVOICE PDF (D113, BR-15) — merged (PR #36). Slice 3 was SPLIT by
   decision: 3a (archive + Admin download + email attachment) is done; 3b is the customer side.
   Approved before implementation; do not reopen silently:
   - THE ARCHIVED PDF IS THE ISSUED INVOICE. Rendered ONCE at Draft → Sent, served byte for byte to
     the Admin and attached to the email; a retry reads the archive. NEVER regenerated — not after
     Paid or Void, not after an address correction, not to repair a missing file. Never deleted.
     Invoices sent before 3a have no archive and are never given one (no backfill).
   - Invoice.DocumentFileUrl, set only by Invoice.Send(documentFileUrl). Key
     invoices/{invoiceId}/{guid}.pdf, computed before any I/O; never in a DTO, response or log.
     IFileStorage gained OpenReadAsync; writes are create-only. Migration #15.
   - Order: key → Invoice.Send(key) → assemble → render → write file → ONE SaveChangesAsync
     (Invoice + token link, with CancellationToken.None) → audit → email with the same bytes.
     ONLY a ConflictException (a lost race, provably rolled back) removes the file; any other commit
     failure KEEPS it, because the row may have committed — an orphan is accepted, a deleted issued
     invoice is not. A crash between write and commit also leaves an accepted orphan.
   - Invoices.Status IS A CONCURRENCY TOKEN: a losing concurrent send is a 409 and its PDF is
     removed; Send/Paid/Void races are 409 too (accepted).
   - 409 for missing BUSINESS data (customer address, description, VAT lines); 500 with no detail
     for missing CompanyLegalIdentity (DocumentConfigurationException) or any rendering fault
     (DocumentRenderingException). Both derive directly from Exception — never "fix" that.
   - GET /api/v1/invoices/{id}/document: ADMIN ONLY (Inspector empty 403 — the PDF prints the
     customer's address, D112), any status with a document, no-store, nosniff, not audited.
   - Dashboard: Admin "PDF" button (hasDocument); a refused send closes its dialog.
   - (Historical: the emailed /invoice/{token} link pointed at a page that did not exist until 3b.
     3b built it; see 7.)
   - For the legal reviewer (Q20), unchanged: the printed date is the CREATION date, while the
     document is issued at SEND.

7. Phase 14 Slice 3b — THE CUSTOMER'S INVOICE PAGE AND PDF (D114) — merged (PR #37) and verified
   in CI. Approved before implementation; do not reopen silently:
   - The emailed /invoice/{token} link resolves to a server-rendered, read-only German page:
     - Open shows the amounts and the due date.
     - Paid shows a banner and no due date.
     - Void shows a cancelled banner, no due date, and "Das PDF zeigt die Rechnung so, wie sie
       ausgestellt wurde."
     - An invoice with no archive shows "Ein PDF dieser Rechnung ist hier nicht verfügbar."
     - 404, 410 and 503 have their own pages. The expired page promises NO new link, because
       invoice links cannot be re-issued.
   - GET /api/v1/public/invoices/{token}/document serves THE ARCHIVE, byte for byte, for ANY
     status including Void. It never renders and never consumes the link. Its handler holds no
     IPdfGenerator and no IUnitOfWork (reflection-pinned). 404 and 410 are the read's; 409 means no
     archive; a missing file is a 500 with no detail. It is in the read's rate-limit bucket.
   - /invoice/{token}/pdf is a Website Razor Page that BUFFERS the response, checks
     application/pdf, the %PDF- signature and 10 MiB, re-sanitises the file name, and turns every
     failure into its own German page.
   - PublicInvoiceDto gained documentAvailable (boolean) ONLY. No key, path or internal id leaves
     the server.
   - The public read's 404s name no internal id. The Invoice lookup was the approved fix; the
     Project and Customer lookups in the same handler were a small hardening addition, approved
     afterwards. It extends to NO other endpoint.
   - Both Website typed clients are registered through PublicApiClientRegistration, which always
     applies RemoveAllLoggers(). TokenExposure and both marketing guards cover /invoice/.
   - ACCEPTED, DOCUMENTED: whoever holds a valid link can download the PDF, including the
     customer's address printed on it (bearer-link model). no-store does NOT remove the token URL
     from browser history or a download list.
   - RECORDED, NOT FIXED (NEXT_STEPS.md §8h): two pre-existing customer.css accessibility defects
     shared with the Angebot page. At 200% text on 375 px the summary total row overflows, and the
     dark-mode primary button is 2.29:1.

8. Finding A — ADMIN EDITING OF AN INSPECTOR-OWNED ANGEBOT (D115) — merged (PR #39, merge commit
   d8bdee1) and verified: CI green on the PR and on main, and Browser QA 13/13. Approved before
   implementation; do not reopen silently:
   - An Admin edits like the Inspector (sections, lines, Catalog picker) ONLY in Draft /
     ChangesRequested, under the unchanged edit lock. Nobody edits InReview or later;
     CustomerApproved stays immutable.
   - "Zur Korrektur zurückholen": Admin-only InReview → Draft, no comment, no email
     (POST /api/v1/angebote/{id}/return-for-correction, SRS FR-5.5). The Angebot must then be
     submitted and approved again; self-approval is allowed (no four-eyes rule).
   - An Admin may submit any Draft/ChangesRequested Angebot; no review email is sent for it (FR-9.2).
     Create, duplicate and save-as-Catalog stay Inspector-only. CreatedByInspectorId never changes.
   - Every Admin builder mutation is audited (AngebotEditedByAdmin), and so is A3
     (AngebotReturnedForCorrection). Inspector builder edits stay unaudited.
   - Angebot.Version (explicit counter, every public mutator increments it, EF concurrency token,
     migration #16) plus a REQUIRED expectedVersion on every content or review write: body for
     POST/PUT, query for DELETE, never If-Match. A stale one is a generic 409 naming nothing; the
     Dashboard re-reads after any 409. The handler-level freshness check is a recorded, narrow
     exception to CLAUDE.md §6.
   - The two hazards were REPRODUCED on main's model before the fix (stored totals drifting from the
     lines; an edit landing after approval) by AngebotConcurrencyTests on LocalDB.
   - ONE SANITISED 409: the nine versioned writes carry [GenericConflictResponse]. A stale version,
     an Angebot no longer editable and a lost race publish one fixed detail and the route template
     as instance — no id, no state. The Domain's own message is still logged. Sanitised at the API
     boundary, never by rewrapping in Application (CLAUDE.md §17).
   - BROWSER QA: COMPLETED, 13/13 PASS, in GitHub Actions run 46440689002 (2026-11-30). It ran on
     windows-latest against the real API (https profile, fresh LocalDB, all 16 migrations) and the
     real Dashboard (ng serve behind the unchanged proxy.conf.json), driven in installed Chrome by
     Playwright 1.65.1, which was installed in RUNNER_TEMP and is NOT a project dependency. Data was
     seeded only through the real API, behind seven startup gates.
     - Cases: Admin editing in Draft and ChangesRequested; Admin submit without a review email;
       InReview locked, with return for correction; self-approval; ApprovedInternally locked;
       Admin non-goals (UI, plus 403s); a stale write getting one generic 409 and a re-read;
       Inspector edit and submit with the email; no return for the Inspector; no access to another
       Inspector's Angebot; audit rows checked by SQL; DE/EN, keyboard focus and 375 px.
     - The Product Owner reviewed the screenshots visually and found no defect.
     - The harness lives only on the never-merged branch qa/finding-a-browser (a workflow and a
       Playwright script). Its artifacts expire on 2026-12-14. Keep the branch until deleted by
       decision.
     - Runs 46304380060 and 46439481810 were harness failures, NOT RUN for finding A: GitHub
       Actions ends a step's processes when the step finishes.
     - The artifact's mojibake (Windows PowerShell 5.1 encoding) is a harness-reporting defect,
       not a product one.
   - CI: PR #39's last head 165c1bd was green (run 46443941182), and main's merge commit d8bdee1 is
     green (run 46523688846). The earlier Smart App Control block concerned a previous environment
     and is superseded.
   - The 2026-10-23 QA database RenoTrack_AdminEditQA was on the previous machine's LocalDB, and
     this machine has no working LocalDB (see the environment notes).

9. D116 — System.Security.Cryptography.Pkcs PINNED TO 10.0.15 — merged (PR #40, merge commit
   1ee1809), a security fix rather than a suppression. GHSA-2fmv-rv2c-59x7 (moderate) and
   GHSA-846f-f764-76mx (high), published 2026-10-13, affect 10.0.0–10.0.12. Infrastructure
   resolved 10.0.0 transitively (MimeKit's floor wins over SqlClient's and PDFsharp's), and NU1902
   broke restore for every new CI run under TreatWarningsAsErrors.
   - One direct PackageReference in RenoTrack.Infrastructure.csproj fixes it. No other package
     changed and no warning was suppressed; D3's NU1903 exemption is unchanged.
   - When an upstream package later requires a newer Pkcs, NuGet raises NU1605, and the pin is
     raised or removed then.

THE NEXT TASK: CHOSEN BY THE PRODUCT OWNER, DESIGN REVIEW FIRST, IN A NEW CHAT, FRESH FROM THIS MAIN

No slice is approved as the next point. The candidates have NOT started and THEIR ORDER IS NOT
DECIDED. NEXT_STEPS.md §8 is the full record:
- B (design first): REVISING AN ANGEBOT AFTER IT IS SENT (SRS OQ-4). Today a sent Angebot is
  immutable, there is no revision concept and no snapshot, and a customer asking for a lower price
  is a dead end. Required: revisions, each sent revision retrievable as sent. The model, states,
  Lead behaviour and token behaviour are undecided. Add NO state, number, token or API change
  until its design is approved.
- A time-policy slice for the remaining UTC dates (NEXT_STEPS.md §8e) — design first.
- Invoice link lifetime or re-issue (NEXT_STEPS.md §8g): a link may lapse before the due date, and
  only Angebot links can be re-issued (D99). Undecided whether anything is needed — design first.
- The two customer.css accessibility defects (NEXT_STEPS.md §8h), shared by the Angebot and invoice
  pages. A fix touches both pages; re-run the Website suite and browser QA on both.
- KEEP THREE WORKFLOWS SEPARATE: editing an Angebot before sending (A — built, D115), revising one
  after sending (B), and correcting an issued Invoice (void and reissue — settled, unchanged by A or
  B). B must build on D115's Version token and expectedVersion contract, not around them.
- An Angebot that reached CustomerApproved must stay immutable under any design for B: invoice
  creation reads its rate mix live. Issued invoices are already safe — their lines are stored.

LEGAL BOUNDARY, NOT NEGOTIABLE: whether a rendered document satisfies §14 UStG is a legal
reviewer's judgement, never this project's. Build the fields BR-5 enumerates; sign-off belongs to
the company and its adviser (SRS §5, open question Q20). Never invent a company fact — name,
address, tax number, legal text, logo or photograph.

AFTER PHASE 14: Phase 15 — audit log UI, filtering/search, security hardening, GDPR review. After
that the product is complete, and the parked website work is revisited with a real content pack.

HOW TO WORK HERE — these are the user's standing rules, learned the hard way:

- DESIGN REVIEW BEFORE IMPLEMENTATION, ALWAYS: never write implementation code until the user
  explicitly approves the design, however routine the change looks. Present the design, name the
  real decisions, recommend one, and wait.
- EXPLICIT APPROVAL BEFORE ADVANCING: a slice does not start, and the next does not begin, without
  the user saying so. Never start the next slice automatically — not even a "small" one.
- REVIEW THE ACTUAL CODE, DIFF AND FILES, NOT SUMMARIES: read the code a decision touches before
  proposing it, and review the real diff against the approved scope before every commit. Prose —
  including this file's — is verified against the repository, never trusted as-is.
- Documentation belongs with the change it describes: when a design review reveals a rule,
  contradiction or gap, update the documents in the SAME commit as the code that depends on them.
  A decision gets an ADR entry; a rule that generalises gets a CLAUDE.md bullet. Documentation
  reconciliation is a completion criterion, not a publication step.
- Git: NO DIRECT COMMITS TO MAIN and NEVER FORCE-PUSH (D5 records why). Every phase or slice on its
  own branch, merged via PR only. Never commit, push, open a PR or merge without the user's explicit
  permission for that step.
- TESTS AND VERIFICATION BEFORE MERGE: never merge until every required CI check has completed
  successfully — not just the fast ones — and anything that could not run locally has run in CI.
- Verify counts, never derive them. Re-measure test numbers before writing them anywhere. If a
  figure cannot be measured locally, say so and let CI confirm it rather than stating it.
- Report outcomes faithfully. If something was not run, say it was not run. If an assumption turns
  out wrong — and several did — say so immediately and correct the record.
- Green suites are a precondition for QA, never a substitute. Drive the built application before
  calling anything complete. Prove a safeguard by breaking it (a mutation), watching a test fail,
  and restoring the file byte-for-byte; a mutation that does not compile proves nothing.

ENVIRONMENT CONDITIONS YOU WILL HIT, ALL DOCUMENTED AND NONE A CODE DEFECT:

- Windows Application Control intermittently blocks freshly built assemblies with 0x800711C7 —
  this project's own and third-party ones alike. What clears it: `dotnet build <project>
  -p:Deterministic=false --no-incremental`, then `dotnet test <project> --no-build`, retried if it
  recurs mid-run. CORRECTION: the earlier claim that RenoTrack.Documents.Tests can never run locally
  was wrong — in Slice 3a it ran (27/27) after that rebuild. CI's Linux job is still its authority.
  Since 3a, Api.Tests and Infrastructure.Tests load PdfSharp too, so they can be blocked the same
  way. A suite that prints no Passed!/Failed! line, or fails with 0x800711C7, was blocked, not run —
  never count it. IN SLICE 3b THE BLOCK WAS ONCE MACHINE-WIDE: every .NET assembly was refused,
  including previously runnable DLLs in the main checkout, and no rebuild helped. Nothing could
  execute until it cleared on the machine. Do not change Windows security settings and do not
  substitute another environment (the user's standing instruction). Report it, and wait.
- The Dashboard's dev proxy targets https://localhost:7060, but .claude/launch.json's `api` entry
  starts the http profile (5294 only), so the Dashboard gets ECONNREFUSED beside it. Run the API's
  `https` profile for Dashboard QA (NEXT_STEPS.md §8e). And do QA on a SEPARATE database — copy the
  gitignored appsettings.Development.json into the worktree with another database name and
  Database:Mode=Migrate — so an unmerged migration never reaches the shared development database.
  The QA databases RenoTrack_Slice2bQA (Slice 2b), RenoTrack_Slice3aQA (Slice 3a),
  RenoTrack_Slice3bQA (Slice 3b) and RenoTrack_AdminEditQA (finding A) were created on the previous
  development machine's LocalDB and hold QA data only; ask the user before dropping any of them.
  Invoice sends need a (fictional, .test) CompanyLegalIdentity in that QA configuration, or every
  send is a 500 by design.
- THE CURRENT DEVELOPMENT MACHINE (as of 2026-11-30) has these limits:
  - It runs .NET SDK 10.0.404 and Node 24.22.3, installed on 2026-11-29.
  - It has NO WORKING SQL SERVER LOCALDB. The SQL Server 2022 LocalDB installer (16.0.1000.6, the
    only build Microsoft publishes) fails with MSI error 1920, because its bundled SQL Server VSS
    Writer service does not start, and rolls back. The route was closed by decision: no SQL Server
    2025, no service, registry or security change. LocalDB-backed suites and browser QA therefore
    run in CI: windows-latest has LocalDB, and finding A's browser QA used a temporary branch whose
    workflow starts the API and the Dashboard in the SAME step as the browser run.
  - Smart App Control reads as Evaluation mode.
  - git has no user identity configured, and the checkout's files belong to a previous Windows
    account. Pass identity and safe.directory per command with -c; never change git config.
  - There is no gh CLI; GitHub is read through its REST API or the signed-in browser.
- A fresh worktree has no Dashboard node_modules. `npm ci` fails on a pre-existing Angular peer
  conflict; `npm ci --legacy-peer-deps` installs the unchanged lockfile (Slice 2b).
- Browser QA of the Website runs against `dotnet publish` output, started from the publish
  directory. Started from anywhere else, MapStaticAssets serves every static file as 200 with zero
  bytes and the page renders unstyled, which looks exactly like a CSS defect (CLAUDE.md §24).

CONFIRM YOU HAVE READ THE FIVE FILES ABOVE AND SUMMARISE THE CURRENT STATE BACK TO THE USER IN YOUR
OWN WORDS. THE NEXT SLICE IS THE PRODUCT OWNER'S CHOICE — ASK BEFORE STARTING ANYTHING — AND
IT BEGINS WITH A DESIGN REVIEW AND WAITS FOR EXPLICIT APPROVAL. NEVER IMPLEMENTATION FIRST, AND
NEVER A SECOND SLICE IN THE SAME CHAT.
```
