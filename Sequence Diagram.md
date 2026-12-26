# Sequence Diagrams

**Project:** RenoTrack — Renovation Company Website & Project-Tracking Dashboard
**Companion documents:** SRS.md, Architecture.md, StateMachine.md

This document details, flow by flow, exactly what happens between the Client (Browser), the API, the Application layer (Command/Query handlers), the Domain, the Database, and external services (Email). Each diagram maps back to its SRS requirement IDs.

---

## 1. Lead Creation — Website Contact Form
**Covers:** FR-1.3, FR-9.2

```mermaid
sequenceDiagram
    actor V as Public Visitor
    participant WS as Website (Razor Pages)
    participant API as API: LeadsController
    participant APP as Application: CreateLeadCommandHandler
    participant VAL as CreateLeadValidator
    participant DOM as Domain: Lead Aggregate
    participant REPO as ILeadRepository
    participant DB as SQL Server
    participant AUD as IAuditService
    participant MAIL as IEmailSender
    actor AD as Admin

    V->>WS: Fill contact form (name, phone, email, message)
    WS->>WS: Client-side required-field check
    WS->>API: POST /api/v1/leads { name, phone, email, address?, notes? } (server-to-server, with the intake key once configured, D118)
    API->>VAL: Validate request DTO
    alt Invalid input
        VAL-->>API: Validation errors
        API-->>WS: 400 Bad Request (ProblemDetails)
        WS-->>V: Show inline form errors
    else Valid input
        API->>APP: Send(CreateLeadCommand)
        APP->>DOM: Lead.Create(name, phone, email, message, source=Website, status=New)
        DOM-->>APP: Lead instance (unsaved)
        APP->>REPO: AddAsync(lead)
        REPO->>DB: INSERT INTO Leads (...)
        DB-->>REPO: New Lead.Id
        APP->>AUD: LogAsync(entityType=Lead, action=Created, by=System)
        AUD->>DB: INSERT INTO AuditLogs
        APP->>MAIL: SendAsync(template=NewLeadNotification, to=AdminEmail)
        MAIL-->>APP: Accepted (queued)
        APP-->>API: LeadDto { Id, Status=New }
        API-->>WS: 201 Created (empty body, D109)
        WS-->>V: "Thanks — we'll contact you soon"
        MAIL--)AD: Email delivered: "New Lead from Website"
    end
```

---

## 2. Lead Creation — Manual (Phone / Email)
**Covers:** FR-2.1

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard (Angular)
    participant API as API: LeadsController
    participant APP as Application: CreateLeadCommandHandler
    participant REPO as ILeadRepository
    participant DB as SQL Server
    participant AUD as IAuditService

    AD->>DASH: Open "New Lead" form, choose source = Phone/Email
    AD->>DASH: Fill name, phone, email, address, notes
    DASH->>API: POST /api/v1/leads/manual (Authorization: Bearer <JWT>) { ..., source }
    API->>API: [Authorize(Roles="Admin")]
    API->>APP: Send(CreateLeadCommand)
    APP->>REPO: AddAsync(lead)
    REPO->>DB: INSERT INTO Leads (...)
    DB-->>REPO: Lead.Id
    APP->>AUD: LogAsync(LeadCreated, by=Admin)
    APP-->>API: LeadDto
    API-->>DASH: 201 Created
    DASH-->>AD: Lead appears at top of pipeline (status = New)
```

> **Route corrected in Phase 10 (`ARCHITECTURE_DECISIONS.md` D86).** Earlier drafts of this diagram showed `POST /api/v1/leads` for manual entry. That route is the anonymous website contact form (§1), and one action cannot be both `[AllowAnonymous]` and `[Authorize(Roles="Admin")]` — serving both would mean a controller branching on whether the caller is authenticated to decide whether to trust a body-supplied `source`, which is the one field gating FR-9.2's Admin notification. Manual entry is therefore its own Admin-only route, and `source` is typed so that `Website` is not expressible on it.
>
> **No notification step appears here, and that is deliberate**, not an omission of the kind corrected in §4: FR-9.2's new-Lead notification exists to tell an Admin something arrived unattended. An Admin logging a phone call is already at the keyboard.


### 2a. Disqualifying a Lead
**Covers:** FR-2.6, BR-16 (`ARCHITECTURE_DECISIONS.md` D120)

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard (Angular)
    participant API as API: LeadsController
    participant APP as Application: DisqualifyLeadCommandHandler
    participant DB as SQL Server
    participant AUD as IAuditService

    AD->>DASH: Choose a reason and confirm
    DASH->>API: POST /api/v1/leads/{id}/disqualify { reason, expectedStatus }
    API->>API: [Authorize(Roles="Admin")]
    API->>APP: HandleAsync(DisqualifyLeadCommand)
    APP->>DB: Load Lead
    APP->>APP: Lead.Status == expectedStatus? (else 409)
    APP->>APP: Lead.Disqualify(reason, now) (state guard, else 409)
    APP->>DB: UPDATE Leads ... WHERE Id = @id AND Status = @statusRead
    Note over APP,DB: No row matched: another transition won. 409, nothing saved
    APP->>AUD: LogAsync(LeadDisqualified, by=Admin)
    APP-->>DASH: 200 LeadDto
```

> **No notification step, deliberately.** No document asks for one, and the Dashboard tells the Admin to inform the customer and the Inspector of a cancelled visit themselves.

---

## 3. Scheduling & Completing an Inspection
**Covers:** FR-2.3, FR-3.1–FR-3.4

```mermaid
sequenceDiagram
    actor AD as Admin
    actor INS as Inspector
    participant DASH as Dashboard
    participant API as API: InspectionsController
    participant APP as Application
    participant REPO as IInspectionRepository / ILeadRepository
    participant DB as SQL Server
    participant FS as IFileStorage
    participant AUD as IAuditService

    Note over AD,DASH: Step A — Scheduling
    AD->>DASH: Open Lead, click "Schedule Inspection"
    AD->>DASH: Pick date/time + assign Inspector
    DASH->>API: POST /api/v1/leads/{leadId}/inspections { scheduledAt, inspectorId }
    API->>APP: Send(ScheduleInspectionCommand)
    APP->>REPO: Load Lead (must exist, status allows scheduling)
    APP->>REPO: AddAsync(Inspection { LeadId, ScheduledAt, InspectorId })
    REPO->>DB: INSERT INTO Inspections
    APP->>REPO: Lead.Status = InspectionScheduled
    REPO->>DB: UPDATE Leads SET Status
    APP->>AUD: LogAsync(InspectionScheduled)
    APP-->>API: InspectionDto
    API-->>DASH: 201 Created
    DASH-->>AD: Lead card now shows "Inspection Scheduled"

    opt The appointment has to move (D121)
        AD->>DASH: Open the visit, "Termin verschieben", pick the new date/time
        DASH->>API: PUT /api/v1/inspections/{id}/appointment { scheduledAt, expectedScheduledAt }
        API->>APP: Send(RescheduleInspectionCommand)
        APP->>REPO: Load Inspection and its Lead
        Note over APP: 409 if the appointment is no longer expectedScheduledAt,<br/>the Lead is not InspectionScheduled, or the visit is completed
        APP->>REPO: Inspection.Reschedule(scheduledAt)
        REPO->>DB: UPDATE Inspections WHERE ScheduledAt = old, UPDATE Leads WHERE Status = checked
        APP->>AUD: LogAsync(InspectionRescheduled)
        APP-->>API: InspectionDto
        API-->>DASH: 200 OK
    end

    Note over INS,DASH: Step B — On-site visit (later, possibly on mobile browser)
    INS->>DASH: Open assigned Inspection (mobile view)
    INS->>DASH: Take/select photos, add note ("re-tile bathroom, ~10m2")
    loop For each photo
        DASH->>API: POST /api/v1/inspections/{id}/photos (multipart/form-data)
        API->>APP: Send(UploadInspectionPhotoCommand)
        APP->>FS: SaveAsync(file, path=/inspections/{id}/{fileId}.jpg)
        FS-->>APP: FileUrl
        APP->>REPO: AddAsync(InspectionPhoto { InspectionId, FileUrl })
        REPO->>DB: INSERT INTO InspectionPhotos
        APP-->>API: PhotoDto
        API-->>DASH: 201 Created
    end
    INS->>DASH: Enter notes text
    DASH->>API: PATCH /api/v1/inspections/{id} { notes }
    API->>APP: Send(UpdateInspectionNotesCommand)
    APP->>REPO: Update Inspection.Notes
    REPO->>DB: UPDATE Inspections
    INS->>DASH: Click "Mark Inspection Complete"
    DASH->>API: POST /api/v1/inspections/{id}/complete
    API->>APP: Send(CompleteInspectionCommand)
    APP->>REPO: Inspection.CompletedAt = now
    APP->>REPO: Lead.Status = InspectionDone
    REPO->>DB: UPDATE Inspections, UPDATE Leads
    APP->>AUD: LogAsync(InspectionDone)
    APP-->>API: OK
    API-->>DASH: 200 OK
    DASH-->>INS: "Inspection complete — you can now draft the Angebot"
```

---

## 4. Building the Angebot (Draft, Sections, Items, Live Totals)
**Covers:** FR-4.1–FR-4.7

> **Who builds (`ARCHITECTURE_DECISIONS.md` D115).** The diagram's actor is the Inspector, who creates the draft. Since D115 **an Admin may perform every building step shown after creation** — sections, items, the Catalog picker — on any Angebot in `Draft`/`ChangesRequested`; creating and duplicating stay Inspector-only. An Admin's builder writes skip the ownership check and add an `AngebotEditedByAdmin` audit row after the save; an Inspector's do not. **Every building write now also carries `expectedVersion`** (the `version` from the last `GET`), checked after ownership and before the Domain call; a stale one is 409 and nothing is saved.

```mermaid
sequenceDiagram
    actor INS as Inspector
    participant DASH as Dashboard
    participant API as API: AngeboteController
    participant APP as Application
    participant NUM as INumberGeneratorService
    participant DOM as Domain: Angebot Aggregate
    participant REPO as IAngebotRepository
    participant DB as SQL Server
    participant AUD as IAuditService

    Note over INS,DASH: Create the draft
    INS->>DASH: Click "Create Angebot" on Lead (status = InspectionDone)
    DASH->>API: POST /api/v1/leads/{leadId}/angebote { inspectionId? }
    API->>APP: Send(CreateAngebotCommand)
    APP->>REPO: Guard: Lead.Status == InspectionDone (Lead.MarkAngebotInProgress()'s own self-guard)
    APP->>NUM: NextAngebotNumber(year)
    NUM->>DB: UPDATE NumberSequences (atomic increment, inside the same transaction that creates the Angebot)
    NUM-->>APP: "ANG-2026-00042"
    APP->>DOM: Angebot.Create(leadId, inspectionId, number, createdByInspectorId)
    APP->>REPO: AddAsync(angebot)
    REPO->>DB: INSERT INTO Angebote
    APP->>AUD: LogAsync(entityType=Lead, action=AngebotCreated)
    Note right of AUD: Logged against Lead, not Angebot — creating a draft<br/>drives Lead.MarkAngebotInProgress(), a Lead-level<br/>business milestone (Architecture.md §11)
    APP-->>API: AngebotDto { Id, Status=Draft }
    API-->>DASH: 201 Created
    DASH-->>INS: Empty Angebot editor opens

    Note over INS,DASH: Add a Section
    INS->>DASH: Click "Add Section" → "Pos. 3 Vorarbeiten Kellerböden"
    DASH->>API: POST /api/v1/angebote/{id}/sections { title, sortOrder }
    API->>APP: Send(AddAngebotSectionCommand)
    APP->>REPO: GetByIdWithDetailsAsync(angebotId)
    APP->>DOM: angebot.AddSection(title, sortOrder)
    REPO->>DB: INSERT INTO AngebotSections
    APP-->>API: SectionDto
    API-->>DASH: 201 Created

    Note over INS,DASH: Add a Line Item (repeats per item)
    INS->>DASH: Fill item form: description, qty=13.77, unit=m2, unitPrice=18.56, vatRate=19
    DASH->>API: POST /api/v1/angebote/{id}/sections/{sectionId}/items { ... }
    API->>APP: Send(AddAngebotItemCommand)
    APP->>DOM: section.AddItem(description, qty, unit, unitPrice, vatRate)
    DOM->>DOM: item.LineTotal = qty * unitPrice
    DOM->>DOM: section.Subtotal = sum(items.LineTotal)
    DOM->>DOM: angebot.RecalculateTotals()
    Note right of DOM: NetTotal, VAT-by-rate breakdown,<br/>GrossTotal all recomputed here (Architecture §6.1)
    APP->>REPO: SaveChangesAsync (via IUnitOfWork)
    REPO->>DB: INSERT INTO AngebotItems; UPDATE AngebotSections; UPDATE Angebote (cached totals)
    APP-->>API: ItemDto + updated AngebotSummaryDto
    API-->>DASH: 201 Created { item, summary }
    DASH-->>INS: Row appears; section subtotal and grand total update live

    Note over INS,DASH: Add a Line Item FROM the Catalog (faster path — SRS FR-4.8/4.9)
    INS->>DASH: Open Catalog picker, search/select "Bodenbelag trockengepresste Fliesen/Platten…"
    DASH->>API: GET /api/v1/catalog-items?search=...
    API->>APP: Send(SearchCatalogItemsQuery)
    APP-->>API: List of matching CatalogItem
    API-->>DASH: 200 OK
    DASH-->>INS: Form pre-filled with description, specification, unit; Inspector only enters qty + confirms price
    DASH->>API: POST /api/v1/angebote/{id}/sections/{sectionId}/items { catalogItemId, qty, unitPrice, vatRate }
    API->>APP: Send(AddAngebotItemCommand)
    Note right of APP: Same recalculation logic as the custom-item path above
    APP->>DOM: section.AddItem(..., catalogItemId)
    REPO->>DB: INSERT INTO AngebotItems (CatalogItemId set, own copy of description/spec/price — BR-8)
    APP-->>API: ItemDto + updated summary
    API-->>DASH: 201 Created

    Note over INS,DASH: Save a custom item back to the Catalog (grows the Catalog organically — FR-4.10)
    INS->>DASH: After typing a custom item, click "Save as Catalog item"
    DASH->>API: POST /api/v1/angebot-items/{itemId}/save-as-catalog-item
    API->>APP: Send(SaveAngebotItemAsCatalogItemCommand)
    APP->>REPO: AddAsync(CatalogItem { Title, DefaultSpecification, DefaultUnit, SuggestedUnitPrice, CreatedFromAngebotItemId })
    REPO->>DB: INSERT INTO CatalogItems
    APP-->>API: CatalogItemDto
    API-->>DASH: 201 Created
    DASH-->>INS: "Saved — available for future Angebote"

    Note over INS,DASH: Save as Draft (at any point)
    INS->>DASH: Navigate away / click "Save Draft"
    DASH->>API: (No extra call needed — every add/edit above is already persisted)
    DASH-->>INS: "Draft saved automatically"
```

---

## 5. Internal Review Loop (Submit → Review → Approve / Changes Requested)
**Covers:** FR-5.1–FR-5.5

> **D115 additions.** Submit, approve, request changes and the new "return for correction" each carry `expectedVersion` (omitted from the arrows below for readability), so a reviewer acts only on the version they read. **An Admin may submit too**; the audit row then names the Admin and **no review email is sent** (FR-9.2's trigger is an Inspector's submission). The third `alt` branch below is new: the Admin takes the Angebot back to `Draft` to correct it themselves, then submits and approves it again — with no comment and no email to the Inspector.

```mermaid
sequenceDiagram
    actor INS as Inspector
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: AngeboteController
    participant APP as Application
    participant REPO as IAngebotRepository
    participant DB as SQL Server
    participant AUD as IAuditService
    participant MAIL as IEmailSender

    INS->>DASH: Click "Submit for Review"
    DASH->>API: POST /api/v1/angebote/{id}/submit-for-review
    API->>APP: Send(SubmitAngebotForReviewCommand)
    APP->>REPO: Guard: Angebot.Status == Draft, has >= 1 section/item
    APP->>REPO: Angebot.Status = InReview
    REPO->>DB: UPDATE Angebote
    APP->>AUD: LogAsync(SubmittedForReview, by=Inspector)
    APP->>MAIL: Notify Admin "Angebot ANG-2026-00042 ready for review"
    APP-->>API: OK
    API-->>DASH: 200 OK
    DASH-->>INS: Status badge → "In Review"

    AD->>DASH: Open Angebot in review
    AD->>DASH: Reads sections/items/totals

    alt Admin requests changes
        AD->>DASH: Click "Request Changes", enters comment
        DASH->>API: POST /api/v1/angebote/{id}/request-changes { comment }
        API->>APP: Send(RequestAngebotChangesCommand)
        APP->>REPO: Angebot.Status = ChangesRequested
        REPO->>DB: UPDATE Angebote
        APP->>REPO: AddAsync(AngebotReviewComment { comment, byAdmin })
        REPO->>DB: INSERT INTO AngebotReviewComments
        APP->>AUD: LogAsync(ChangesRequested)
        APP->>MAIL: Notify Inspector with comment
        APP-->>API: OK
        API-->>DASH: 200 OK
        DASH-->>AD: Status → "Changes Requested"
        Note over INS,DASH: Inspector edits (see Diagram 4), then submits again
        INS->>DASH: Edit items, click "Submit for Review" again
        Note over INS,AD: Loop repeats until Admin approves
    else Admin returns it for correction (D115)
        AD->>DASH: Click "Zur Korrektur zurückholen", confirms (dialog names the author)
        DASH->>API: POST /api/v1/angebote/{id}/return-for-correction { expectedVersion }
        API->>APP: Send(ReturnAngebotForCorrectionCommand)
        APP->>REPO: Angebot.ReturnForCorrection() — InReview → Draft
        REPO->>DB: UPDATE Angebote ... WHERE Version = @expected
        APP->>AUD: LogAsync(AngebotReturnedForCorrection, by=Admin)
        APP-->>API: OK (no comment, no email)
        API-->>DASH: 200 OK
        AD->>DASH: Corrects items (Diagram 4, audited as AngebotEditedByAdmin)
        AD->>DASH: Submits (no review email), then approves — self-approval allowed
    else Admin approves
        AD->>DASH: Click "Approve & Send to Customer"
        DASH->>API: POST /api/v1/angebote/{id}/approve
        API->>APP: Send(ApproveAngebotCommand)
        APP->>REPO: Angebot.Status = ApprovedInternally
        REPO->>DB: UPDATE Angebote
        APP->>AUD: LogAsync(ApprovedInternally, by=Admin)
        APP-->>API: OK
        API-->>DASH: 200 OK
        Note over AD,DASH: Continues directly into Diagram 6 (Send)
    end
```

---

## 6. Sending the Angebot & Customer Decision (Token Link)
**Covers:** FR-6.1–FR-6.6

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: AngeboteController / PublicController
    participant APP as Application
    participant TOK as ITokenLinkService
    participant REPO as IAngebotRepository / ITokenLinkRepository
    participant DB as SQL Server
    participant AUD as IAuditService
    participant MAIL as IEmailSender
    actor L as Lead (Customer)
    participant WS as Website (Token-Link Pages)

    Note over AD,DASH: Trigger send (auto-continues from Approve, or explicit click)
    AD->>DASH: Click "Send to Customer" (if not auto-triggered)
    DASH->>API: POST /api/v1/angebote/{id}/send
    API->>APP: Send(SendAngebotCommand)
    APP->>TOK: GenerateToken(entityType=Angebot, entityId, expiresIn=30 days)
    TOK->>TOK: token = CryptoRandom(32 bytes, URL-safe)
    TOK->>REPO: AddAsync(TokenLink { EntityType, EntityId, Token, ExpiresAt })
    REPO->>DB: INSERT INTO TokenLinks
    APP->>REPO: Angebot.Status = Sent, Angebot.SentAt = now
    REPO->>DB: UPDATE Angebote
    Note over APP,MAIL: By WhatsApp (D163) no email is sent: the Admin reads the message<br/>from GET /angebote/{id}/whatsapp-message and sends it from WhatsApp
    APP->>MAIL: SendAsync(template=AngebotReady, to=Lead.Email, link="https://.../angebot/{token}")
    MAIL-->>APP: Sent
    APP-->>API: OK
    API-->>DASH: 200 OK
    DASH-->>AD: Status → "Sent"
    MAIL--)L: Email: "Your quote is ready — view here", with the PDF attached (D155)

    Note over L,WS: Customer opens the link (no login)
    L->>WS: GET /angebot/{token}
    WS->>API: GET /api/v1/public/angebote/{token}
    API->>APP: Send(GetAngebotByTokenQuery)
    APP->>REPO: Find TokenLink by token
    alt Token invalid / expired / already used
        APP-->>API: 404 / 410 Gone
        API-->>WS: Error response
        WS-->>L: "This link is no longer valid, please contact us"
    else Token valid
        APP->>REPO: Load Angebot (sections, items, totals) read-only
        APP-->>API: AngebotPublicViewDto
        API-->>WS: 200 OK
        WS-->>L: Renders read-only Angebot (sections, VAT breakdown, grand total)

        L->>WS: Click "Angebot verbindlich annehmen" (one click, D156), or reject with an optional reason
        WS->>API: POST /api/v1/public/angebote/{token}/decision { decision }
        API->>APP: Send(RecordAngebotDecisionCommand)
        APP->>REPO: TokenLink.MarkUsed() (BR-4 guard lives in the aggregate)
        APP->>REPO: Angebot.RecordCustomerApproval() | RecordCustomerRejection()
        APP->>REPO: Lead.MarkWon() | MarkLost()
        REPO->>DB: ONE SaveChanges — TokenLinks, Angebote and Leads together (StateMachine §5)
        APP->>AUD: LogAsync(AngebotCustomerApproved/Rejected, entity=Lead, by=null)
        APP->>MAIL: Notify Admin of decision
        APP-->>API: OK
        API-->>WS: 200 OK
        WS-->>L: "Thank you — we've recorded your decision"
        MAIL--)AD: Email: "Lead X approved/rejected Angebot ANG-2026-00042"
    end
```

---

## 7. Converting an Approved Angebot into a Project
**Covers:** FR-7.1

> **Corrected in Phase 6.** This diagram previously also set `Lead.Status = Won` here, creating a
> second path to that state and contradicting `StateMachine.md` §5 ("Lead.Status is only set to
> `Won` inside the same transaction as the Angebot decision handler"). The Lead reaches `Won` in §6,
> when the customer approves; by the time a Project is created it is already there. §6's own step
> list was corrected at the same time — it referenced `DecisionResult`, a property removed from the
> Domain entirely by D16 and from `ERD.md` by D41, and a `Won-pending` Lead status that has never
> existed in `LeadStatus`.

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: ProjectsController
    participant APP as Application
    participant REPO as IProjectRepository / ICustomerRepository / IAngebotRepository
    participant DB as SQL Server
    participant AUD as IAuditService

    Note over AD,DASH: Only reachable when Angebot.Status == CustomerApproved
    AD->>DASH: Open approved Angebot, click "Convert to Project"
    DASH->>API: POST /api/v1/angebote/{id}/convert-to-project
    API->>APP: Send(ConvertAngebotToProjectCommand)
    APP->>REPO: Guard: Angebot.Status == CustomerApproved
    APP->>REPO: Find or create Customer from Lead's contact details
    REPO->>DB: INSERT INTO Customers (if new)
    APP->>REPO: AddAsync(Project { CustomerId, AngebotId, AgreedTotal = Angebot.GrossTotal, Status = Active })
    REPO->>DB: INSERT INTO Projects
    Note over APP,DB: Lead.Status is NOT touched here — it already became Won in §6's decision handler
    APP->>AUD: LogAsync(ProjectCreated, by=Admin)
    APP-->>API: ProjectDto
    API-->>DASH: 201 Created
    DASH-->>AD: Redirects to new Project detail page
```

---

## 8. Creating & Splitting Invoices
**Covers:** FR-8.1, FR-8.2

> **Corrected in the Phase 8 completion sweep.** The balance query is named
> `GetProjectInvoiceBalanceQuery`; this diagram, `BusinessRules.md` BR-3 and `PROJECT_ROADMAP.md`
> all called it `GetRemainingInvoiceBalanceQuery`, which was never built under that name. The
> shipped class name is authoritative and nothing about the behaviour changed.

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: InvoicesController
    participant APP as Application
    participant NUM as INumberGeneratorService
    participant REPO as IInvoiceRepository / IProjectRepository
    participant DB as SQL Server

    AD->>DASH: Open Project, click "Add Invoice"
    DASH->>API: GET /api/v1/projects/{id}/invoice-balance
    API->>APP: Send(GetProjectInvoiceBalanceQuery)
    APP->>REPO: remaining = Project.AgreedTotal - SUM(existing Invoices.GrossAmount)
    APP-->>API: { agreedTotal, alreadyInvoiced, remaining }
    API-->>DASH: 200 OK
    DASH-->>AD: Shows "€25,673.36 agreed / €0 invoiced / €25,673.36 remaining"

    AD->>DASH: Enter first invoice: amount = €8,000 (e.g. project start)
    DASH->>API: POST /api/v1/projects/{id}/invoices { grossAmount, dueDate, description, servicePeriodStart?, servicePeriodEnd? }
    API->>APP: Send(CreateInvoiceCommand)
    APP->>NUM: NextInvoiceNumber(year)
    NUM->>DB: UPDATE NumberSequences (atomic)
    NUM-->>APP: "RE-2026-00017"
    APP->>APP: Invoice.Create(gross, Angebot.VatBreakdown, description, period) — the Invoice splits the gross per rate itself (D111)
    APP->>REPO: AddAsync(Invoice { ProjectId, Number, Description, VatLines[], NetAmount, VatAmount, GrossAmount, Status=Draft })
    REPO->>DB: INSERT INTO Invoices, InvoiceVatLines
    APP-->>API: InvoiceDto
    API-->>DASH: 201 Created
    DASH-->>AD: Invoice appears under Project; remaining balance updates
    Note over AD,DASH: Repeats for each additional invoice (BR-3: warn if sum != AgreedTotal)
```

---

## 9. Sending an Invoice & Recording Payment
**Covers:** FR-8.3, FR-8.4

> **Phase 14 Slice 3a (D113, BR-15) — as built, the PDF now exists, in this order:** load the
> Invoice, Project and Customer → compute the storage key → `Invoice.Send(key)` (the Domain guard
> runs first, Architecture §9) → assemble and render the PDF → write it to `IFileStorage` → stage the
> `TokenLink` → **one** `SaveChangesAsync` for the Invoice and the link (not cancellable by the
> request; only a lost concurrency race removes the file — any other commit failure keeps it, since
> the row may have committed) → audit → email with **the same bytes** attached. The diagram's order (PDF before
> the status change) is superseded by that one. A missing customer address is a 409 before anything
> is written; a missing company identity is a 500. The Admin's download, `GET
> /api/v1/invoices/{id}/document`, serves the archive. The note below is kept as written in Phase 8.
>
> **Phase 14 Slice 3b (D114): the `WS` lane is built.** The customer's link opens
> `/invoice/{token}`, which reads `GET /api/v1/public/invoices/{token}` server-side and shows the
> amounts and the status: Open with its due date, Paid, or Void as cancelled. It carries **no bank
> details** (G-5 is unchanged), so the diagram's "Shows amount, due date, bank details" is two-thirds
> true. When `documentAvailable` is true, the page links `/invoice/{token}/pdf`. That route asks
> `GET /api/v1/public/invoices/{token}/document`, which reads the archive with
> `IFileStorage.OpenReadAsync` and never renders. The Website buffers the response, checks its type,
> signature and size, and passes the bytes on as an attachment. Neither request consumes the link.
> The extra lane is drawn at the end of the diagram.
>
> **Reconciliation note, added in the Phase 8 completion sweep.** The `IPdfGenerator` participant
> and its `GenerateAsync` step below are **deferred design intent, not implemented behaviour**.
> Phase 8 decision **G-4** rejected a PDF generator outright — not even a placeholder abstraction —
> and `PROJECT_ROADMAP.md` **Phase 14** owns PDF generation. `SendInvoiceCommandHandler` issues the
> token link and emails it; **no PDF is generated and none is attached.** FR-8.3 offers "token link,
> by email as a PDF, or both", and the link alone satisfies it. Two further gaps the diagram
> implies but does not provide: **bank details** on the customer's page (G-5 — no document defines
> where the company's IBAN/BIC live) and A4's "Download PDF". Both are recorded, neither is built.
> The mark-paid segment is accurate as drawn, except that the `Payment` is created *by*
> `Invoice.MarkPaid` inside the aggregate rather than added independently, and Phase 8 records
> **full payment only** — the `Payment` always carries the Invoice's own gross.

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: InvoicesController / PublicController
    participant APP as Application
    participant TOK as ITokenLinkService
    participant PDF as IPdfGenerator
    participant MAIL as IEmailSender
    participant REPO as IInvoiceRepository
    participant DB as SQL Server
    actor C as Customer
    participant WS as Website (Token-Link Pages)

    AD->>DASH: Click "Send Invoice"
    DASH->>API: POST /api/v1/invoices/{id}/send
    API->>APP: Send(SendInvoiceCommand)
    APP->>PDF: GenerateAsync(invoiceData)
    PDF-->>APP: PDF bytes
    APP->>TOK: GenerateToken(entityType=Invoice, entityId)
    TOK->>DB: INSERT INTO TokenLinks
    APP->>REPO: Invoice.Status = Sent
    REPO->>DB: UPDATE Invoices
    Note over APP,MAIL: By WhatsApp (D163) no email is sent: the Admin reads the message<br/>from GET /invoices/{id}/whatsapp-message and sends it from WhatsApp
    APP->>MAIL: SendAsync(to=Customer.Email, attachment=PDF, link="https://.../invoice/{token}")
    APP-->>API: OK
    API-->>DASH: 200 OK
    MAIL--)C: Email with invoice PDF + payment instructions + view link

    Note over C,WS: Customer pays by bank transfer/cash, outside the system
    C->>WS: (Optional) Opens link to review invoice details
    WS->>API: GET /api/v1/public/invoices/{token}
    API-->>WS: Read-only invoice view
    WS-->>C: Shows amount, due date, bank details

    Note over C,WS: Phase 14 Slice 3b (D114) — the archived PDF, never re-rendered, link never consumed
    C->>WS: (Optional) Clicks "Rechnung als PDF herunterladen" → /invoice/{token}/pdf
    WS->>API: GET /api/v1/public/invoices/{token}/document
    API-->>WS: The archived bytes (application/pdf) — or 404 / 410 / 409 (no archive)
    WS-->>C: The PDF as an attachment, after type, signature and size checks — or a German status page

    Note over AD,DASH: Once payment is confirmed manually (bank statement, etc.)
    AD->>DASH: Open Invoice, click "Mark as Paid"
    AD->>DASH: Enter payment date + method (Bank Transfer / Cash / Other)
    DASH->>API: POST /api/v1/invoices/{id}/mark-paid { paidAt, method }
    API->>APP: Send(RecordPaymentCommand)
    APP->>REPO: AddAsync(Payment { InvoiceId, Amount, Method, PaidAt })
    REPO->>DB: INSERT INTO Payments
    APP->>REPO: Invoice.Status = Paid
    REPO->>DB: UPDATE Invoices
    APP-->>API: OK
    API-->>DASH: 200 OK
    DASH-->>AD: Invoice shows "Paid" — Project balance updates
```

---

## 10. Project Completion
**Covers:** FR-7.3, FR-8.6

> **Corrected in Phase 8 Slice 6.** The `alt Any invoice not Paid` branch below reads as though a
> `Void` Invoice would block completion, which contradicts both `StateMachine.md` §4.3 (`Paid` **or
> `Void`**) and §3.4. The implemented guard is §4.3's, reconciled in `StateMachine.md` §4.4:
> **`Draft`, `Sent` and `Overdue` block; `Paid` and `Void` do not**, and a Project with **no
> Invoices at all** is also blocked. Read the `alt` below as "any invoice unsettled". Two further
> points this diagram does not show: an `AuditLog` step follows every successful completion (not
> only the override), and `forceOverride` supplied when nothing is blocking is refused with 400
> rather than completing silently.

```mermaid
sequenceDiagram
    actor AD as Admin
    participant DASH as Dashboard
    participant API as API: ProjectsController
    participant APP as Application
    participant REPO as IProjectRepository / IInvoiceRepository
    participant DB as SQL Server

    AD->>DASH: Open Project, click "Mark as Completed"
    DASH->>API: POST /api/v1/projects/{id}/complete
    API->>APP: Send(CompleteProjectCommand)
    APP->>REPO: Load all Invoices for Project
    alt Any invoice not Paid
        APP-->>API: 409 Conflict "Unpaid invoices remain" (unless AD passes forceOverride + reason)
        API-->>DASH: Error / confirmation prompt
        DASH-->>AD: "2 invoices are still unpaid — override?"
        opt Admin confirms override
            AD->>DASH: Confirm with reason
            DASH->>API: POST /api/v1/projects/{id}/complete { forceOverride: true, reason }
            API->>APP: Send(CompleteProjectCommand, override)
            APP->>REPO: Project.Status = Completed
            REPO->>DB: UPDATE Projects
        end
    else All invoices Paid
        APP->>REPO: Project.Status = Completed
        REPO->>DB: UPDATE Projects
        APP-->>API: OK
        API-->>DASH: 200 OK
        DASH-->>AD: Project marked "Completed"
    end
```

---

## 11. Admin / Inspector Authentication
**Covers:** FR-10.1–FR-10.3

```mermaid
sequenceDiagram
    actor U as Admin / Inspector
    participant DASH as Dashboard
    participant API as API: AuthController
    participant ID as ASP.NET Core Identity
    participant JWT as JWT Issuer
    participant DB as SQL Server

    U->>DASH: Enter email + password
    DASH->>API: POST /api/v1/auth/login { email, password }
    API->>ID: CheckPasswordAsync(user, password)
    ID->>DB: SELECT User by email
    alt Invalid credentials
        ID-->>API: Failed (increments lockout counter)
        API-->>DASH: 401 Unauthorized
        DASH-->>U: "Invalid email or password"
    else Valid credentials
        ID-->>API: Success, user + role claim (Admin/Inspector)
        API->>JWT: Issue access token (short-lived) + refresh token
        JWT-->>API: Tokens
        API-->>DASH: 200 OK { accessToken, refreshToken }
        DASH->>DASH: Store tokens, redirect to role-appropriate dashboard view
    end
```

---

## 12. Token Validation Detail (Cross-cutting)
**Covers:** Architecture §7.2 (referenced by Diagrams 6 and 9)

> **Corrected in the Phase 8 completion sweep.** `ValidateTokenLinkHandler` — drawn below as a
> participant and formerly cited by `BusinessRules.md` BR-4 as BR-4's enforcer — **was never built,
> and is not required.** The checks are inlined in each of the three handlers that need them:
> `GetPublicAngebotByTokenQueryHandler`, `GetPublicInvoiceByTokenQueryHandler` and
> `RecordAngebotDecisionCommandHandler`. Read this diagram as *the checks each handler performs*,
> not as a shared component. **Do not create the handler**: the three call sites want different
> outcomes, so a shared abstraction would need a flag argument to express BR-4's asymmetry, and
> `CLAUDE.md` §4/§9's stance is against abstractions built for symmetry. This is a documentation
> correction, **not** a recorded implementation gap.
>
> **BR-4's asymmetry, precisely:** the `UsedAt` check applies to *decision-type actions only*.
> `RecordAngebotDecisionCommandHandler` refuses an already-used link (409) and consumes the link in
> the same transaction as the decision. Both read endpoints deliberately skip the check, because
> BR-4 states outright that "viewing (read-only) remains allowed". **An Invoice link is never
> consumed at all** — `PermissionMatrix.md` §7 grants the customer viewing only, so no Invoice
> decision action exists.

```mermaid
sequenceDiagram
    participant API as API: PublicController
    participant APP as Application: ValidateTokenLinkHandler
    participant REPO as ITokenLinkRepository
    participant DB as SQL Server

    API->>APP: ValidateToken(token, expectedEntityType)
    APP->>REPO: FindByTokenAsync(token)
    REPO->>DB: SELECT * FROM TokenLinks WHERE Token = @token
    alt Not found
        APP-->>API: NotFound
    else Found
        APP->>APP: Check EntityType matches expected
        APP->>APP: Check ExpiresAt > now
        APP->>APP: Check UsedAt == null (for decision-type actions only)
        alt Any check fails
            APP-->>API: Gone / Forbidden (specific reason)
        else All checks pass
            APP-->>API: Valid — return EntityId to caller
        end
    end
```
