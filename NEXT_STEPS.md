# NEXT_STEPS.md — Open Items and the Post-Launch Backlog

**Status:** Living document, rewritten on 2026-12-25 for the first release (**D151**). It lists only what is open. What was built and why is in `ARCHITECTURE_DECISIONS.md`; the earlier text of this file is in the git history.

**How to use it.** After launch, take items from §3 because somebody working with RenoTrack asked for them, not in the order of the list. An item that changes a business rule needs the Product Owner's decision first.

---

## 1. Release blockers

**None is known in the code** (2026-12-25). What still stands between the package and real customers happens on the company's server and is listed in `RUNBOOK.md` §10.

## 2. Decisions that belong to the company

| Decision | Who | Needed |
|---|---|---|
| The invoice document (§ 14 UStG), above all the two-year retention notice for private customers: `INVOICING_OPEN_QUESTIONS.md` §3 | Tax adviser | **Before the first real invoice** |
| E-Rechnung: are there business customers, and what was the 2026 turnover? `INVOICING_OPEN_QUESTIONS.md` | Company and tax adviser | **Before the first invoice to a business** |
| Impressum and Datenschutz texts (FR-1.4) | Company | Before customers open a link |
| How personal data is deleted **on request** (`Architecture.md` allows a manual procedure, none is written). Closed enquiries are erased after a month by themselves (BR-17, `RUNBOOK.md` §12) | Company | Before a website sends enquiries |
| Whether rejected Angebote may be erased after a month (BR-17), and how long backups may keep erased enquiries: about three months today | Tax adviser and whoever checks the privacy notice | Before switching the erasure on |
| Partial payments, DATEV, payment reminders: `INVOICING_OPEN_QUESTIONS.md` §1 | Company and tax adviser | When needed |

## 3. Post-launch backlog

### Most likely to be asked for first

- **A customer's name, email and phone cannot be corrected after conversion.** Only the address can (D112). Invoices go to `Customer.Email`, so with a wrong address the invoice goes out by WhatsApp (D163) or the PDF by hand.
- **An invoice link expires after `TokenLink:LifetimeDays` (30) and cannot be sent again.** The customer still has the attached PDF. Angebot links can be sent again (D99).
- **Moving a visit informs nobody** (D121), a visit cannot be cancelled without a new date, and there is one visit per Lead. A second one needs a decision about which visit an Angebot refers to.
- **A Lead edit after conversion does not reach the Customer.** By design; the Dashboard says so.

- **An enquiry with an unsent Angebot cannot be closed** (BR-16 refuses it), so BR-17 never erases it. It has to be sent, or marked as sent, and the customer's rejection recorded.

### Correctness at the edges

- **The Angebot number's year is UTC.** An Angebot created in the first hour of 1 January gets the old year's number. Invoices use German time (D111). Changing it is part of one time-policy decision that also covers how instants are written into JSON.
- **An invoice prints the day it was created, not the day it was sent.** Unchanged by decision; it is a question for the tax adviser (SRS Q20).
- **`AuditService` saves on the request's own `DbContext`**, so it would also save a change a handler forgot to save. Every handler saves first. Look here if a handler ever audits with changes pending.
- **A file without a database row can remain** after a crash between writing and committing (§22 of `CLAUDE.md`). It wastes space and harms nothing.
- **Putting a Project on hold records no reason** (D90). It needs an `ERD.md` column.

### Customer pages

- **At 200 % text size on a 375 px screen the total scrolls sideways.** `.customer-summary-total` cannot wrap.
- **A customer who answers twice reads a technical message** in the API's response. The Website replaces it with its own text; only a direct API caller sees it.

### Operation

- **No health endpoint.** A monitor can request `GET /api/v1/branding`, which needs no sign-in, or the sign-in page. Neither checks the database.
- **No screen for the audit log** (`PermissionMatrix.md` §8). The history of one Lead is on its page (D133).
- **Sending through Microsoft 365 with a password ends in 2027** (D148, `RUNBOOK.md` §9). OAuth would have to be built.
- **The Dashboard's build tools have known advisories** until the move to Angular's next major version. They reach no browser (D141).
- **No code signing and no automatic deployment.**

### Larger work, parked by decision

- **The public marketing website** (Phase 13): `PHASE13_PROGRESS.md`. The customer pages do not need it.
- **Connecting the company's existing website:** `LEAD_INTAKE_INTEGRATION.md`. The code is ready; the website's side is not built.
- **Working offline.** A form survives a lost connection and can be sent again; nothing is sent later by itself.
- **An archived PDF of every Angebot as it was sent.** Only invoices are archived (D113). The customer has the one from the email, and a sent Angebot cannot change (D155).

## 4. Rules for tests worth remembering

- **An empty-body 403 proves that the role gate refused; one with ProblemDetails comes from a handler.** Where both would answer 403, assert which one it was, or the test cannot see the role gate disappear.
- **The API tests cannot see a handler that forgets to save**, because the audit write saves for it. The Application tests can.
