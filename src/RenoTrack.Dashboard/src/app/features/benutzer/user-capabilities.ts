import { StaffAccountDto } from '../../core/api/contracts';
import { Role } from '../../core/auth/auth';

/**
 * What the signed-in user may do with staff accounts (`PermissionMatrix.md` §8, D117).
 *
 * **Presentation over an already-closed door** (CLAUDE.md §23). Every action is
 * `[Authorize(Roles = Admin)]` on the server, which then refuses — in this order — an unknown id
 * (404), any account that is not an Inspector, the caller's own included (409), and a state the
 * action cannot apply to (409). This module mirrors that table so the screen never offers a button
 * the server would refuse; it must agree with the server exactly, which is why its spec walks every
 * role, every account role and both activity states.
 *
 * **Fails secure**, like `Auth`'s role mapping: only an explicitly established Admin gets anything,
 * and only for an account the server reports as an Inspector. An `Admin` or `Unassigned` account is
 * never manageable here — Admins are provisioned and reset only through the console tool.
 */
export interface StaffAccountCapabilities {
  readonly canDeactivate: boolean;
  readonly canReactivate: boolean;
  readonly canResetPassword: boolean;
  /** Remove an Inspector who left (deleted outright, or hidden when they have history). */
  readonly canRemove: boolean;
}

const NONE: StaffAccountCapabilities = {
  canDeactivate: false,
  canReactivate: false,
  canResetPassword: false,
  canRemove: false,
};

/** Whether the user may open user management and create Inspector accounts at all. */
export function canManageStaffAccounts(role: Role | null): boolean {
  return role === 'admin';
}

export function staffAccountCapabilitiesFor(
  role: Role | null,
  account: Pick<StaffAccountDto, 'role' | 'isActive'>,
): StaffAccountCapabilities {
  if (!canManageStaffAccounts(role) || account.role !== 'Inspector') {
    return NONE;
  }

  return {
    canDeactivate: account.isActive,
    canReactivate: !account.isActive,
    // An inactive account is reactivated first: resetting it would set a password nobody can use.
    canResetPassword: account.isActive,
    canRemove: true,
  };
}
