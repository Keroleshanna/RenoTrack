# State Machine Specification

**Project:** RenoTrack — Renovation Company Website & Project-Tracking Dashboard
**Companion documents:** SRS.md, Architecture.md, Sequence Diagram.md

This document formally defines every state, transition, guard condition, and side effect for the four stateful entities in the system: **Lead**, **Angebot**, **Invoice**, and **Project**. Business Rule BR-7 (no silent/implicit transitions) is enforced by making every transition below explicit and triggered by a named command.

---

## 1. Lead State Machine

### 1.1 States

| State | Meaning |
|---|---|
| `New` | Just created, not yet acted on |
| `InspectionScheduled` | An on-site Inspection has been booked |
| `InspectionDone` | Inspector has completed the visit; Angebot can now be drafted |
| `AngebotInProgress` | An Angebot exists and is being drafted/reviewed internally (mirrors the Angebot's internal states) |
| `AngebotSent` | The Angebot has been sent to the Lead and awaits their decision |
| `Won` | The Lead approved the Angebot and it became a Project |
| `Lost` | The Lead rejected the Angebot (terminal) |
| `Disqualified` | An Admin decided not to pursue the enquiry, before any Angebot existed (terminal; BR-16, **D120**) |

### 1.2 Diagram

```mermaid
stateDiagram-v2
    [*] --> New
    New --> InspectionScheduled : ScheduleInspection (Admin)
    InspectionScheduled --> InspectionDone : CompleteInspection (Inspector)
    InspectionDone --> AngebotInProgress : CreateAngebot (Inspector)
    AngebotInProgress --> AngebotInProgress : Angebot ChangesRequested loop
    AngebotInProgress --> AngebotSent : Angebot Approved & Sent (Admin)
    AngebotSent --> Won : Customer Approves
    AngebotSent --> Lost : Customer Rejects
    New --> Disqualified : DisqualifyLead (Admin)
    InspectionScheduled --> Disqualified : DisqualifyLead (Admin)
    InspectionDone --> Disqualified : DisqualifyLead (Admin)
    Won --> [*]
    Lost --> [*]
    Disqualified --> [*]
```

### 1.3 Transition Table

| From | Event | Guard | To | Side Effects |
|---|---|---|---|---|
| `New` | `ScheduleInspection` | Lead exists | `InspectionScheduled` | Inspection record created; Lead.AssignedInspectorId set to the scheduled Inspector (BR-13); AuditLog entry |
| `InspectionScheduled` | `CompleteInspection` | Inspection belongs to this Lead | `InspectionDone` | Inspection.CompletedAt set; AuditLog entry |
| `InspectionDone` | `CreateAngebot` | Lead has no open (non-rejected) Angebot already | `AngebotInProgress` | New Angebot in `Draft` state created |
| `AngebotInProgress` | (internal Angebot events) | — | `AngebotInProgress` (no Lead-level change) | See Angebot state machine §2 |
| `AngebotInProgress` | Angebot reaches `Sent` | Angebot.Status == Sent | `AngebotSent` | Token link emailed to Lead |
| `AngebotSent` | Angebot decision == Approved | TokenLink valid & unused | `Won` | Triggers eligibility for `ConvertAngebotToProject` |
| `AngebotSent` | Angebot decision == Rejected | TokenLink valid & unused | `Lost` | Terminal — no further action expected on this Lead |
| `New`, `InspectionScheduled`, `InspectionDone` | `DisqualifyLead` (Admin) | A valid reason; the Lead is still in the status the Admin saw (`expectedStatus`) | `Disqualified` | Terminal. Reason and time stored; AuditLog entry; no email. An open Inspection is no longer actionable and leaves the schedule (BR-16, D120) |
| `InspectionScheduled` | `RescheduleInspection` (Admin) | The visit is open; the appointment is still the one the Admin saw (`expectedScheduledAt`) | `InspectionScheduled` (no Lead-level change) | Inspection.ScheduledAt replaced on the same record; AuditLog entry; no email (D121) |

### 1.4 Notes
- **`Disqualified` is terminal and has no outbound transition (BR-16, D120).** It is refused from `AngebotInProgress` onwards. Every Lead transition is protected by a concurrency token on `Leads.Status`, so a disqualification and another transition cannot both commit.
- **A Lead that stays `Lost` or `Disqualified` for one month is erased (BR-17, D165).** That is the end of the record, not a transition. A `Lost` Lead whose Angebot is revised within the month returns to `AngebotInProgress` and is kept.
- **Moving an appointment is not a transition (D121).** It is allowed only while the Lead is `InspectionScheduled`, and its commit is refused if the Lead has left that status in the meantime. A move that commits first does not stop a later completion or disqualification.
- `Won` and `Lost` are terminal for the Lead entity itself. A rejected Lead stays visible in the pipeline until BR-17 erases it.
- Per SRS OQ-4 (open question), if "revise and resend" after rejection is approved later, `Lost` would need an additional outbound transition back to `AngebotInProgress` — deliberately not modeled yet since it's still an open decision.

---

## 2. Angebot State Machine

### 2.1 States

| State | Meaning |
|---|---|
| `Draft` | Being built — by its Inspector, or corrected by an Admin (D115) |
| `InReview` | Submitted to Admin, awaiting internal decision |
| `ChangesRequested` | Admin sent it back with comments |
| `ApprovedInternally` | Admin approved; about to be / already being sent |
| `Sent` | Token link emailed to the Lead; awaiting customer decision |
| `CustomerApproved` | Lead approved via token link (terminal — success) |
| `CustomerRejected` | Lead rejected via token link (terminal — closed) |

### 2.2 Diagram

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> InReview : SubmitForReview (Inspector or Admin)
    InReview --> ChangesRequested : RequestChanges (Admin)
    InReview --> ApprovedInternally : Approve (Admin)
    InReview --> Draft : ReturnForCorrection (Admin)
    ChangesRequested --> Draft : editing resumes (Inspector or Admin)
    ApprovedInternally --> Sent : Send (system, auto or Admin click)
    Sent --> CustomerApproved : Decision = Approve (Lead, via token)
    Sent --> CustomerRejected : Decision = Reject (Lead, via token)
    CustomerApproved --> [*]
    CustomerRejected --> [*]
```

### 2.3 Transition Table

| From | Event | Guard | To | Side Effects |
|---|---|---|---|---|
| `Draft` | `SubmitForReview` (Inspector or Admin) | At least 1 section with at least 1 item | `InReview` | Notify Admin — **only when an Inspector submits** (SRS FR-9.2; an Admin's own submission sends nothing, D115) |
| `InReview` | `RequestChanges` | — | `ChangesRequested` | ReviewComment saved; notify Inspector |
| `InReview` | `Approve` | — | `ApprovedInternally` | AuditLog entry. Any Admin, including one who corrected the Angebot (no four-eyes rule, D115) |
| `InReview` | `ReturnForCorrection` (Admin) | — | `Draft` | **Row added by D115** ("Zur Korrektur zurückholen", SRS FR-5.5). No comment, no notification, no `ReviewedByAdminId`; AuditLog entry `AngebotReturnedForCorrection`. The corrected Angebot must be submitted and approved again. No Lead-level change |
| `ChangesRequested` | (Inspector or Admin edits items — no explicit state event) | — | `Draft` | Angebot moves back to Draft the moment editing resumes, so it must be resubmitted |
| `ChangesRequested` | `SubmitForReview` (Inspector or Admin) | At least 1 section with at least 1 item | `InReview` | Notify Admin, only when an Inspector submits. **Row added in Phase 10** (`ARCHITECTURE_DECISIONS.md` **D94**) — see the note below |
| `ApprovedInternally` | `Send` | By email: the Lead has an email address. By WhatsApp: none (D163) | `Sent` | TokenLink generated; email sent, or a WhatsApp message prepared for the Admin (D163); `SentAt` timestamp set |
| `Sent` | `ResendAngebot` | Angebot is `Sent`; the existing TokenLink has not carried a decision | **`Sent` (unchanged)** | **No transition.** The previous TokenLink is expired and a new one issued in the same transaction (FR-6.1a, **D99**); `SentAt` is deliberately *not* updated — it records the original send, and each re-issue appears in the audit trail. Listed here because silence would read as an omission rather than as a decision |
| `Sent` | `RecordDecision(Approve)` | TokenLink valid, unused, not expired | `CustomerApproved` | `DecisionAt`/`DecisionResult` set; Lead → `Won`; notify Admin |
| `Sent` | `RecordDecision(Reject)` | TokenLink valid, unused, not expired | `CustomerRejected` | `DecisionAt`/`DecisionResult` set; Lead → `Lost`; notify Admin |

> **On the two `ChangesRequested` rows (Phase 10, D94).** They are not alternatives — both are real, and which one happens depends on whether the Inspector actually changes anything. Editing still returns the quote to `Draft` implicitly, exactly as the first row has always said. What Phase 10 added is the second row: **submitting directly from `ChangesRequested`, without editing first.**
>
> That row exists because its absence was a dead end. An Inspector who read the Admin's comment and concluded nothing needed changing had no way to send the quote back — the aggregate refused, and the only workaround was to add and delete a section purely to trip the edit path. A state change made solely to satisfy a guard is not a workflow.
>
> **Nothing was weakened:** the "at least 1 section with at least 1 item" guard is identical on both rows, and §2.4 already treats `ChangesRequested` as an editable state — so a caller who may edit may equally resubmit.

> **On `ReturnForCorrection` (D115).** It exists so that an Admin who spots a small mistake during review can fix it without the Request Changes round trip (a required comment and an email to the Inspector). It does **not** make `InReview` editable for anyone: the edit lock below is unchanged, and the Angebot becomes editable only because it is a `Draft` again. The Domain method takes no role parameter — that only an Admin may call it is the API's rule (`PermissionMatrix.md` §4).

### 2.4 Invariants
- An Angebot's totals (NetTotal, VAT breakdown, GrossTotal) may only be recalculated while `Status == Draft` or `ChangesRequested` — for the owning Inspector and an Admin alike (D115). Once `InReview` or later, the Angebot is locked from further line-item edits. The only ways back to an editable state are `RequestChanges`, which returns it to the author as `ChangesRequested`, and `ReturnForCorrection`, which returns it to `Draft` for an Admin's own correction. `ApprovedInternally` and every later state have no way back.
- **Every transition and edit in §2.3 increments `Angebot.Version`, the Angebot's optimistic-concurrency token (D115).** Two writers that read the same version can never both commit, which is what keeps the stored totals equal to the lines and stops an edit staged on a Draft from landing after the Angebot moved on. Writes that change content or move the Angebot through review also carry the caller's `expectedVersion`; a stale one is refused (409). Re-issuing a link changes no Angebot state and does not increment it.
- Only one Angebot per Lead may be in a non-terminal state (`Draft`/`InReview`/`ChangesRequested`/`ApprovedInternally`/`Sent`) at a time.

---

## 3. Invoice State Machine

### 3.1 States

| State | Meaning |
|---|---|
| `Draft` | Created by Admin, not yet sent |
| `Sent` | Emailed/delivered to the customer with payment instructions |
| `Paid` | Payment manually confirmed by Admin |
| `Overdue` | Past its due date and still not paid. **Derived when read, never stored (D124):** `Sent` and `DueDate` before today in Europe/Berlin. No scheduled check exists; where this document says "scheduled check", read "derived" |
| `Void` | Cancelled — never deleted, to preserve the numbering sequence (BR-9) |

### 3.2 Diagram

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Sent : Send (Admin)
    Draft --> Void : Void (Admin, before sending)
    Sent --> Paid : MarkPaid (Admin)
    Sent --> Overdue : DueDate passed (system, scheduled check)
    Overdue --> Paid : MarkPaid (Admin)
    Sent --> Void : Void (Admin, with reason)
    Overdue --> Void : Void (Admin, with reason)
    Paid --> [*]
    Void --> [*]
```

### 3.3 Transition Table

| From | Event | Guard | To | Side Effects |
|---|---|---|---|---|
| `Draft` | `Send` | Invoice has a valid GrossAmount > 0; the archived document's key is given (`Invoice.Send(documentFileUrl)`, D113) | `Sent` | PDF rendered once and archived as the issued invoice (BR-15); TokenLink created; email sent with the archived PDF attached, or a WhatsApp message prepared for the Admin (D163); by email the Customer needs an address. **Since Phase 14 Slice 3a** `Invoices.Status` is an optimistic-concurrency token, so a concurrent `Send`, `MarkPaid` or `Void` against the same row is refused (409) rather than overwritten |
| `Draft` | `Void` | Admin provides a reason | `Void` | Invoice number is retained (not reused) |
| `Sent` | `MarkPaid` | — | `Paid` | Payment record created; Project balance recalculated |
| `Sent` | *(scheduled check)* | `DueDate < today` and not yet Paid | `Overdue` | No customer-facing email required for v1 (dashboard flag only) |
| `Overdue` | `MarkPaid` | — | `Paid` | Same as above |
| `Sent` / `Overdue` | `Void` | Admin provides a reason | `Void` | AuditLog entry with reason; invoice excluded from "remaining balance" math going forward |

### 3.4 Invariants
- Invoice numbers are never reused, even for `Void` invoices (**BR-9**). *(Corrected in Phase 8 Slice 1: §3.1 and this line both cited **BR-5**, which is the mandatory §14 UStG field list. Non-reuse of invoice numbers is BR-9. `BusinessRules.md` itself was correct throughout; only these two citations were wrong.)*
- **A reason is required for every void, from every source state**, including `Draft`. `PermissionMatrix.md` §5 states this without qualification ("Admin-only, requires a reason"); §3.3's `Draft → Void` row previously left its guard cell blank while the `Sent`/`Overdue` row said "Admin provides a reason". *(Reconciled in Phase 8 Slice 1: treated as an omission in this table rather than an exemption, and enforced by `Invoice.Void(reason)` in the Domain.)*
- A Project cannot move to `Completed` while any of its Invoices are in `Draft`, `Sent` or `Overdue`, nor while it has no Invoices at all (see Project state machine §4.3 and §4.4), unless the Admin explicitly overrides with a reason (FR-8.6). *(Corrected in Phase 8 Slice 6: this line previously named only `Sent` and `Overdue`, which contradicted §4.3's own guard over a `Draft` Invoice. §4.4 records the full reconciliation, including Sequence Diagram §10's third, separate wording.)*

---

## 4. Project State Machine

### 4.1 States

| State | Meaning |
|---|---|
| `Active` | Work is underway / Project has been created |
| `OnHold` | Temporarily paused (e.g. waiting on materials or customer) |
| `Completed` | All work finished and (normally) all invoices paid |

### 4.2 Diagram

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> OnHold : PutOnHold (Admin)
    OnHold --> Active : Resume (Admin)
    Active --> Completed : Complete (Admin) [all invoices Paid/Void, or override]
    Completed --> [*]
```

### 4.3 Transition Table

| From | Event | Guard | To | Side Effects |
|---|---|---|---|---|
| `[*]` | `ConvertAngebotToProject` | Angebot.Status == `CustomerApproved` | `Active` | Customer created/linked; Project created with AgreedTotal |
| `Active` | `PutOnHold` | — | `OnHold` | Reason optional/free text |
| `OnHold` | `Resume` | — | `Active` | — |
| `Active` | `Complete` | The Project has **at least one** Invoice **and** every one of them is `Paid` or `Void` | `Completed` | `CompletedAt` set; AuditLog entry (`ProjectCompleted`, no details); Lead already `Won`, no further change needed there |
| `Active` | `Complete` (override) | Admin supplies `forceOverride=true` + a non-blank reason, **and a blocking condition actually exists** | `Completed` | `CompletedAt` set; AuditLog entry explicitly records the override and reason |

### 4.4 Completion guard — reconciliation and clarifications

*Recorded in Phase 8 Slice 6, when `CompleteProjectCommand` was built. Two of these correct this
document; none of them changes a decision made elsewhere.*

- **Which Invoice statuses block completion was contradicted three ways, and is now settled as
  §4.3's row above.** This table's guard read "All Invoices.Status == `Paid` (or `Void`)", which
  blocks a `Draft`; **§3.4's invariant** read "while any of its Invoices are in `Sent` or
  `Overdue`", which does not; and **Sequence Diagram §10's** `alt Any invoice not Paid` would have
  blocked on a `Void`, contradicting both. **Resolved in favour of §4.3:** `Draft`, `Sent` and
  `Overdue` all block; `Paid` and `Void` do not. §3.4 has been corrected to match and Sequence
  Diagram §10 carries a correction note. The choice was put to the Product Owner explicitly rather
  than reconciled silently — a `Draft` Invoice is money the company still intends to collect, and
  a Project closed over one is a bill nobody will chase.
- **A Project with no Invoices at all is blocked, and this is a new rule rather than a reading of an
  old one.** "All Invoices are `Paid` or `Void`" is vacuously true over an empty set, so the guard
  as previously worded would have let a Project that was never invoiced close silently, while SRS
  FR-7.3 ("once its final invoice has been paid") presupposes one exists. Such a Project is
  completable only through the FR-8.6 override, with a reason.
- **The override reaches the invoice precondition and nothing else.** No value of `forceOverride`
  completes a Project that is not `Active`: §4.2 draws no `OnHold → Completed` edge, and that guard
  lives inside the `Project` aggregate where no request field can reach it. **Note the reporting
  order:** the invoice precondition is evaluated before the transition is attempted, so a
  non-`Active` Project with blocking Invoices reports the invoice refusal, and one with settled
  Invoices plus an override reports the "nothing to override" 400 below. Both still refuse, and no
  input completes a non-`Active` Project — only the message differs. That ordering is deliberate:
  it keeps the aggregate untouched on every refusal path (`ARCHITECTURE_DECISIONS.md` D67).
- **`forceOverride` supplied when nothing is blocking is refused (400).** An override must override
  something, and no AuditLog entry is written for the refused attempt — a recorded override reason
  against a Project that had nothing to override would be a false justification in the permanent
  record.
- **The override reason has no column of its own.** `ERD.md`'s `PROJECT` defines none and none was
  added, so the AuditLog entry is its only home — which inherits D50's best-effort semantics.
  A known limitation, deliberately not solved by inventing schema.

---

## 5. Cross-Entity State Consistency

| Rule | Enforced By |
|---|---|
| A Lead cannot reach `Won` unless its Angebot reached `CustomerApproved` | Lead.Status is only set to `Won` inside the same transaction as the Angebot decision handler (Sequence Diagram §6) |
| A `Disqualified` Lead has no Angebot, and none can be created for it | `Lead.Disqualify` refuses from `AngebotInProgress` on; `Lead.MarkAngebotInProgress` requires `InspectionDone`; the token on `Leads.Status` refuses the second of two concurrent writers (D120) |
| A Project cannot be created from a non-`CustomerApproved` Angebot | Guard clause in `ConvertAngebotToProjectCommand` (Sequence Diagram §7) |
| An Invoice cannot exist without a `Active`/`OnHold` Project | Foreign key + guard clause in `CreateInvoiceCommand` |
| A Project cannot silently become `Completed` with unpaid Invoices | Guard clause in `CompleteProjectCommand`, explicit override path only (FR-8.6) |
