import { ProjectStatusDto } from '../../core/api/contracts';
import { Role } from '../../core/auth/auth';

export interface ProjectCapabilities {
  /** A paused Project can still be invoiced, a completed one cannot. */
  readonly canInvoice: boolean;
  readonly canComplete: boolean;
  readonly canHold: boolean;
  readonly canResume: boolean;
}

/**
 * Which actions to offer (`PermissionMatrix.md` §5: Admin only; StateMachine §4.3: each move
 * from exactly one state). Mirrors the aggregate; the server decides either way.
 */
export function projectCapabilitiesFor(role: Role | null, status: ProjectStatusDto): ProjectCapabilities {
  const isAdmin = role === 'admin';
  return {
    canInvoice: isAdmin && status !== 'Completed',
    canComplete: isAdmin && status === 'Active',
    canHold: isAdmin && status === 'Active',
    canResume: isAdmin && status === 'OnHold',
  };
}
