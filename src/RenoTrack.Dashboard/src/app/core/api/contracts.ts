/**
 * The backend's wire contracts, transcribed from the C# DTOs they mirror.
 *
 * **The only place backend shapes are allowed to appear.** Screens hold their own view models and a
 * service maps between the two, so a DTO change lands in one mapper rather than in every template
 * that happened to read a field.
 *
 * Enums arrive as **names, not ordinals** (`JsonStringEnumConverter`, D61), so the string unions
 * below are the real wire values.
 */

/** `PagedResult<T>` — `totalCount` is every matching row, not just this page's. */
export interface PagedResult<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
}

export const PAGE_SIZE_DEFAULT = 25;
export const PAGE_SIZE_MAX = 100;

// ---- Auth ---------------------------------------------------------------------------------------

export interface AuthResponseDto {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: string;
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: string;
  readonly userId: number;
  readonly name: string;
  readonly email: string;
  /** Exactly the two Identity role names. */
  readonly role: 'Admin' | 'Inspector';
  /**
   * The account must change its password before doing anything else (D117). While it is `true` the
   * server refuses every authenticated business endpoint except the password change and refresh,
   * so the Dashboard routes to `/konto/passwort` rather than rendering screens that would 403.
   */
  readonly mustChangePassword: boolean;
}

// ---- Staff accounts (D117, PermissionMatrix.md §8) ---------------------------------------------

/**
 * The role an account holds, as the server derives it. `Unassigned` is an account holding neither
 * role — reachable only through a broken provisioning step, and never manageable from here.
 */
export type StaffRoleDto = 'Unassigned' | 'Inspector' | 'Admin';

/** One staff account. Carries no password, hash, stamp or token — by contract, not by omission. */
export interface StaffAccountDto {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly role: StaffRoleDto;
  readonly isActive: boolean;
  readonly mustChangePassword: boolean;
  readonly createdAt: string;
}

/** What an Inspector still has open — shown before deactivation so the Admin decides knowingly. */
export interface InspectorOpenWorkDto {
  readonly openLeads: number;
  readonly openInspections: number;
  readonly activeAngebote: number;
}

/** `DELETE /api/v1/users/{id}`: whether the Inspector was deleted outright or kept hidden for their history. */
export interface RemoveStaffAccountResultDto {
  readonly deleted: boolean;
}

/** `POST /api/v1/users/inspectors`. The role is fixed by the endpoint, never sent. */
export interface CreateInspectorAccountRequestDto {
  readonly name: string;
  readonly email: string;
  readonly temporaryPassword: string;
}

/** `POST /api/v1/users/{id}/password-reset`. */
export interface ResetStaffPasswordRequestDto {
  readonly temporaryPassword: string;
}

/** `PUT /api/v1/account/password` — the caller's own account, identified by the token alone. */
export interface ChangeOwnPasswordRequestDto {
  readonly currentPassword: string;
  readonly newPassword: string;
}

// ---- Leads --------------------------------------------------------------------------------------

export const LEAD_STATUSES = [
  'New',
  'InspectionScheduled',
  'InspectionDone',
  'AngebotInProgress',
  'AngebotSent',
  'Won',
  'Lost',
  'Disqualified',
] as const;

export type LeadStatusDto = (typeof LEAD_STATUSES)[number];

/** `Won`, `Lost` and `Disqualified` are terminal (`StateMachine.md` §1.4) — history, not work. */
export const TERMINAL_LEAD_STATUSES: readonly LeadStatusDto[] = ['Won', 'Lost', 'Disqualified'];

/** Why an enquiry is not pursued (BR-16). A closed set: the server has no "other" and no free text. */
export const LEAD_DISQUALIFICATION_REASONS = [
  'SpamOrInvalid',
  'Duplicate',
  'Unreachable',
  'CustomerWithdrew',
  'DeclinedByCompany',
] as const;

export type LeadDisqualificationReasonDto = (typeof LEAD_DISQUALIFICATION_REASONS)[number];

export type LeadSourceDto = 'Website' | 'Phone' | 'Email' | 'Kleinanzeigen';

/**
 * The sources an Admin may choose when logging a Lead by hand (FR-2.1).
 *
 * Narrower than {@link LeadSourceDto} on purpose, mirroring the server's own `ManualLeadSource`:
 * `Website` is not expressible, so the manual path can never claim an enquiry arrived through a
 * form nobody filled in — which would fire FR-9.2's new-website-Lead notification (D86).
 */
export const MANUAL_LEAD_SOURCES = ['Phone', 'Email', 'Kleinanzeigen'] as const;

export type ManualLeadSourceDto = (typeof MANUAL_LEAD_SOURCES)[number];

export interface LeadDto {
  readonly id: number;
  readonly name: string;
  /** Null for a Lead entered without it (a Kleinanzeigen enquiry often has a name only). */
  readonly phone: string | null;
  /** Null like {@link phone}. RenoTrack cannot email the Angebot until it is known. */
  readonly email: string | null;
  readonly address: string | null;
  readonly notes: string | null;
  readonly source: LeadSourceDto;
  readonly status: LeadStatusDto;
  readonly assignedInspectorId: number | null;
  readonly createdAt: string;

  /** Both set only on a `Disqualified` Lead. */
  readonly disqualificationReason: LeadDisqualificationReasonDto | null;
  readonly disqualifiedAt: string | null;
}

// ---- Angebote -----------------------------------------------------------------------------------

export const ANGEBOT_STATUSES = [
  'Draft',
  'InReview',
  'ChangesRequested',
  'ApprovedInternally',
  'Sent',
  'CustomerApproved',
  'CustomerRejected',
  'Superseded',
] as const;

export type AngebotStatusDto = (typeof ANGEBOT_STATUSES)[number];

export interface AngebotListItemDto {
  readonly id: number;
  readonly angebotNumber: string;
  readonly leadId: number;
  readonly leadName: string;
  readonly status: AngebotStatusDto;
  readonly netTotal: number;
  readonly grossTotal: number;
  readonly createdByInspectorId: number;
  readonly createdAt: string;
  readonly sentAt: string | null;
  readonly decisionAt: string | null;
}

/**
 * How long a sent quote waits before somebody should ask, mirrored from `AngebotFollowUp.WaitingDays`
 * (D130). Only for wording: which quotes are due is the server's answer (`followUpDue`).
 */
export const FOLLOW_UP_DAYS = 7;

/**
 * The header-only shape every Angebot *command* returns (`AngebotDto`).
 *
 * Deliberately not the same type as the detail read: the backend keeps them apart because a
 * transition response has no reason to serialise the whole tree (CLAUDE.md §7), and mirroring that
 * split here is what stops a screen assuming `sections` exists on a value that never carries it.
 */
export interface AngebotHeaderDto {
  readonly id: number;
  readonly leadId: number;
  readonly inspectionId: number | null;
  readonly angebotNumber: string;
  readonly status: AngebotStatusDto;
  readonly createdByInspectorId: number;
  readonly reviewedByAdminId: number | null;
  readonly sentAt: string | null;
  readonly decisionAt: string | null;
  readonly createdAt: string;
  readonly netTotal: number;
  readonly grossTotal: number;
  /** D115 — see {@link AngebotDetailDto.version}. */
  readonly version: number;
}

/**
 * The four German VAT rates (`VatRate`), as **names** on the wire and percentages on screen.
 *
 * The enum's underlying values already *are* the percentages server-side, but `JsonStringEnumConverter`
 * (D61) sends the name — so the percentage a document must show is reconstructed here rather than
 * parsed out of a label.
 */
export const VAT_RATES = [
  { value: 'Standard', percent: 19 },
  { value: 'Sixteen', percent: 16 },
  { value: 'Reduced', percent: 7 },
  { value: 'Zero', percent: 0 },
] as const;

export type VatRateDto = (typeof VAT_RATES)[number]['value'];

export const VAT_PERCENT: Readonly<Record<VatRateDto, number>> = {
  Standard: 19,
  Sixteen: 16,
  Reduced: 7,
  Zero: 0,
};

/**
 * The five standard `ItemUnit` codes.
 *
 * `ItemUnit.FromCode` accepts anything else as a *custom* unit, which is why the builder offers a
 * free-text option alongside these rather than a closed dropdown — the Domain's own contract is open.
 */
export const STANDARD_UNITS = ['m2', 'Stk', 'lfm', 'pauschal', 'm'] as const;

export interface ItemDto {
  readonly id: number;
  readonly catalogItemId: number | null;
  readonly description: string;
  readonly specification: string | null;
  readonly quantity: number;
  readonly unit: string;
  readonly unitPrice: number;
  readonly vatRate: VatRateDto;
  readonly lineTotal: number;

  /**
   * Whether a Catalog entry has already been created *from* this line (FR-4.10).
   *
   * **The opposite direction to `catalogItemId`, and not interchangeable with it.** That field
   * means the line was created *from* the Catalog (BR-8). A line can carry either, both or
   * neither — using `catalogItemId` to decide whether to offer "save as Catalog item" is what left
   * the action on offer after it had already been used.
   */
  readonly savedToCatalog: boolean;
}

export interface SectionDetailDto {
  readonly id: number;
  readonly title: string;
  readonly sortOrder: number;
  readonly subtotal: number;
  readonly items: readonly ItemDto[];
}

/** One row of the "zzgl. X % MwSt" breakdown — computed, never stored (Architecture.md §6.1). */
export interface VatBreakdownLineDto {
  readonly rate: VatRateDto;
  readonly netAmount: number;
  readonly vatAmount: number;
}

/** The full document: header, the section/item tree, and the VAT breakdown (Wireframes D1/D3). */
export interface AngebotDetailDto {
  readonly id: number;
  readonly leadId: number;
  readonly inspectionId: number | null;
  readonly angebotNumber: string;
  readonly status: AngebotStatusDto;
  readonly createdByInspectorId: number;
  readonly reviewedByAdminId: number | null;
  readonly sentAt: string | null;
  readonly decisionAt: string | null;

  /**
   * FR-6.3's optional reason a customer may give when rejecting (D98).
   *
   * `null` whenever none was given, and on every approval — there is no sentinel, so the screen
   * renders nothing rather than captioning an absence. Deliberately absent from the public
   * customer contract: the customer writes it, staff read it here.
   */
  readonly decisionReason: string | null;
  readonly createdAt: string;
  readonly netTotal: number;
  readonly grossTotal: number;
  readonly vatBreakdown: readonly VatBreakdownLineDto[];
  readonly sections: readonly SectionDetailDto[];

  /**
   * The Angebot's concurrency version (**D115**) — opaque, compared for equality only.
   *
   * Every versioned write sends back the value from the latest read as `expectedVersion`; a stale
   * one is refused with 409, so a screen loaded before someone else's change can never silently
   * overwrite it. Always taken from this read, never from a command response (D81).
   */
  readonly version: number;
  /** "Angebot überarbeiten": the Angebot this one replaces, if it is a revision. */
  readonly revisesAngebotId?: number | null;
  readonly revisesAngebotNumber?: string | null;
  /** The revision that replaced this Angebot, once it is `Superseded`. */
  readonly supersededByAngebotId?: number | null;
  readonly supersededByAngebotNumber?: string | null;
  /** The Project this quote became, once it was converted. */
  readonly projectId?: number | null;
}

/** What a section/item removal returns — the refreshed header totals, not the tree. */
export interface AngebotSummaryDto {
  readonly id: number;
  readonly angebotNumber: string;
  readonly status: AngebotStatusDto;
  readonly netTotal: number;
  readonly grossTotal: number;
  /** D115 — the version after this write. The screen still re-reads (D81). */
  readonly version: number;
}

export interface SectionDto {
  readonly id: number;
  readonly title: string;
  readonly sortOrder: number;
  readonly subtotal: number;
}

export interface AddAngebotItemResult {
  readonly item: ItemDto;
  readonly summary: AngebotSummaryDto;
}

/** The internal review log (SRS FR-5.4) — append-only, oldest first. */
export interface AngebotReviewCommentDto {
  readonly id: number;
  readonly angebotId: number;
  readonly adminUserId: number;
  readonly comment: string;
  readonly createdAt: string;
}

// ---- Catalog ------------------------------------------------------------------------------------

/**
 * What a Catalog create/update sends, as distinct from what a read returns.
 *
 * `defaultUnitCode` rather than `defaultUnit`: a unit is a value object addressed by its code on
 * the way in (`ItemUnit.FromCode`) and resolved on the way out. Naming the write shape separately
 * is what stops the read DTO's field name being sent by mistake — which is exactly the 400 this
 * type was introduced to prevent.
 *
 * The code itself is **not** restricted to `STANDARD_UNITS`: `ItemUnit` is a deliberately open
 * value object, so anything outside the five standard codes becomes a custom unit rather than an
 * error. The form offers the standard codes for convenience and a free-text escape hatch for the
 * rest, exactly as the Angebot line-item form does.
 */
export interface CatalogItemWrite {
  readonly title: string;
  readonly defaultUnitCode: string;
  readonly suggestedUnitPrice: number;
  readonly defaultSpecification: string | null;
}

export interface CatalogItemDto {
  readonly id: number;
  readonly title: string;
  readonly defaultSpecification: string | null;
  readonly defaultUnit: string;
  readonly suggestedUnitPrice: number;
  readonly createdFromAngebotItemId: number | null;
  readonly isRetired: boolean;
  readonly createdAt: string;
}

// ---- Invoices -----------------------------------------------------------------------------------

/**
 * The statuses an invoice can really be in, for the filter. The server's enum also has `Overdue`, which
 * nothing ever sets: being overdue is derived from the due date ({@link InvoiceListItemDto.isOverdue}).
 */
export const INVOICE_STATUSES = ['Draft', 'Sent', 'Paid', 'Void'] as const;

export type InvoiceStatusDto = (typeof INVOICE_STATUSES)[number] | 'Overdue';

export interface InvoiceListItemDto {
  readonly id: number;
  readonly invoiceNumber: string;
  readonly projectId: number;
  readonly customerId: number;
  readonly customerName: string;
  readonly status: InvoiceStatusDto;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly netAmount: number;
  readonly vatAmount: number;
  readonly grossAmount: number;
  readonly paidAt: string | null;
  readonly voidReason: string | null;
  /** Sent and past its due date on today's date in Germany, as the server judges it. */
  readonly isOverdue: boolean;
}

/**
 * One rate's share of an Invoice, as the Invoice aggregate calculated it (D111). Read-only: no
 * request shape carries one, because the server — never this screen — splits the gross by rate.
 */
export interface InvoiceVatLineDto {
  readonly rate: VatRateDto;
  readonly netAmount: number;
  readonly vatAmount: number;
}

/** What every Invoice *command* returns. Carries no customer name — the list read supplies that. */
export interface InvoiceDto {
  readonly id: number;
  readonly projectId: number;
  readonly invoiceNumber: string;
  readonly issueDate: string;
  readonly dueDate: string;
  readonly status: InvoiceStatusDto;
  readonly netAmount: number;
  readonly vatAmount: number;
  readonly grossAmount: number;
  readonly voidReason: string | null;
  /** What the invoice bills for. Empty only on an invoice created before Phase 14 Slice 2. */
  readonly description: string;
  /** ISO calendar dates (`yyyy-MM-dd`), present only when the Admin gave a service date/period. */
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
  readonly vatLines: readonly InvoiceVatLineDto[];
  /**
   * Whether the PDF issued at send time was archived (Phase 14 Slice 3a, D113). The storage key is
   * never sent: the file is fetched by invoice id through `GET /api/v1/invoices/{id}/document`.
   */
  readonly hasDocument: boolean;
}

/**
 * The body of `POST /api/v1/projects/{id}/invoices` — its own type because it is deliberately
 * not a subset of {@link InvoiceDto} (CLAUDE.md §23).
 *
 * **There is no net amount, VAT amount, rate or line here, and there must never be** (D111). The
 * Admin decides how much this invoice bills; the Invoice aggregate splits it across the originating
 * Angebot's rates. Dates are ISO calendar dates; an absent service period is `null`, never assumed.
 */
export interface CreateInvoiceRequestDto {
  readonly grossAmount: number;
  readonly dueDate: string;
  readonly description: string;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
}

/**
 * The longest invoice description the server accepts, mirrored from `Invoice.MaxDescriptionLength`
 * (D111). The form enforces it so an Admin is told at the field, not by a 400 — the same reason
 * `PAGE_SIZE_MAX` and `MAX_SCHEDULE_WINDOW_DAYS` are mirrored, and pinned by a test like them.
 */
export const INVOICE_DESCRIPTION_MAX = 500;

/** `PaymentMethod` — Phase 8 records full payment only, so no amount accompanies it. */
export const PAYMENT_METHODS = ['BankTransfer', 'Cash', 'Other'] as const;

export type PaymentMethodDto = (typeof PAYMENT_METHODS)[number];

/**
 * The receivables position (D125). A draft is not a claim, so it is never part of open, overdue or
 * issued. Open and overdue look at every issued invoice; issued, paid and voided at the invoices issued
 * in {@link year}.
 */
export interface ReceivablesSummaryDto {
  readonly year: number;
  readonly draftGross: number;
  readonly draftCount: number;
  readonly openGross: number;
  readonly openCount: number;
  readonly overdueGross: number;
  readonly overdueCount: number;
  readonly issuedGross: number;
  readonly issuedCount: number;
  readonly paidGross: number;
  readonly voidedGross: number;
}

// ---- Projects -----------------------------------------------------------------------------------

export const PROJECT_STATUSES = ['Active', 'OnHold', 'Completed'] as const;

export type ProjectStatusDto = (typeof PROJECT_STATUSES)[number];

export interface ProjectListItemDto {
  readonly id: number;
  readonly status: ProjectStatusDto;
  readonly agreedTotal: number;
  readonly createdAt: string;
  readonly completedAt: string | null;
  readonly customerId: number;
  readonly customerName: string;
  readonly angebotId: number;
  readonly angebotNumber: string;
}

/** The header-only shape a Project *command* returns (conversion, completion). */
export interface ProjectDto {
  readonly id: number;
  readonly customerId: number;
  readonly angebotId: number;
  readonly status: ProjectStatusDto;
  readonly agreedTotal: number;
  readonly createdAt: string;
  readonly completedAt: string | null;
}

/** One Invoice as it appears on its Project (FR-7.4, Wireframe E1). */
export interface ProjectInvoiceDto {
  readonly id: number;
  readonly invoiceNumber: string;
  readonly grossAmount: number;
  readonly status: InvoiceStatusDto;
  readonly dueDate: string;
  /** Empty only on an invoice created before Phase 14 Slice 2 (D111). */
  readonly description: string;
  /**
   * True once the invoice was sent and its PDF archived (D113); false for a Draft and for an invoice
   * sent before Phase 14 Slice 3a, which has no archived document and is never given one.
   */
  readonly hasDocument: boolean;
  readonly isOverdue: boolean;
}

/**
 * The Project detail read (Wireframe E1).
 *
 * `remaining` **may be negative** — that is BR-3's warning, not an error, and clamping it here would
 * delete the only signal the rule exists to produce.
 */
export interface ProjectDetailDto {
  readonly id: number;
  readonly status: ProjectStatusDto;
  readonly agreedTotal: number;
  readonly createdAt: string;
  readonly completedAt: string | null;
  readonly customerId: number;
  readonly customerName: string;
  readonly leadId: number;
  readonly inspectionId: number | null;
  readonly angebotId: number;
  readonly angebotNumber: string;
  readonly alreadyInvoiced: number;
  readonly remaining: number;
  readonly invoices: readonly ProjectInvoiceDto[];
}

export interface ProjectInvoiceBalanceDto {
  readonly projectId: number;
  readonly agreedTotal: number;
  readonly alreadyInvoiced: number;
  readonly remaining: number;
}

// ---- Customers (Admin only — PermissionMatrix.md §5, Phase 14 Slice 2b, D112) -----------------

/**
 * A Customer as the Admin's address panel reads it. **Deliberately narrow**: email and phone exist on
 * the Customer and are not here, because nothing on this screen renders them — an API test pins the
 * server's exact property set to these four.
 */
export interface CustomerDto {
  readonly id: number;
  readonly leadId: number;
  readonly name: string;
  readonly address: string | null;
}

/**
 * The body of `PUT /api/v1/customers/{id}/address`. The address only: name, email and phone are not
 * correctable (D112), and the Customer and the acting Admin come from the route and the token (D61).
 */
export interface CorrectCustomerAddressRequestDto {
  readonly address: string;
}

/**
 * The longest customer address the server accepts, mirrored from `Customer.MaxAddressLength` (D112).
 * The form enforces it so an Admin is told at the field, not by a 400, and a spec pins the value —
 * the same treatment as {@link INVOICE_DESCRIPTION_MAX}.
 */
export const CUSTOMER_ADDRESS_MAX = 500;

// ---- Inspections --------------------------------------------------------------------------------

/** What scheduling returns — the aggregate itself, without the Lead's contact details. */
export interface InspectionDto {
  readonly id: number;
  readonly leadId: number;
  readonly scheduledAt: string;
  readonly inspectorId: number;
  readonly notes: string | null;
  readonly completedAt: string | null;
}

export interface InspectionDetailDto {
  readonly id: number;
  readonly leadId: number;
  readonly leadName: string;
  readonly leadAddress: string | null;
  readonly leadPhone: string | null;
  readonly scheduledAt: string;
  readonly inspectorId: number;
  readonly inspectorName: string;
  readonly notes: string | null;
  readonly completedAt: string | null;
  readonly photoCount: number;

  /** A visit whose enquiry is `Disqualified` can no longer be changed (BR-16). */
  readonly leadStatus: LeadStatusDto;
}

// ---- Users --------------------------------------------------------------------------------------

export interface UserSummaryDto {
  readonly id: number;
  readonly name: string;
  readonly role: string;
  readonly isActive: boolean;
}

// ---- Notification deliveries (Admin only — PermissionMatrix.md §9) -------------------------------

/**
 * `Pending → Sending → Sent | Failed`, with `Failed → Sending` and `Sending → Sending` reachable
 * only by a manual retry (D69).
 *
 * **`Sending` is retryable, and that is deliberate, not an oversight.** There is no lease, timeout
 * or sweeper anywhere in this system, so a process that died mid-attempt strands a row here
 * permanently — an Admin clicking retry again is the only thing that can rescue it.
 */
export const NOTIFICATION_DELIVERY_STATUSES = ['Pending', 'Sending', 'Sent', 'Failed'] as const;

export type NotificationDeliveryStatusDto = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

/** The six senders. Two of them — `NewWebsiteLead` and `AngebotDecision` — are anonymous. */
export type NotificationTypeDto =
  | 'NewWebsiteLead'
  | 'AngebotSubmittedForReview'
  | 'AngebotChangesRequested'
  | 'AngebotReady'
  | 'InvoiceReady'
  | 'AngebotDecision';

/**
 * The persisted columns, plus the names the server looks up for the list (D138). `reference`,
 * `customerName` and `projectId` are null when the record no longer resolves, and on the answer to a
 * retry. A null `recipient` is meaningful: resolving the recipient itself failed.
 */
export interface NotificationDeliveryDto {
  readonly id: number;
  readonly notificationType: NotificationTypeDto;
  readonly entityType: string;
  readonly entityId: number;
  readonly status: NotificationDeliveryStatusDto;
  readonly recipient: string | null;
  readonly createdAt: string;
  readonly lastAttemptAt: string | null;
  readonly attemptCount: number;
  readonly sentAt: string | null;
  readonly failureType: string | null;
  readonly failureMessage: string | null;
  readonly reference: string | null;
  readonly customerName: string | null;
  readonly projectId: number | null;
}

/** What the company wants to hear about at once (D160): a website enquiry, an accepted quote. */
export type NewsKindDto = 'NewLead' | 'AngebotAccepted';

export interface NewsItemDto {
  readonly kind: NewsKindDto;
  /** The Lead's or the Angebot's id, depending on `kind`. */
  readonly entityId: number;
  readonly customerName: string;
  readonly reference: string | null;
  readonly occurredAt: string;
  readonly isNew: boolean;
}

export interface NewsDto {
  /** Sent back unchanged to say what was seen. */
  readonly asOf: string;
  readonly unseen: number;
  readonly unseenLeads: number;
  readonly unseenAcceptances: number;
  readonly items: readonly NewsItemDto[];
}

/**
 * The two sentences the server stores for a failed delivery (`SmtpEmailSender.SanitizedFailureMessage`).
 * They are English and written for the log, so the screen maps them onto its own wording.
 */
export const DELIVERY_FAILURES = {
  'The notification could not be prepared.': 'preparation',
  'The mail server could not be reached or rejected the message.': 'transport',
} as const;

/**
 * The widest schedule window `GET /api/v1/inspections` accepts, mirrored from
 * `GetInspectionScheduleQueryValidator.MaxWindowDays`.
 *
 * **A window wider than this is a 400, not a truncated result.** The Leads page's appointment
 * column asked for roughly 456 days and got rejected on every load; because the failure was
 * caught and turned into an empty list, the column simply read "not scheduled" for every Lead and
 * looked like it was working. Found by inspecting network traffic in browser QA, not by any test.
 */
export const MAX_SCHEDULE_WINDOW_DAYS = 366;

/** One database backup in the backup folder (`GET /api/v1/backup`). */
export interface BackupEntryDto {
  readonly fileName: string;
  readonly createdAt: string;
  readonly sizeBytes: number;
}

/** The Admin's backup page: whether backups are set up here, and the newest ones first. */
/** Whose Dashboard this is (D145). No name means the product's own is shown. */
export interface BrandingDto {
  readonly companyName: string | null;
  readonly hasLogo: boolean;
}

export interface BackupStatusDto {
  readonly configured: boolean;
  readonly recent: readonly BackupEntryDto[];
  /** The newest backup is older than it should be, or there is none (D136). */
  readonly isOverdue: boolean;
  /** After a backup made just now: whether SQL Server read it back intact. Null otherwise. */
  readonly verified: boolean | null;
}

/** One photo in an Inspection's gallery (`GET /api/v1/inspections/{id}/photos`). */
export interface InspectionPhotoDto {
  readonly id: number;
  readonly caption: string | null;
  readonly uploadedAt: string;
}

/** The notebook of one Lead (`GET /api/v1/leads/{id}/notebook`, D157). Empty while nobody wrote in it. */
export interface LeadNotebookDto {
  readonly text: string;
  /** Counts the saves of the text; sent back with the next one. */
  readonly version: number;
  readonly updatedAt: string | null;
  readonly photos: readonly InspectionPhotoDto[];
}

// ---- The board (D162) ---------------------------------------------------------------------------

export const BOARD_STATIONS = ['New', 'Visit', 'Quote', 'Deciding', 'Site', 'Invoice'] as const;
export type BoardStationName = (typeof BOARD_STATIONS)[number];

/** Whose move it is, seen from the signed-in user, in the order the marks are drawn. */
export const BOARD_TURNS = ['Overdue', 'Yours', 'Team', 'Others'] as const;
export type BoardTurnDto = (typeof BOARD_TURNS)[number];

/** What the server says is to be done next. The Dashboard words it and never works it out itself. */
export type BoardStepDto =
  | 'ScheduleVisit'
  | 'MissedVisit'
  | 'CompleteVisit'
  | 'WriteQuote'
  | 'ReworkQuote'
  | 'FinishDraft'
  | 'ReviewQuote'
  | 'SendQuote'
  | 'FollowUp'
  | 'CreateProject'
  | 'CompleteProject'
  | 'SendInvoice'
  | 'RecordPayment';

export interface BoardItemDto {
  readonly kind: 'Lead' | 'Angebot' | 'Project' | 'Invoice';
  /** The id of the `kind`'s own record. */
  readonly id: number;
  readonly leadId: number;
  readonly inspectionId: number | null;
  readonly angebotId: number | null;
  readonly projectId: number | null;
  readonly customerName: string;
  readonly station: BoardStationName;
  readonly turn: BoardTurnDto;
  /** Null when the signed-in user has nothing to do here. */
  readonly step: BoardStepDto | null;
  readonly since: string | null;
  /** Local time without a zone (D121). */
  readonly scheduledAt: string | null;
  readonly dueDate: string | null;
  readonly inspectorName: string | null;
  readonly amount: number | null;
  readonly invoicedAmount: number | null;
  readonly hasPhone: boolean;
  readonly hasEmail: boolean;
  readonly isOnHold: boolean;
}

export interface BoardStationDto {
  readonly station: BoardStationName;
  readonly total: number;
  /** How many of them wait for the signed-in user. */
  readonly actionTotal: number;
  /** The first ones, in the order they are drawn. */
  readonly items: readonly BoardItemDto[];
}

export interface BoardDto {
  readonly stations: readonly BoardStationDto[];
  /** What to do next, most urgent first. */
  readonly queue: readonly BoardItemDto[];
  readonly counts: Readonly<Record<BoardTurnDto, number>>;
}

// ---- Cockpit, search and timeline ---------------------------------------------------------------

/** How many quotes, and their gross total. */
export interface AngebotTotalDto {
  readonly count: number;
  readonly gross: number;
}

/**
 * Every figure of the Cockpit in one read (`GET /api/v1/dashboard/summary`, D129). `awaitingProject` and
 * `receivables` are null for an Inspector, for whom the server never even counts them (§5).
 */
export interface DashboardSummaryDto {
  /** Every status but `Disqualified`, a zero included. */
  readonly leads: Readonly<Record<Exclude<LeadStatusDto, 'Disqualified'>, number>>;
  readonly inReview: AngebotTotalDto;
  readonly awaitingDecision: AngebotTotalDto;
  readonly followUpDue: AngebotTotalDto;
  readonly draftAngebote: number;
  readonly changesRequestedAngebote: number;
  readonly awaitingProject: AngebotTotalDto | null;
  readonly overdueVisits: number;
  readonly activeProjects: number;
  readonly receivables: ReceivablesSummaryDto | null;
}

/** `GET /api/v1/search`: the first hits of each kind, with the full count. */
export interface GlobalSearchResultDto {
  readonly leads: PagedResult<LeadDto>;
  readonly angebote: PagedResult<AngebotListItemDto>;
  readonly projects: PagedResult<ProjectListItemDto>;
  /** Null for an Inspector, who has no invoice permission (§5). */
  readonly invoices: PagedResult<InvoiceListItemDto> | null;
}

/** The shortest term the search accepts, mirrored from `GlobalSearchQueryValidator`. */
export const SEARCH_TERM_MIN = 2;

/** The longest term every list accepts. */
export const SEARCH_TERM_MAX = 100;

/** The server's own limits for a quote's texts and numbers, mirrored so a field can say so itself. */
export const SECTION_TITLE_MAX = 200;
export const ITEM_DESCRIPTION_MAX = 500;
export const ITEM_SPECIFICATION_MAX = 4000;
export const UNIT_MAX = 50;
export const INSPECTION_NOTES_MAX = 10_000;
export const NOTEBOOK_TEXT_MAX = 10_000;
/** How many photos one request takes over from a notebook, mirrored from the server's validator. */
export const NOTEBOOK_TAKEOVER_MAX = 50;
export const PHOTO_CAPTION_MAX = 500;
export const REVIEW_COMMENT_MAX = 4000;
export const QUANTITY_MAX = 999_999.99;
export const AMOUNT_MAX = 99_999_999.99;

/** One event in a Lead's history, newest first (`GET /api/v1/leads/{id}/timeline`, D133). */
export interface LeadTimelineEntryDto {
  readonly id: number;
  readonly at: string;
  /** An `AuditAction` name. A newer server may send one this build does not know. */
  readonly action: string;
  readonly entityType: string;
  readonly entityId: number;
  /** The quote's or invoice's number. */
  readonly reference: string | null;
  /** Null for the customer, the website and accounts that no longer exist. */
  readonly actorName: string | null;
  /** A reason somebody typed: the customer's, or the office's (Admin only). */
  readonly note: string | null;
  readonly visitMovedFrom: string | null;
  readonly visitMovedTo: string | null;
}
