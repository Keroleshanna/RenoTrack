import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { isoDate } from '../format/calendar';
import {
  GlobalSearchResultDto,
  LeadTimelineEntryDto,
  InspectionPhotoDto,
  LeadNotebookDto,
  BackupStatusDto,
  BoardDto,
  BoardItemDto,
  BoardStationName,
  AddAngebotItemResult,
  AngebotDetailDto,
  AngebotHeaderDto,
  AngebotListItemDto,
  AngebotReviewCommentDto,
  AngebotStatusDto,
  AngebotSummaryDto,
  CatalogItemDto,
  CatalogItemWrite,
  CorrectCustomerAddressRequestDto,
  CreateInspectorAccountRequestDto,
  InspectorOpenWorkDto,
  RemoveStaffAccountResultDto,
  ResetStaffPasswordRequestDto,
  StaffAccountDto,
  CustomerDto,
  DeliveryChannelDto,
  CreateInvoiceRequestDto,
  PAGE_SIZE_DEFAULT,
  InspectionDetailDto,
  InspectionDto,
  InvoiceDto,
  InvoiceListItemDto,
  InvoiceStatusDto,
  LeadDisqualificationReasonDto,
  LeadDto,
  LeadStatusDto,
  ManualLeadSourceDto,
  PAGE_SIZE_MAX,
  NewsDto,
  NotificationDeliveryDto,
  NotificationDeliveryStatusDto,
  PagedResult,
  PaymentMethodDto,
  ProjectDetailDto,
  ProjectDto,
  ProjectInvoiceBalanceDto,
  ProjectListItemDto,
  ProjectStatusDto,
  ReceivablesSummaryDto,
  SectionDto,
  UserSummaryDto,
  VatRateDto,
  WhatsAppMessageDto,
} from './contracts';

/**
 * Every call the Dashboard makes, in one place.
 *
 * **All paths are relative `/api/v1/...`** (D74), so the same code works unchanged under
 * `Architecture.md` §13's same-origin hosting option; a dev-server proxy bridges the two ports in
 * development only.
 *
 * **Scoping is never a parameter here.** An Inspector's own id is forced server-side on every scoped
 * read (`LeadsController.GetAll`, `AngeboteController.GetAll`, the Inspection reads), so the client
 * neither sends it nor could widen its own visibility by trying. The one exception is an *Admin*
 * narrowing their own view, which is a filter rather than a scope.
 *
 * One thin class rather than six: these are HTTP calls with no logic, and splitting them by resource
 * would mean six files that each inject `HttpClient` and do nothing else.
 */
@Injectable({ providedIn: 'root' })
export class RenoTrackApi {
  private readonly http = inject(HttpClient);

  // ---- Across the whole workflow -----------------------------------------------------------------

  /** The board: who stands where and whose move it is (D162). An Inspector's holds their own work. */
  board(): Observable<BoardDto> {
    return this.http.get<BoardDto>('/api/v1/dashboard/board');
  }

  /** Everybody at one station, in the order the board draws them. */
  boardStation(station: BoardStationName, page: number, pageSize: number): Observable<PagedResult<BoardItemDto>> {
    return this.http.get<PagedResult<BoardItemDto>>(`/api/v1/dashboard/board/${station}`, {
      params: params({ page, pageSize }),
    });
  }

  /** Leads, quotes, projects and (Admin) invoices in one search. Scoped by the server. */
  search(searchTerm: string): Observable<GlobalSearchResultDto> {
    return this.http.get<GlobalSearchResultDto>('/api/v1/search', { params: params({ searchTerm }) });
  }

  // ---- Leads -----------------------------------------------------------------------------------

  leads(query: {
    status?: LeadStatusDto;
    assignedInspectorId?: number;
    createdFrom?: string;
    createdTo?: string;
    searchTerm?: string;
    page?: number;
    pageSize?: number;
  } = {}): Observable<PagedResult<LeadDto>> {
    return this.http.get<PagedResult<LeadDto>>('/api/v1/leads', { params: params(query) });
  }

  lead(id: number): Observable<LeadDto> {
    return this.http.get<LeadDto>(`/api/v1/leads/${id}`);
  }

  /** What happened around this enquiry, newest first. */
  leadTimeline(id: number): Observable<LeadTimelineEntryDto[]> {
    return this.http.get<LeadTimelineEntryDto[]>(`/api/v1/leads/${id}/timeline`);
  }

  /** The visits of one enquiry, newest first. An Inspector gets only the ones they make themselves. */
  leadInspections(leadId: number): Observable<InspectionDetailDto[]> {
    return this.http.get<InspectionDetailDto[]>(`/api/v1/leads/${leadId}/inspections`);
  }

  /**
   * Admin's manual Lead entry (FR-2.1, `PermissionMatrix.md` §1).
   *
   * A different route from the public contact form, which is anonymous and always produces a
   * `Website` Lead. `source` here is restricted server-side to `Phone`/`Email` by the request
   * type itself, so this path can never fire the FR-9.2 "new website Lead" notification (D86).
   * The creating Admin comes from the token, never the body (D61).
   */
  createLeadManually(lead: {
    name: string;
    phone: string | null;
    email: string | null;
    source: ManualLeadSourceDto;
    address: string | null;
    notes: string | null;
  }): Observable<LeadDto> {
    return this.http.post<LeadDto>('/api/v1/leads/manual', lead);
  }

  /**
   * Corrects a Lead's contact details (§1 — Admin any Lead, Inspector their own).
   *
   * `PUT`, so all four fields are replaced: omitting the address clears it. `notes` is deliberately
   * not among them: they have their own permission, see `updateLeadNotes`.
   */
  updateLeadContactDetails(
    id: number,
    contact: { name: string; phone: string | null; email: string | null; address: string | null },
  ): Observable<LeadDto> {
    return this.http.put<LeadDto>(`/api/v1/leads/${id}`, contact);
  }

  /** Replaces the enquiry's notes; `null` clears them (§1, Admin only, D143). */
  updateLeadNotes(id: number, notes: string | null): Observable<LeadDto> {
    return this.http.put<LeadDto>(`/api/v1/leads/${id}/notes`, { notes });
  }

  /**
   * Assigns or reassigns the responsible Inspector (§1, Admin only).
   *
   * `inspectorId` names *who is acted upon*, so unlike a scoping value it is a genuine input —
   * an Admin is never an Inspector, so deriving it from the token would make this impossible.
   * A 404 here means "no assignable Inspector with that id", which covers unknown, deactivated
   * and wrong-role alike (D62).
   */
  assignLeadInspector(id: number, inspectorId: number): Observable<LeadDto> {
    return this.http.put<LeadDto>(`/api/v1/leads/${id}/inspector`, { inspectorId });
  }

  /**
   * Stops pursuing an enquiry, for good (BR-16, D120). Admin only.
   *
   * `expectedStatus` is the status this screen last read. Without it, an Admin looking at a "new"
   * enquiry would silently discard a visit a colleague has scheduled since.
   */
  disqualifyLead(
    id: number,
    reason: LeadDisqualificationReasonDto,
    expectedStatus: LeadStatusDto,
  ): Observable<LeadDto> {
    return this.http.post<LeadDto>(`/api/v1/leads/${id}/disqualify`, { reason, expectedStatus });
  }

  // ---- Angebote --------------------------------------------------------------------------------

  angebote(query: {
    status?: AngebotStatusDto;
    /** Accepted Angebote not yet turned into a Project ("Angenommen – Projekt anlegen"). */
    awaitingProject?: boolean;
    /** Sent quotes the customer has left unanswered for too long; how long is the server's rule (D130). */
    followUpDue?: boolean;
    searchTerm?: string;
    page?: number;
    pageSize?: number;
  } = {}): Observable<PagedResult<AngebotListItemDto>> {
    return this.http.get<PagedResult<AngebotListItemDto>>('/api/v1/angebote', {
      params: params(query),
    });
  }

  /** Whether backups are set up, and the newest backups (Admin only). */
  backupStatus(): Observable<BackupStatusDto> {
    return this.http.get<BackupStatusDto>('/api/v1/backup');
  }

  /** Backs up the database and the uploaded files now; answers with the refreshed list. */
  backUpNow(): Observable<BackupStatusDto> {
    return this.http.post<BackupStatusDto>('/api/v1/backup', null);
  }

  /** New enquiries and accepted quotes, and how many of them this user has not seen (Admin only, D160). */
  news(): Observable<NewsDto> {
    return this.http.get<NewsDto>('/api/v1/news');
  }

  /** Everything up to `seenThrough`, the `asOf` of the news that was shown, has been seen. */
  markNewsSeen(seenThrough: string): Observable<void> {
    return this.http.post<void>('/api/v1/news/seen', { seenThrough });
  }

  /** The full document — header, sections, items, VAT breakdown (Wireframes D1/D3). */
  angebot(id: number): Observable<AngebotDetailDto> {
    return this.http.get<AngebotDetailDto>(`/api/v1/angebote/${id}`);
  }

  /** Every Angebot on one Lead, newest first. Unpaged — one non-terminal quote per Lead (§2.4). */
  leadAngebote(leadId: number): Observable<readonly AngebotHeaderDto[]> {
    return this.http.get<AngebotHeaderDto[]>(`/api/v1/leads/${leadId}/angebote`);
  }

  /**
   * Starts a Draft for a Lead. Inspector only, and only once the Inspection is done.
   *
   * The creating Inspector is **not** sent: it comes from the token's subject claim server-side
   * (D61). `inspectionId` names what the quote is based on, which is a genuine input.
   */
  createAngebot(leadId: number, inspectionId: number | null): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/leads/${leadId}/angebote`, { inspectionId });
  }

  // ---- Versioned Angebot writes (D115) ----------------------------------------------------------
  //
  // Every write below that can change an Angebot's content or move it through review carries the
  // `version` from the screen's latest read as `expectedVersion` — in the body, or as a query
  // parameter on a DELETE. The server refuses a stale one with 409, which is how a screen loaded
  // before someone else's change is prevented from silently overwriting it. Owning Inspector or any
  // Admin may call the builder writes; which of the two is decided server-side from the token.

  addSection(
    angebotId: number,
    expectedVersion: number,
    title: string,
    sortOrder: number,
  ): Observable<SectionDto> {
    return this.http.post<SectionDto>(`/api/v1/angebote/${angebotId}/sections`, {
      title,
      sortOrder,
      expectedVersion,
    });
  }

  /**
   * Adds a line in either of FR-4.9's two modes.
   *
   * With `catalogItemId` set the server takes description, specification and unit from the Catalog
   * entry and ignores whatever the body carries for them — so the picker fills the form for the
   * user's benefit, never as the authority.
   */
  addItem(
    angebotId: number,
    expectedVersion: number,
    item: {
      sectionId: number;
      catalogItemId: number | null;
      description: string | null;
      specification: string | null;
      unitCode: string | null;
      quantity: number;
      unitPrice: number;
      vatRate: VatRateDto;
    },
  ): Observable<AddAngebotItemResult> {
    return this.http.post<AddAngebotItemResult>(`/api/v1/angebote/${angebotId}/items`, {
      ...item,
      expectedVersion,
    });
  }

  /** Renames a section and puts it at a position; the others move up or down (D131). */
  updateSection(
    angebotId: number,
    expectedVersion: number,
    sectionId: number,
    section: { title: string; position: number },
  ): Observable<AngebotSummaryDto> {
    return this.http.put<AngebotSummaryDto>(`/api/v1/angebote/${angebotId}/sections/${sectionId}`, {
      ...section,
      expectedVersion,
    });
  }

  removeSection(
    angebotId: number,
    expectedVersion: number,
    sectionId: number,
  ): Observable<AngebotSummaryDto> {
    return this.http.delete<AngebotSummaryDto>(
      `/api/v1/angebote/${angebotId}/sections/${sectionId}`,
      { params: { expectedVersion } },
    );
  }

  removeItem(angebotId: number, expectedVersion: number, itemId: number): Observable<AngebotSummaryDto> {
    return this.http.delete<AngebotSummaryDto>(`/api/v1/angebote/${angebotId}/items/${itemId}`, {
      params: { expectedVersion },
    });
  }

  /**
   * Corrects an existing line while the Angebot is editable (§3, owning Inspector).
   *
   * Returns the refreshed totals and VAT breakdown rather than the line: changing a quantity or a
   * price moves the document's money, and that is what the screen re-renders (D81).
   *
   * No `catalogItemId` — editing has one mode. Re-pointing a line at a different Catalog entry is
   * a different line, which add+remove already expresses. A Catalog-sourced line is editable and
   * keeps its provenance link (BR-8).
   */
  updateItem(
    angebotId: number,
    expectedVersion: number,
    itemId: number,
    item: {
      description: string;
      specification: string | null;
      unitCode: string;
      quantity: number;
      unitPrice: number;
      vatRate: VatRateDto;
    },
  ): Observable<AngebotSummaryDto> {
    return this.http.put<AngebotSummaryDto>(`/api/v1/angebote/${angebotId}/items/${itemId}`, {
      ...item,
      expectedVersion,
    });
  }

  /**
   * FR-4.11 — starts a fresh Draft on another Lead from this Angebot. Inspector only.
   *
   * Both ownership rules live server-side: the Inspector must own the source *and* the target
   * Lead. StateMachine §2.4's one-active-Angebot rule applies to the target exactly as it does to
   * a fresh creation, so this is not a second route around it — a target that already has a live
   * quote comes back 409.
   */
  duplicateAngebot(id: number, targetLeadId: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/duplicate`, { targetLeadId });
  }

  /** Owning Inspector or any Admin. The review email goes out only when an Inspector submits. */
  submitAngebotForReview(id: number, expectedVersion: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/submit-for-review`, {
      expectedVersion,
    });
  }

  /**
   * "Zur Korrektur zurückholen" — `InReview → Draft`, Admin only (SRS FR-5.5, **D115**). No comment
   * and no email; the corrected quote must be submitted and approved again.
   */
  returnAngebotForCorrection(id: number, expectedVersion: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/return-for-correction`, {
      expectedVersion,
    });
  }

  /** Carries `expectedVersion` so an Admin can only approve the version they actually looked at. */
  approveAngebot(id: number, expectedVersion: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/approve`, { expectedVersion });
  }

  requestAngebotChanges(
    id: number,
    expectedVersion: number,
    comment: string,
  ): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/request-changes`, {
      comment,
      expectedVersion,
    });
  }

  /** Issues the customer's token link and emails it. No value is returned that reveals the token. */
  sendAngebot(id: number, channel: DeliveryChannelDto): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/send`, {}, { params: { channel } });
  }

  /** The message with the customer's current link, Admin only (D163). 409 once there is no usable link. */
  angebotWhatsAppMessage(id: number): Observable<WhatsAppMessageDto> {
    return this.http.get<WhatsAppMessageDto>(`/api/v1/angebote/${id}/whatsapp-message`);
  }

  /** As {@link angebotWhatsAppMessage}, for an invoice that awaits payment. */
  invoiceWhatsAppMessage(id: number): Observable<WhatsAppMessageDto> {
    return this.http.get<WhatsAppMessageDto>(`/api/v1/invoices/${id}/whatsapp-message`);
  }

  /**
   * Re-issues the customer's token link (FR-6.1a, **D99**).
   *
   * The response carries the Angebot header and **no token**: only the WhatsApp message contains one
   * (D163).
   */
  /**
   * "Als versendet markieren": the Admin sent the PDF from the company mailbox. The same move to
   * Sent as sendAngebot, but RenoTrack sends no email and issues no link.
   */
  markAngebotSent(id: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/mark-sent`, {});
  }

  /** "Angebot überarbeiten": returns the new Draft that replaces this Angebot. Admin only. */
  reviseAngebot(id: number): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/revise`, {});
  }

  /**
   * The Admin records the customer's answer, given by phone, mail or in person. A reason only with
   * a rejection; the server refuses one with an approval.
   */
  recordAngebotDecision(
    id: number,
    decision: 'Approve' | 'Reject',
    reason?: string,
  ): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/decision`, {
      decision,
      reason: decision === 'Reject' && reason ? reason : null,
    });
  }

  resendAngebot(id: number, channel: DeliveryChannelDto): Observable<AngebotHeaderDto> {
    return this.http.post<AngebotHeaderDto>(`/api/v1/angebote/${id}/resend`, {}, { params: { channel } });
  }

  angebotReviewComments(id: number): Observable<readonly AngebotReviewCommentDto[]> {
    return this.http.get<AngebotReviewCommentDto[]>(`/api/v1/angebote/${id}/review-comments`);
  }

  // ---- Catalog ---------------------------------------------------------------------------------

  /** The picker's search (Wireframe D2). Retired entries never appear — BR-12, and no flag exists. */
  catalogItems(searchTerm: string, pageSize = 20, sort?: 'MostUsed'): Observable<PagedResult<CatalogItemDto>> {
    return this.http.get<PagedResult<CatalogItemDto>>('/api/v1/catalog-items', {
      params: params({ searchTerm, page: 1, pageSize, sort }),
    });
  }

  /**
   * The Catalog management list (Wireframe F1). Both roles browse it (§6 grants View to both).
   *
   * Separate from {@link catalogItems} because the picker and the management screen want different
   * page sizes and paging, not because the endpoint differs — retired entries are invisible to
   * both, since BR-12 provides no flag to include them.
   */
  catalogPage(query: { searchTerm?: string; page?: number; pageSize?: number } = {}): Observable<
    PagedResult<CatalogItemDto>
  > {
    return this.http.get<PagedResult<CatalogItemDto>>('/api/v1/catalog-items', {
      params: params(query),
    });
  }

  /**
   * Creates a curated Catalog entry (§6 — Admin only; Inspectors contribute via "save as").
   *
   * Note the asymmetry between write and read: the request names the unit `defaultUnitCode`
   * because a unit is a value object addressed by its code (`ItemUnit.FromCode`), while the
   * response DTO carries the resolved `defaultUnit`. That is the server's contract, not an
   * inconsistency to paper over here.
   */
  createCatalogItem(item: CatalogItemWrite): Observable<CatalogItemDto> {
    return this.http.post<CatalogItemDto>('/api/v1/catalog-items', item);
  }

  /** Edits an existing entry (§6 — Admin only). BR-8 keeps past Angebote unaffected. */
  updateCatalogItem(id: number, item: CatalogItemWrite): Observable<CatalogItemDto> {
    return this.http.put<CatalogItemDto>(`/api/v1/catalog-items/${id}`, item);
  }

  /**
   * Retires an entry (§6 — Admin only). **Never a delete**: BR-12 keeps the row so BR-8's trace
   * links stay valid and BR-14 keeps it usable as a direct reference. Retirement affects
   * discovery only, which is why the item then vanishes from every list including this one.
   */
  retireCatalogItem(id: number): Observable<CatalogItemDto> {
    return this.http.post<CatalogItemDto>(`/api/v1/catalog-items/${id}/retire`, {});
  }

  /** FR-4.10 — promotes a custom line into the shared Catalog. Any Inspector may contribute. */
  saveItemAsCatalogItem(angebotItemId: number): Observable<CatalogItemDto> {
    return this.http.post<CatalogItemDto>(
      `/api/v1/angebot-items/${angebotItemId}/save-as-catalog-item`,
      {},
    );
  }

  // ---- Invoices (Admin only — PermissionMatrix.md §5) -------------------------------------------

  invoices(query: {
    status?: InvoiceStatusDto;
    projectId?: number;
    /** Sent and past due, judged by the server on Germany's calendar day (D124). */
    overdue?: boolean;
    searchTerm?: string;
    page?: number;
    pageSize?: number;
  } = {}): Observable<PagedResult<InvoiceListItemDto>> {
    return this.http.get<PagedResult<InvoiceListItemDto>>('/api/v1/invoices', {
      params: params(query),
    });
  }

  /** The money position. Which day is "today" is decided by the server (D124, D125). */
  receivables(): Observable<ReceivablesSummaryDto> {
    return this.http.get<ReceivablesSummaryDto>('/api/v1/invoices/receivables');
  }

  /** The invoices issued between two calendar days, both included, as a CSV file (D135). */
  invoiceExport(from: string, to: string): Observable<HttpResponse<Blob>> {
    return this.http.get('/api/v1/invoices/export', {
      params: params({ from, to }),
      observe: 'response',
      responseType: 'blob',
    });
  }

  /**
   * Creates one Invoice against a Project (FR-8.1/8.2, Wireframe E2).
   *
   * **Exceeding the remaining balance is accepted, not refused** — BR-3 warns rather than blocks, so
   * the result is a negative `remaining`, never an error the UI should pre-empt.
   */
  createInvoice(projectId: number, request: CreateInvoiceRequestDto): Observable<InvoiceDto> {
    return this.http.post<InvoiceDto>(`/api/v1/projects/${projectId}/invoices`, request);
  }

  /**
   * Sends a Draft Invoice (FR-8.3): the server renders and archives its PDF, issues the customer's
   * token link and emails both (Phase 14 Slice 3a, D113). The archived PDF is the issued invoice and
   * is never regenerated.
   */
  sendInvoice(id: number, channel: DeliveryChannelDto): Observable<InvoiceDto> {
    return this.http.post<InvoiceDto>(`/api/v1/invoices/${id}/send`, {}, { params: { channel } });
  }

  /**
   * The archived PDF of an issued invoice, Admin only (D113). The whole response is returned so the
   * caller can read the server's file name from `Content-Disposition`. Fetched rather than linked
   * because the bearer token lives in memory (D73) and a plain link cannot carry it.
   */
  invoiceDocument(id: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`/api/v1/invoices/${id}/document`, { observe: 'response', responseType: 'blob' });
  }

  /**
   * A watermarked (ENTWURF) preview of a Draft invoice, rendered on request and never stored. The
   * issued document is still created once, on send.
   */
  invoicePreview(id: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`/api/v1/invoices/${id}/preview`, { observe: 'response', responseType: 'blob' });
  }

  /**
   * An Angebot as a PDF, to send from the company's own mailbox. Marked ENTWURF until approved
   * internally. Admin any, Inspector their own.
   */
  angebotDocument(id: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`/api/v1/angebote/${id}/document`, { observe: 'response', responseType: 'blob' });
  }

  /** Records full payment (FR-8.4, Wireframe E3). No amount exists to send — Phase 8 is full-only. */
  markInvoicePaid(id: number, paidAt: string, method: PaymentMethodDto): Observable<InvoiceDto> {
    return this.http.post<InvoiceDto>(`/api/v1/invoices/${id}/mark-paid`, { paidAt, method });
  }

  /** Cancels an Invoice. BR-9: the row and its number survive — this is never a delete. */
  voidInvoice(id: number, reason: string): Observable<InvoiceDto> {
    return this.http.post<InvoiceDto>(`/api/v1/invoices/${id}/void`, { reason });
  }

  // ---- Projects --------------------------------------------------------------------------------

  projects(query: {
    status?: ProjectStatusDto;
    searchTerm?: string;
    /** Only what this enquiry became (D139). */
    leadId?: number;
    page?: number;
    pageSize?: number;
  } = {}): Observable<PagedResult<ProjectListItemDto>> {
    return this.http.get<PagedResult<ProjectListItemDto>>('/api/v1/projects', {
      params: params(query),
    });
  }

  /**
   * The Project detail (Wireframe E1). The server gives an Inspector only the Projects of
   * Leads assigned to them (D150), which confers **no** Invoice permission.
   */
  project(id: number): Observable<ProjectDetailDto> {
    return this.http.get<ProjectDetailDto>(`/api/v1/projects/${id}`);
  }

  /** BR-3's agreed / invoiced / remaining. A negative `remaining` is the warning, not an error. */
  projectInvoiceBalance(id: number): Observable<ProjectInvoiceBalanceDto> {
    return this.http.get<ProjectInvoiceBalanceDto>(`/api/v1/projects/${id}/invoice-balance`);
  }

  /**
   * Closes a Project (FR-8.6). Admin only.
   *
   * The override is sent **only** when the caller genuinely overrides: a reason without it is
   * rejected server-side rather than ignored, so an empty body is the one representation of the
   * ordinary case.
   */
  completeProject(id: number, override?: { readonly reason: string }): Observable<ProjectDto> {
    return this.http.post<ProjectDto>(
      `/api/v1/projects/${id}/complete`,
      override ? { forceOverride: true, reason: override.reason } : {},
    );
  }

  /**
   * Turns a customer-approved Angebot into a Project (FR-7.1, BR-2). Admin only.
   *
   * No body at all: the Angebot comes from the route and the Admin from the token (D61).
   */
  convertAngebotToProject(angebotId: number): Observable<ProjectDto> {
    return this.http.post<ProjectDto>(`/api/v1/angebote/${angebotId}/convert-to-project`, {});
  }

  // ---- Customers (Admin only — §5, D112) ------------------------------------------------------

  /**
   * One Customer's name and address, for the Admin's "Rechnungsanschrift" panel. Admin only: the
   * address is personal data, which is why it is not on the Inspector-readable Project detail.
   */
  customer(id: number): Observable<CustomerDto> {
    return this.http.get<CustomerDto>(`/api/v1/customers/${id}`);
  }

  /**
   * Sets or corrects the address BR-5 prints on every invoice. Admin only. The address is required:
   * this corrects and never clears (D112).
   */
  correctCustomerAddress(id: number, request: CorrectCustomerAddressRequestDto): Observable<CustomerDto> {
    return this.http.put<CustomerDto>(`/api/v1/customers/${id}/address`, request);
  }

  // ---- Inspections -----------------------------------------------------------------------------

  /** Schedules a site visit (FR-2.3). Admin only; BR-13 assigns that Inspector to the Lead too. */
  scheduleInspection(
    leadId: number,
    scheduledAt: string,
    inspectorId: number,
  ): Observable<InspectionDto> {
    return this.http.post<InspectionDto>(`/api/v1/leads/${leadId}/inspections`, {
      scheduledAt,
      inspectorId,
    });
  }

  inspection(id: number): Observable<InspectionDetailDto> {
    return this.http.get<InspectionDetailDto>(`/api/v1/inspections/${id}`);
  }

  // ---- The notebook of one Lead (D157) ------------------------------------------------------------

  notebook(leadId: number): Observable<LeadNotebookDto> {
    return this.http.get<LeadNotebookDto>(`/api/v1/leads/${leadId}/notebook`);
  }

  notebookPhotos(leadId: number): Observable<readonly InspectionPhotoDto[]> {
    return this.notebook(leadId).pipe(map(({ photos }) => photos));
  }

  /** Refused with a 409 when the text was changed since `expectedVersion` was read. */
  saveNotebookText(leadId: number, text: string, expectedVersion: number): Observable<LeadNotebookDto> {
    return this.http.put<LeadNotebookDto>(`/api/v1/leads/${leadId}/notebook`, { text, expectedVersion });
  }

  uploadNotebookPhoto(leadId: number, file: File, caption: string | null): Observable<unknown> {
    return this.http.post(`/api/v1/leads/${leadId}/notebook/photos`, photoForm(file, caption));
  }

  removeNotebookPhoto(leadId: number, photoId: number): Observable<LeadNotebookDto> {
    return this.http.delete<LeadNotebookDto>(`/api/v1/leads/${leadId}/notebook/photos/${photoId}`);
  }

  notebookPhoto(leadId: number, photoId: number, size: 'file' | 'thumbnail'): Observable<Blob> {
    return this.http.get(`/api/v1/leads/${leadId}/notebook/photos/${photoId}/${size}`, { responseType: 'blob' });
  }

  /** Copies photos of the Lead's notebook into the visit; the notebook keeps its own. */
  addPhotosFromNotebook(inspectionId: number, photoIds: readonly number[]): Observable<unknown> {
    return this.http.post(`/api/v1/inspections/${inspectionId}/photos/from-notebook`, { photoIds });
  }

  /** The photos of one visit, oldest first. */
  inspectionPhotos(id: number): Observable<InspectionPhotoDto[]> {
    return this.http.get<InspectionPhotoDto[]>(`/api/v1/inspections/${id}/photos`);
  }

  /**
   * One photo's picture. Fetched with the session token as a blob rather than linked from an
   * `<img src>`, which could not carry the token — a stored photo is never publicly reachable.
   */
  inspectionPhotoFile(id: number, photoId: number): Observable<Blob> {
    return this.http.get(`/api/v1/inspections/${id}/photos/${photoId}/file`, { responseType: 'blob' });
  }

  /** The same photo, small, for the grid (D144). */
  inspectionPhotoThumbnail(id: number, photoId: number): Observable<Blob> {
    return this.http.get(`/api/v1/inspections/${id}/photos/${photoId}/thumbnail`, { responseType: 'blob' });
  }

  /**
   * Records the Inspector's on-site notes (FR-3.3). Assigned Inspector only, and only while the
   * Inspection is open — BR-10 makes a completed Inspection immutable, and the aggregate enforces it.
   */
  updateInspectionNotes(id: number, notes: string | null): Observable<InspectionDto> {
    return this.http.patch<InspectionDto>(`/api/v1/inspections/${id}`, { notes });
  }

  /**
   * Uploads one photo as evidence (FR-3.2).
   *
   * `FormData`, and **no explicit `Content-Type`**: the browser must set the multipart boundary
   * itself, and naming the header here would produce a boundary-less type the model binder rejects.
   */
  uploadInspectionPhoto(id: number, file: File, caption: string | null): Observable<unknown> {
    const body = photoForm(file, caption);

    return this.http.post(`/api/v1/inspections/${id}/photos`, body);
  }

  /**
   * Closes the site visit (FR-3.4). This is what moves the Lead to `InspectionDone` and therefore
   * what makes an Angebot possible — and it is irreversible (BR-10).
   */
  completeInspection(id: number): Observable<InspectionDto> {
    return this.http.post<InspectionDto>(`/api/v1/inspections/${id}/complete`, {});
  }

  /**
   * Reopens a completed visit so its record can be corrected (BR-10's own named remedy).
   *
   * Assigned Inspector only, and audited. The Lead stays at `InspectionDone` — the visit did
   * happen, and any quote built from it remains valid. **409** if it was never completed.
   */
  reopenInspection(id: number): Observable<InspectionDto> {
    return this.http.post<InspectionDto>(`/api/v1/inspections/${id}/reopen`, {});
  }

  /**
   * Moves a scheduled visit to a different Inspector (§2 — Admin only).
   *
   * BR-13 follows: the Lead's assigned Inspector moves with the visit, in the same commit. **409
   * once the visit is completed** — BR-10 makes a finished Inspection immutable, so the screen
   * stops offering this rather than inviting a refusal.
   */
  reassignInspection(id: number, inspectorId: number): Observable<InspectionDto> {
    return this.http.put<InspectionDto>(`/api/v1/inspections/${id}/inspector`, { inspectorId });
  }

  /**
   * Moves an open visit to another time (D121 — Admin only). Both are local wall-clock times without
   * a zone, as in scheduling. `expectedScheduledAt` is the `scheduledAt` string exactly as it was
   * read; a `Date` round trip could lose digits and turn every move into a 409.
   */
  rescheduleInspection(
    id: number,
    scheduledAt: string,
    expectedScheduledAt: string,
  ): Observable<InspectionDto> {
    return this.http.put<InspectionDto>(`/api/v1/inspections/${id}/appointment`, {
      scheduledAt,
      expectedScheduledAt,
    });
  }

  /** Open visits whose day has passed: they were missed, or never marked as done (D127). */
  overdueInspections(inspectorId?: number): Observable<InspectionDetailDto[]> {
    return this.http.get<InspectionDetailDto[]>('/api/v1/inspections/overdue', {
      params: params({ inspectorId }),
    });
  }

  /** `to` is exclusive server-side, so `[day, day+1)` is exactly one day. */
  inspections(from: Date, to: Date, inspectorId?: number): Observable<InspectionDetailDto[]> {
    return this.http.get<InspectionDetailDto[]>('/api/v1/inspections', {
      params: params({ from: isoDate(from), to: isoDate(to), includeCompleted: true, inspectorId }),
    });
  }

  /**
   * Pauses an active Project (§5 — Admin only, StateMachine §4.3 `Active → OnHold`).
   *
   * No reason is sent because no column stores one — see the command's own reasoning. Invoicing
   * continues to work while paused (§5 permits an Invoice against `Active` *or* `OnHold`).
   */
  putProjectOnHold(id: number): Observable<ProjectDto> {
    return this.http.post<ProjectDto>(`/api/v1/projects/${id}/hold`, {});
  }

  /** Resumes a paused Project (§5, `OnHold → Active`) — the mirror of {@link putProjectOnHold}. */
  resumeProject(id: number): Observable<ProjectDto> {
    return this.http.post<ProjectDto>(`/api/v1/projects/${id}/resume`, {});
  }

  // ---- Users -----------------------------------------------------------------------------------

  staff(role?: 'Admin' | 'Inspector'): Observable<UserSummaryDto[]> {
    return this.http.get<UserSummaryDto[]>('/api/v1/users', { params: params({ role }) });
  }

  // ---- Staff accounts (Admin only — PermissionMatrix.md §8, D117) ------------------------------

  /** Every staff account, Admins included, with the role the server derives. */
  staffAccounts(): Observable<StaffAccountDto[]> {
    return this.http.get<StaffAccountDto[]>('/api/v1/users/accounts');
  }

  /** What an Inspector still has open, read before asking the Admin to confirm a deactivation. */
  inspectorOpenWork(id: number): Observable<InspectorOpenWorkDto> {
    return this.http.get<InspectorOpenWorkDto>(`/api/v1/users/${id}/open-work`);
  }

  /** Creates an Inspector account. The role is the endpoint's, never a field of the request. */
  createInspectorAccount(request: CreateInspectorAccountRequestDto): Observable<StaffAccountDto> {
    return this.http.post<StaffAccountDto>('/api/v1/users/inspectors', request);
  }

  deactivateStaffAccount(id: number): Observable<StaffAccountDto> {
    return this.http.post<StaffAccountDto>(`/api/v1/users/${id}/deactivate`, {});
  }

  /** Removes an Inspector who left: deleted outright, or kept hidden when they have history. */
  removeStaffAccount(id: number): Observable<RemoveStaffAccountResultDto> {
    return this.http.delete<RemoveStaffAccountResultDto>(`/api/v1/users/${id}`);
  }

  reactivateStaffAccount(id: number): Observable<StaffAccountDto> {
    return this.http.post<StaffAccountDto>(`/api/v1/users/${id}/reactivate`, {});
  }

  resetStaffPassword(
    id: number,
    request: ResetStaffPasswordRequestDto,
  ): Observable<StaffAccountDto> {
    return this.http.post<StaffAccountDto>(`/api/v1/users/${id}/password-reset`, request);
  }

  // ---- Notification deliveries (Admin only — PermissionMatrix.md §9) ----------------------------

  /**
   * The operational view of outgoing email (§9, D69).
   *
   * Needed because a committed business operation stays successful when its notification fails —
   * and two of the six senders are anonymous public endpoints, where no Admin was present to be
   * told anything at the time.
   *
   * Omitting `status` returns every status including `Sent`, deliberately: §9 says "failed/pending",
   * but hiding successes would make "did my retry actually work?" unanswerable.
   */
  notificationDeliveries(query: {
    status?: NotificationDeliveryStatusDto;
    /** With `entityId`: the emails about one record. */
    entityType?: 'Angebot' | 'Invoice';
    entityId?: number;
    page?: number;
    pageSize?: number;
  } = {}): Observable<PagedResult<NotificationDeliveryDto>> {
    return this.http.get<PagedResult<NotificationDeliveryDto>>('/api/v1/notification-deliveries', {
      params: params(query),
    });
  }

  /**
   * Re-sends **only** the notification, rebuilt from currently persisted business data — it never
   * re-executes the underlying business operation and never mints a token (D70).
   *
   * Manual and synchronous by design: no backoff, no attempt cap, no background sweeper. The row
   * is claimed by one atomic conditional `UPDATE`, so two Admins double-clicking produce one send
   * and one 409.
   *
   * **Refusals are 409 and are never repaired** — already `Sent`, a lost claim race, an expired or
   * used `TokenLink`, a `Void`/`Paid` Invoice, or email disabled for the deployment. A *delivery*
   * failure is not a refusal: that returns 200 with the row recording `Failed`.
   */
  retryNotificationDelivery(id: number): Observable<NotificationDeliveryDto> {
    return this.http.post<NotificationDeliveryDto>(
      `/api/v1/notification-deliveries/${id}/retry`,
      {},
    );
  }
}

/** Drops absent values, so an unset filter never becomes the literal string "undefined". */
function params(query: Record<string, unknown>): HttpParams {
  let result = new HttpParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      result = result.set(key, String(key === 'pageSize' ? clampPageSize(value) : value));
    }
  }
  return result;
}

/**
 * Holds `pageSize` inside the range the API actually accepts.
 *
 * **This is a contract guard, not a convenience.** `Application.Common.Pagination` caps the page at
 * {@link PAGE_SIZE_MAX}, and the validators reject anything larger with a `ValidationException` —
 * which a screen experiences as a 400 and a user experiences as an empty list with no explanation.
 * A picker that asked for 200 rows did exactly that.
 *
 * Clamping here, in the single funnel every query parameter passes through, means no present or
 * future call site can send an out-of-range value by mistake. It is deliberately silent: the caller
 * asked for "as many as possible", and the honest answer is the maximum the server allows. A screen
 * that genuinely needs more rows than one page must page — which is why this clamps rather than
 * throwing, and why nothing here tries to fetch the remainder behind the caller's back.
 */
export function clampPageSize(value: unknown): number {
  const requested = Number(value);

  if (!Number.isFinite(requested)) {
    return PAGE_SIZE_DEFAULT;
  }

  return Math.min(Math.max(Math.trunc(requested), 1), PAGE_SIZE_MAX);
}

function photoForm(file: File, caption: string | null): FormData {
  const body = new FormData();
  body.append('File', file);
  if (caption) {
    body.append('Caption', caption);
  }
  return body;
}
