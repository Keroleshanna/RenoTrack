# Permission Matrix

**Project:** RenoTrack — Renovation Company Website & Project-Tracking Dashboard
**Companion documents:** SRS.md, Wireframes.md, StateMachine.md

Legend: **F** = Full access · **S** = Scoped (own assigned records only) · **R** = Read-only · **—** = No access

There are two internal roles (Admin, Inspector). Public Visitors and Leads/Customers never hold dashboard permissions — they act only through the public website and token-link pages, which are covered separately in §7.

---

## 1. Leads & Pipeline (Wireframes B2, C1)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| View Lead pipeline (all Leads) | F | — | Inspector's pipeline view is filtered server-side |
| View Lead pipeline (own assigned Leads) | F | S | Inspector only sees Leads where `AssignedInspectorId == self` |
| Create Lead manually (phone/email) | F | — | FR-2.1 — Admin-only per SRS. *Built in Phase 10 as `POST /api/v1/leads/manual`* — a separate route from the anonymous contact form, because one route cannot be both anonymous and Admin-only (`ARCHITECTURE_DECISIONS.md` **D86**). `source` is typed so only `Phone`/`Email` are expressible, which keeps FR-9.2's website-Lead notification unreachable from this path |
| Edit Lead contact details | F | S | Inspector may correct details on their own assigned Lead (e.g. wrong phone number found on-site). *Built in Phase 10 as `PUT /api/v1/leads/{id}`*, scoped for the Inspector by `IOwnershipValidator`. **Covers name, phone, email and address only — not `Notes`** (**D87**): this row grants "contact details", and FR-2.1 lists notes as a separate field, so including it would widen the permission by assumption. The notes have the next row. No status guard applies — correction is not a lifecycle transition, so BR-7 is untouched |
| Edit Lead notes | F | — | FR-2.7, **D143**. `PUT /api/v1/leads/{id}/notes`. At any status. The new text replaces the old, which is not kept; the timeline names who changed it and when. An Inspector's own notes belong to the Inspection (§2) |
| Change Lead status directly | — | — | **No role may.** Status moves only through the named transitions in StateMachine.md §1.3, each performed by the command for the action that causes it (BR-7). This row previously read "F" for Admin while its own note said no free-standing edit exists; the "—" now matches the note, and Architecture.md §5.2's obsolete `PATCH /api/v1/leads/{id}/status` entry was removed to match. `Won`/`Lost` in particular are outcomes of the customer's token-link decision (§7 below, SRS FR-6.3/FR-6.5, StateMachine.md §5), never a staff action |
| Assign/reassign Inspector to a Lead | F | — | Admin decision. Happens automatically whenever an Inspection is scheduled (BR-13) — this row covers standing this assignment up or changing it independently of scheduling a new Inspection. *Built in Phase 10 as `PUT /api/v1/leads/{id}/inspector`*; `Lead.AssignInspector` had existed since Phase 1 and was simply unreachable. Never changes the Lead's status. A target that is not an active Inspector returns 404, which covers missing, deactivated and wrong-role alike (D62) |
| Disqualify a Lead ("Nicht weiterverfolgen") | F | — | FR-2.6, BR-16, **D120**. `POST /api/v1/leads/{id}/disqualify`. Only while `New`, `InspectionScheduled` or `InspectionDone`, with one fixed reason, and final. This is a named transition, not the direct status edit the row above rules out |
| Delete a Lead | — | — | **No role may.** RenoTrack itself erases an enquiry one month after it was closed without a job (BR-17, **D165**); nobody can start, stop or undo that for a single Lead |
| View Lead activity/audit timeline | F | S | Same scoping as the Lead itself *Built as `GET /api/v1/leads/{id}/timeline`* (**D133**). An Inspector gets no invoice or address events, and nothing about a colleague's Angebot |

---

## 2. Inspections (Wireframes C2, C3)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| Schedule an Inspection | F | — | FR-2.3 |
| View an Inspection | F | S | Inspector only if it's their own assignment |
| View an Inspection's photos | F | S | Same scope as the Inspection. Never cached by the browser (**D123**) |
| View missed visits | F | S | `GET /api/v1/inspections/overdue` (**D127**) |
| Upload photos to an Inspection | — | S | Only the assigned Inspector; Admin can view but not add photos (keeps evidence chain-of-custody clear to "who was actually on site") |
| Edit Inspection notes | — | S | Assigned Inspector only |
| Mark Inspection complete | — | S | Assigned Inspector only |
| Reopen a completed Inspection | — | S | Assigned Inspector only. *Built in Phase 10 QA as `POST /api/v1/inspections/{id}/reopen`* (`ARCHITECTURE_DECISIONS.md` **D92**). **This is the explicit action BR-10 itself names as the way to correct a completed record** — it does not weaken the rule: photo upload, notes and reassignment still refuse while the visit is complete. Assigned to the Inspector rather than Admin for the same chain-of-custody reason as the three rows above: the action that *re-enables* those edits belongs to whoever was on site. The Lead stays at `InspectionDone`, and the audit trail — not `CompletedAt` — is what records that the visit had been completed |
| Reassign an Inspection to a different Inspector | F | — | Admin only. *Built in Phase 10 as `PUT /api/v1/inspections/{id}/inspector`.* **Re-applies BR-13**, so the Lead's assigned Inspector moves with the visit in the same commit — otherwise the outgoing Inspector would keep the Lead in their server-side-filtered pipeline (§1) while the incoming one could not see it. **Refused with 409 once the visit is completed**: BR-10 makes it immutable evidence of who was actually on site, which is why this transition is guarded where the Lead-level assignment above is not (`ARCHITECTURE_DECISIONS.md` **D89**) |
| Move an Inspection appointment ("Termin verschieben") | F | — | FR-2.3, **D121**. `PUT /api/v1/inspections/{id}/appointment`. Only while the visit is open and its Lead is `InspectionScheduled`, so a completed or reopened visit is refused with 409. The Inspector, notes, photos and Lead status stay as they are, and nobody is notified |
| Read, write and photograph in a Lead's notebook ("Notizbuch") | F | S | FR-3.6, **D157**. `/api/v1/leads/{id}/notebook`. Inspector only for their own Leads. Working notes, not evidence, so photos can be removed |
| Take notebook photos over into an Inspection | — | S | Assigned Inspector only, like uploading. The files are copied |

**On a disqualified Lead (BR-16, D120)** every writing action in this table is refused with 409: notes, photos, completing, reopening, reassigning and moving. Viewing is unchanged.

---

## 3. Angebot Builder (Wireframes D1, D2)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| Create Angebot draft | — | S | Only for a Lead assigned to that Inspector, and only once `InspectionDone` (FR-4.1 guard). **Admin stays `—` — a D115 non-goal**: an Admin creating a draft would put an Admin into `CreatedByInspectorId` and change who owns the quote and who is told about review comments; authorship on someone else's behalf is not designed |
| Edit Angebot while `Draft` or `ChangesRequested` | F | S | **Admin `F` since D115** (previously `R`, "to keep authorship/accountability clean"). The Product Owner gave the Admin the Inspector's full operational capability on an editable Angebot, resolving SRS §3.4's "Admin (reviews/edits)" in its favour. **Authorship never moves** — `CreatedByInspectorId` stays the creating Inspector — and **every Admin builder mutation is audited** (`AngebotEditedByAdmin`), which is what replaced the old accountability reason. Same edit lock for both roles: never in `InReview` or later (StateMachine.md §2.4). Every write carries the caller's `expectedVersion`; a stale one is refused with 409 |
| Add/remove Sections & Items | F | S | The owning Inspector, or any Admin (D115), only while editable (StateMachine.md §2.4). Role-based for the Admin, so no ownership check |
| Rename and reorder Sections | F | S | Owning Inspector or any Admin (D115), while editable. `PUT /api/v1/angebote/{id}/sections/{sectionId}` (**D131**). The same grant as the row above, which already allowed reaching the same result by deleting and retyping |
| Edit an existing Item | F | S | Owning Inspector or any Admin (D115), while editable. *Built in Phase 10 QA as `PUT /api/v1/angebote/{id}/items/{itemId}`.* **This row is new, and it corrects a mistake in reasoning rather than a change of policy.** `CLAUDE.md` §2 had recorded that no item update existed because "add+remove already covers correction" — which did not survive real use: recreating a line loses its identity, and with it any Catalog entry contributed from it (FR-4.10). Added on an explicit Product-Owner requirement. Catalog-sourced lines are editable too and keep their `CatalogItemId`, because BR-8 makes the copy independent of its source the instant it exists |
| Use Catalog picker | F | S | Both roles browse the Catalog. **Admin `F` while editing since D115** (previously `R`): adding a Catalog line requires the picker. Inspector isn't "scoped" here in the per-Lead sense, since the Catalog is shared |
| Save item as new Catalog entry | — | F | Any Inspector can contribute (FR-4.10); not Lead-scoped since the Catalog is shared company-wide. Unchanged by D115 — the Admin curates the Catalog directly (§6) |
| Duplicate a past Angebot/Section | — | S | Only from Angebote the Inspector has access to (their own past drafts, or any `Sent`/decided Angebot they're shown for reference — exact reference-library scope is an implementation detail, default to "their own" for v1). **Admin remains `—`** — a D115 non-goal |
| Submit Angebot for review | F | S | Owning Inspector, or **any Admin since D115** — on any Angebot in `Draft` or `ChangesRequested`, typically after correcting it. The Dashboard confirms an Admin submission naming the original author. **No review email is sent when an Admin submits** (SRS FR-9.2 names an Inspector's submission as the trigger) |

---

## 4. Angebot Review & Sending (Wireframes D3)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| View Angebot in `InReview` | F | R | Inspector can see their own submission's status, read-only once submitted. Nobody edits an `InReview` Angebot — an Admin who wants to correct it returns it for correction first (row below) |
| Approve Angebot | F | — | Admin-only — this is the entire point of the internal review gate (BR-1). Any Admin, **including the one who corrected the Angebot** (no four-eyes rule, D115). Carries `expectedVersion`, so an Admin can approve only the version they looked at |
| Request changes (with comment) | F | — | Admin-only. Carries `expectedVersion` (D115) |
| Return Angebot for correction ("Zur Korrektur zurückholen") | F | — | Admin-only, **only while `InReview`** (SRS FR-5.5, **D115**). `InReview → Draft` with no comment and no email, so an Admin can fix a small mistake themselves instead of the Request Changes round trip. The corrected Angebot must then be submitted and approved again. Role-based only, so no ownership check; an Inspector gets the role gate's empty 403. Audited as `AngebotReturnedForCorrection` |
| Send Angebot to Lead (generate token link) | F | — | Admin-only (FR-6.1), by email or by WhatsApp (**D163**) |
| Read the WhatsApp message with the Lead's link | F | — | `GET /api/v1/angebote/{id}/whatsapp-message`, only while the Angebot is `Sent` and its link valid. Carries the customer's credential, hence Admin-only (**D163**) |
| Resend Angebot link (re-issue token) | F | — | Admin-only (FR-6.1a, added Phase 11 Slice 6, **D99**). Only while the Angebot is `Sent`. Re-issuing **supersedes** the previous link by expiring it in the same transaction, so there is never more than one usable credential for an Angebot. No state transition and no change to `SentAt` — each re-issue is recorded in the audit trail |
| View review comment history | F | R | Both can read; only Admin writes new review comments |

---

## 5. Projects & Invoices (Wireframes E1–E3)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| Convert Angebot to Project | F | — | Admin-only (FR-7.1) |
| View Project detail and list | F | S | An Inspector views the Projects whose Lead is assigned to them (e.g. to see the outcome of a Lead they worked), and cannot act on them. **Was `R` for every Project until D150.** The Lead decides, not the Angebot's author, so reassigning the Lead hands the Project over. **Clarified in Phase 8 Slice 6:** this grant covers the Project's **Invoice list** too (FR-7.4 puts "all associated Invoices in one place" on this page, and Wireframe E1 renders them as part of it), so an Inspector reading a Project sees its Invoices. Read-only, exactly like the financial-summary row below, and — like it — conferring **no** Invoice-management permission: every Invoice action below stays Admin-only, and one API test asserts both halves together so they cannot drift apart |
| View Project financial summary (Agreed / Invoiced / Remaining) | F | S | *Added in Phase 8 Slice 3.* This row previously did not exist, while `GET /api/v1/projects/{id}/invoice-balance` (Sequence Diagram §8, BR-3) and Wireframe E1's "Agreed Total / Invoiced / Remaining" line both assumed a permission. Resolved as **Project read data**, matching "View Project detail" directly above — read-only and with the same scope (**D150**). It also keeps the standalone balance endpoint consistent with the Inspector-readable Project detail that will carry the same figures under FR-7.4. **This grants no Invoice-management permission of any kind:** every row below stays Admin-only |
| View customer address | F | — | Admin-only. *Built in Phase 14 Slice 2b as `GET /api/v1/customers/{id}`* (**D112**). The address is personal data, so it is served here rather than on the Project detail read above, which an Inspector may read. Not a Customers list or workspace — D91 stands |
| Correct customer address | F | — | Admin-only (SRS FR-7.5, BR-5). *Built in Phase 14 Slice 2b as `PUT /api/v1/customers/{id}/address`* (**D112**). Sets or corrects the address every invoice to this customer prints; required, never cleared. **The address only** — name, email and phone are not correctable. Role-based only, so no ownership check. Audited as `CustomerAddressCorrected`. A Lead's own contact correction (§1) never reaches a Customer already converted from it |
| Create Invoice | F | — | Admin-only (FR-8.1) |
| Read the WhatsApp message with the customer's link | F | — | `GET /api/v1/invoices/{id}/whatsapp-message`, only while the Invoice awaits payment and its link is valid (**D163**) |
| Send Invoice | F | — | Admin-only, by email or by WhatsApp (**D163**). *Since Phase 14 Slice 3a* sending also renders the invoice's PDF once, archives it as the issued document and attaches it to the customer's email (BR-15, **D113**) |
| Download an issued invoice's PDF | F | — | Admin-only. *Built in Phase 14 Slice 3a as `GET /api/v1/invoices/{id}/document`* (**D113**). Serves the document archived at send, byte for byte, for any status that has one — Paid and Void included — and never renders. **Inspector `—` even though the Project's invoice list is `R`:** the document prints the customer's address, which the "View customer address" row keeps Admin-only (D112). Role-based only, so no ownership check; the role gate's 403 has an empty body. Not audited. The customer's token-based download of the same archive is §7's (Phase 14 Slice 3b, **D114**) |
| View the invoice list, the receivables and the CSV export | F | — | Admin-only (**D125**, **D135**). `GET /api/v1/invoices`, `/receivables`, `/export`. Company-wide money is not part of the per-Project reads an Inspector has |
| Mark Invoice Paid | F | — | Admin-only (FR-8.4) |
| Void an Invoice | F | — | Admin-only, requires a reason (StateMachine.md §3) |
| Mark Project Completed (incl. override) | F | — | Admin-only, override requires a reason (FR-8.6). *Built in Phase 8 Slice 6 as `POST /api/v1/projects/{id}/complete`.* The override bypasses the Invoice precondition only — never the Project's own `Active`-only state guard (StateMachine.md §4.4) |
| Put Project On Hold / Resume | F | — | Admin-only. *Built in Phase 10 as `POST /api/v1/projects/{id}/hold` and `/resume`*; `Project.PutOnHold()`/`Resume()` had existed since Phase 7 and were unreachable. **Two named endpoints, not a status setter** — the free-standing status edit BR-7 forbids (**D90**). **No reason is accepted** despite StateMachine.md §4.3 mentioning one: `ERD.md` defines no column for it, and the only home would be a best-effort audit row (D50). Pausing does not block invoicing (StateMachine §5 permits an Invoice against `Active` *or* `OnHold`); a paused Project cannot be completed until it is resumed (§4.2 draws no such edge) |

---

## 6. Catalog Management (Wireframes F1)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| View Catalog | F | F | Shared resource, both roles browse freely |
| Create/curate Catalog item directly (not via "save as") | F | — | Admin manages the "official" library |
| Add Catalog item via "save as Catalog item" (from an Angebot) | — | F | Organic growth path, any Inspector (FR-4.10) |
| Edit an existing Catalog item | F | — | Admin-only, to avoid one Inspector's edit surprising others (BR-8 already protects past Angebote from this, but future *new* Angebote using that template should reflect a deliberate, reviewed change) |
| Delete/retire a Catalog item | F | — | Admin-only. "Delete" means retiring the item (`IsRetired = true`), never a physical row delete — a retired item stops appearing in the Catalog picker (D2) but is kept so any AngebotItem previously created from it (BR-8) keeps a valid `CatalogItemId` trace link (BR-12). Retirement only affects discovery — a retired item remains a valid direct `CatalogItemId` reference for a new AngebotItem (BR-14) |

---

## 7. Public / Token-Link Surfaces (No Dashboard Role)

| Action | Public Visitor | Lead/Customer (via token) |
|---|---|---|
| Browse public website | ✅ | ✅ |
| Submit contact form | ✅ | ✅ |
| View Angebot via token link | — | ✅ (read-only, **including after a decision**) — BR-4 restricts single use to *state-changing* actions and states outright that "viewing (read-only) remains allowed", and Sequence Diagram §12 scopes the `UsedAt` check to "decision-type actions only". **Corrected in Phase 6**: this row previously read "until decision made", which contradicted both. `GET /api/v1/public/angebote/{token}` therefore deliberately does not check `UsedAt` |
| Approve/Reject Angebot via token link | — | ✅ (single-use, BR-4) |
| View Invoice via token link | — | ✅ (read-only, **never consumed**) — `GET /api/v1/public/invoices/{token}`, rendered by the Website at `/invoice/{token}` (Phase 14 Slice 3b, **D114**). Open, Paid and Void are all shown, in the public vocabulary (`Open`/`Paid`/`Void`); Paid and Void show no due date, and Void is shown as cancelled. No decision action exists, so the link is never marked used. 404 for an unknown or non-Invoice token, indistinguishably; 410 when expired |
| Download the issued Invoice PDF via token link | — | ✅ (read-only, **never consumed**) — `GET /api/v1/public/invoices/{token}/document`, passed through by the Website at `/invoice/{token}/pdf` (Phase 14 Slice 3b, **D114**). Serves **only the PDF archived at send**, byte for byte, and never renders (BR-15). **Any status, Void included**: the archive is the issued document (Product Owner decision). 404 for an unknown or non-Invoice token; 410 when expired; 409 (the Website shows its own "no PDF" page) for an invoice sent before archiving existed, which has no document and gets none. Shares the public rate-limit bucket with the read. **Possession of a valid link is the entire authorisation**: whoever holds it can download the archived PDF, including the customer's address printed on it. That is the bearer-link model (Architecture.md §7.2), approved for this row; no customer account exists, and the link lifetime and re-issue rules are unchanged |
| Log in to the Dashboard | — | — (no account exists for this role, by design — SRS §"Out of scope") |

---

## 8. User/Account Administration

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| View staff accounts | F | — | `GET /api/v1/users/accounts`. Every account with its derived role and active/forced-change state; never a password, hash, stamp or token |
| Create Inspector accounts | F | — | `POST /api/v1/users/inspectors`. The role is fixed by the endpoint and cannot be chosen by the body. The Admin sets a temporary password; the Inspector must change it at first sign-in (**D117**) |
| Deactivate / reactivate Inspector accounts | F | — | `POST /api/v1/users/{id}/deactivate` and `/reactivate`. Deactivation revokes every refresh token. Assigned work stays assigned — the confirmation shows it (`GET /api/v1/users/{id}/open-work`) |
| Reset an Inspector's password | F | — | `POST /api/v1/users/{id}/password-reset`. A new temporary password, a forced change, lockout cleared, every refresh token revoked. Refused for an inactive account ("Reactivate the account first.") |
| Create, deactivate, reactivate or reset **Admin** accounts | — (tool only) | — | **Never in the dashboard.** The provisioning tool `tools/RenoTrack.AccountProvisioning` creates the first Admin, additional ones only with `--additional-admin`, and offers a break-glass Admin password reset. Every dashboard account action refuses any non-Inspector target with 409, **the calling Admin's own account included** |
| Change own password | F | F | `PUT /api/v1/account/password`. Requires the current password (a wrong one counts towards lockout). Revokes every refresh token of the account and returns a fresh pair. The only business endpoint reachable while a password change is forced |
| View Audit Log | F | — | Admin-only company-wide visibility; an Inspector's own actions still appear inside the Leads/Angebote they can already see (§1–3 above), just not as a separate global log screen |

All rows here are `F` or `—`, so no `IOwnershipValidator` call applies (`Architecture.md` §7.3).

> **OQ-1 resolved (D117):** Admins manage Inspector accounts in the dashboard; Admin accounts come only from the provisioning tool.
>
> **Forced password change:** while an account must change its password, every endpoint that requires authorization refuses it with 403, except `PUT /api/v1/account/password`. Anonymous endpoints, including login and `POST /api/v1/auth/refresh`, are unaffected.
>
> **Access-token tail (accepted by decision):** a reset, an own change and a deactivation revoke refresh tokens immediately. **Access tokens already issued stay valid until they expire** (`Jwt:AccessTokenMinutes`, 15 by default). A deactivated or reset user can therefore keep acting for at most that long. This is tested, not assumed.


**Reads that span several sections (D129, D134, D162).** The summary (`GET /api/v1/dashboard/summary`), the station board (`GET /api/v1/dashboard/board`, `…/board/{station}`) and the search (`GET /api/v1/search`) grant nothing of their own. Each part is scoped by the section it belongs to: an Inspector's Leads, visits and Angebote are their own, Projects are those of their own Leads (**D150**), and every invoice figure is absent for them.

**Backups:** creating one and seeing its state is Admin `F`, Inspector `—` (`/api/v1/backup`, **D136**). Nobody can restore from the Dashboard.

---

## 9. Notification Delivery (Operational — Phase 9)

| Action | Admin | Inspector | Notes |
|---|---|---|---|
| View failed/pending notifications | F | — | Company-level operational visibility. Required because a committed business operation stays successful when its email fails (`ARCHITECTURE_DECISIONS.md` D69), and **two of the six senders are anonymous public endpoints** where no Admin is present to be told anything at the time |
| Retry a notification | F | — | Re-sends **only** the notification, reconstructed from persisted business data — it never re-executes the underlying business operation (D70). Manual, synchronous, no automatic retry |
| See the news and mark it as seen (new website enquiries, accepted Angebote) | F | — | The number on the Dashboard's badge, **D160**. "Seen" is each Admin's own |

**No ownership validation applies to either action** — both are `F`, so per `Architecture.md` §7.3 and `CLAUDE.md` §16 they are role-based only and no `IOwnershipValidator` call belongs in their handlers. That absence is correct, not an inconsistency to reconcile with the `S`-marked rows above.

**Inspector has no access to any of them**, deliberately, even though an Inspector is the *recipient* of one of the six notifications ("changes requested"). Receiving a notification and administering the delivery system are different concerns.

> **Note on notification recipients:** who *receives* Admin notifications is **not** derived from this matrix. Recipients are a configured, deployment-supplied list, deliberately independent of the Identity Admin role (`ARCHITECTURE_DECISIONS.md` D71) — holding the Admin role does not subscribe an account to operational mail, and appearing on the recipient list confers no dashboard permission.
