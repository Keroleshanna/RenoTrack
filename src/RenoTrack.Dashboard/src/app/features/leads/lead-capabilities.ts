import { LeadStatusDto } from '../../core/api/contracts';
import { Role } from '../../core/auth/auth';

/** `PermissionMatrix.md` §1: notes are the office's to edit (D143). An Inspector's belong to the visit. */
export function canEditLeadNotes(role: Role | null): boolean {
  return role === 'admin';
}

/** Before an Angebot exists. Afterwards the Angebot decides the Lead's outcome (BR-16). */
const DISQUALIFIABLE: readonly LeadStatusDto[] = ['New', 'InspectionScheduled', 'InspectionDone'];

/**
 * Whether to offer "stop pursuing this enquiry" (`PermissionMatrix.md` §1 — Admin `F`, Inspector `—`).
 * Mirrors `Lead.Disqualify` and the endpoint's role check; the server decides either way.
 */
export function canDisqualifyLead(role: Role | null, status: LeadStatusDto): boolean {
  return role === 'admin' && DISQUALIFIABLE.includes(status);
}
