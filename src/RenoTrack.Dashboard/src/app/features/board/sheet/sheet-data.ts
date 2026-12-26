import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap, throwError } from 'rxjs';

import { ApiError } from '../../../core/api/api-error';
import {
  AngebotDetailDto,
  AngebotReviewCommentDto,
  BoardStationName,
  CustomerDto,
  InspectionDetailDto,
  LeadDto,
  LeadStatusDto,
  ProjectDetailDto,
  ProjectInvoiceDto,
} from '../../../core/api/contracts';
import { RenoTrackApi } from '../../../core/api/renotrack-api';
import { Auth } from '../../../core/auth/auth';

/** Everything the sheet of one customer needs, read again each time it opens. */
export interface SheetData {
  readonly lead: LeadDto;
  /** The visit the current step is about, or the latest one. */
  readonly visit: InspectionDetailDto | null;
  readonly angebot: AngebotDetailDto | null;
  /** What the office wrote when it sent the quote back. */
  readonly comment: string | null;
  readonly project: ProjectDetailDto | null;
  readonly invoice: ProjectInvoiceDto | null;
  /** Read for an Admin only, because only an Admin may (PermissionMatrix.md §5). */
  readonly customer: CustomerDto | null;
}

const QUOTED: readonly LeadStatusDto[] = ['AngebotInProgress', 'AngebotSent', 'Won', 'Lost'];

/** Where on the road the record stands. A picture of its state; whose move it is stays the server's word. */
export function stationOf({ lead, angebot, project, invoice }: SheetData): BoardStationName {
  if (invoice) return 'Invoice';
  if (project || angebot?.status === 'CustomerApproved') return 'Site';
  if (angebot) return angebot.status === 'Sent' || angebot.status === 'CustomerRejected' ? 'Deciding' : 'Quote';
  return lead.status === 'New' ? 'New' : lead.status === 'InspectionScheduled' ? 'Visit' : 'Quote';
}

/** Reads what an address like `?kunde=lead-12` names. The key alone is enough: no board is needed. */
@Injectable({ providedIn: 'root' })
export class SheetLoader {
  private readonly api = inject(RenoTrackApi);
  private readonly auth = inject(Auth);

  load(key: string): Observable<SheetData> {
    const [kind, first, second] = key.split('-');
    const id = Number(first);
    const invoiceId = Number(second);

    if (Number.isInteger(id) && id > 0) {
      switch (kind) {
        case 'lead':
          return this.lead(id);
        case 'angebot':
          return this.angebot(id);
        case 'projekt':
          return this.project(id, null);
        case 'rechnung':
          if (Number.isInteger(invoiceId) && this.auth.role() === 'admin') {
            return this.project(id, invoiceId);
          }
      }
    }
    return throwError(notFound);
  }

  private lead(id: number): Observable<SheetData> {
    return this.api.lead(id).pipe(
      switchMap((lead) =>
        QUOTED.includes(lead.status)
          ? this.api.leadAngebote(id).pipe(
              // The newest one is the one that counts: a revision replaces what came before it.
              map((all) => [...all].sort((a, b) => b.id - a.id)[0]),
              switchMap((latest) => (latest ? this.angebot(latest.id) : this.enquiry(lead))),
            )
          : this.enquiry(lead),
      ),
    );
  }

  private enquiry(lead: LeadDto): Observable<SheetData> {
    return this.visits(lead.id).pipe(
      map((visits) => ({
        lead,
        visit: visits.find(({ completedAt }) => !completedAt) ?? latest(visits),
        angebot: null,
        comment: null,
        project: null,
        invoice: null,
        customer: null,
      })),
    );
  }

  private angebot(id: number): Observable<SheetData> {
    return this.api.angebot(id).pipe(
      switchMap((angebot) => {
        if (angebot.projectId) {
          return this.project(angebot.projectId, null);
        }
        return forkJoin({
          lead: this.api.lead(angebot.leadId),
          visits: this.visits(angebot.leadId),
          comments: angebot.status === 'ChangesRequested' ? this.api.angebotReviewComments(id).pipe(orElse<readonly AngebotReviewCommentDto[]>([])) : of([]),
        }).pipe(
          map(({ lead, visits, comments }) => ({
            lead,
            visit: visits.find((visit) => visit.id === angebot.inspectionId) ?? latest(visits),
            angebot,
            comment: [...comments].sort((a, b) => b.id - a.id)[0]?.comment ?? null,
            project: null,
            invoice: null,
            customer: null,
          })),
        );
      }),
    );
  }

  private project(id: number, invoiceId: number | null): Observable<SheetData> {
    return this.api.project(id).pipe(
      switchMap((project) => {
        const invoice = project.invoices.find((candidate) => candidate.id === invoiceId) ?? null;
        if (invoiceId !== null && !invoice) {
          return throwError(notFound);
        }
        return forkJoin({
          lead: this.api.lead(project.leadId),
          visits: this.visits(project.leadId),
          customer: this.auth.role() === 'admin' ? this.api.customer(project.customerId) : of(null),
        }).pipe(
          map(({ lead, visits, customer }) => ({
            lead,
            visit: visits.find((visit) => visit.id === project.inspectionId) ?? latest(visits),
            angebot: null,
            comment: null,
            project,
            invoice,
            customer,
          })),
        );
      }),
    );
  }

  /** The visits are an addition here: without them there is no note to show, and the step still works. */
  private visits(leadId: number): Observable<readonly InspectionDetailDto[]> {
    return this.api.leadInspections(leadId).pipe(orElse<readonly InspectionDetailDto[]>([]));
  }
}

const notFound = (): ApiError => new ApiError('notFound', 404, null, {});

function orElse<T>(fallback: T) {
  return (source: Observable<T>): Observable<T> => source.pipe(catchError(() => of(fallback)));
}

function latest(visits: readonly InspectionDetailDto[]): InspectionDetailDto | null {
  return [...visits].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0] ?? null;
}
