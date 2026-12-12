import { StaffRoleDto } from '../../core/api/contracts';
import { Role } from '../../core/auth/auth';
import { canManageStaffAccounts, staffAccountCapabilitiesFor } from './user-capabilities';

/**
 * `PermissionMatrix.md` §8 and D117's refusal table, asserted exhaustively: every caller role
 * (signed out included), every account role the server can report, and both activity states. A
 * permission table goes wrong where it says *no*, so every "no" is asserted too.
 */
describe('Staff account capabilities', () => {
  const callers: readonly (Role | null)[] = ['admin', 'inspector', null];
  const accountRoles: readonly StaffRoleDto[] = ['Inspector', 'Admin', 'Unassigned'];
  const activity = [true, false] as const;

  it('lets only Verwaltung (Admin) open user management', () => {
    expect(callers.filter((role) => canManageStaffAccounts(role))).toEqual(['admin']);
  });

  /** The full table: 3 callers × 3 account roles × 2 states = 18 cases, each spelled out. */
  for (const caller of callers) {
    for (const accountRole of accountRoles) {
      for (const isActive of activity) {
        const manageable = caller === 'admin' && accountRole === 'Inspector';
        const expected = {
          canDeactivate: manageable && isActive,
          canReactivate: manageable && !isActive,
          canResetPassword: manageable && isActive,
          canRemove: manageable,
        };

        it(`${caller ?? 'signed out'} on an ${isActive ? 'active' : 'inactive'} ${accountRole} account → ${JSON.stringify(expected)}`, () => {
          expect(staffAccountCapabilitiesFor(caller, { role: accountRole, isActive })).toEqual(
            expected,
          );
        });
      }
    }
  }

  it('never offers anything on an Admin account — Admins are managed only by the tool', () => {
    for (const isActive of activity) {
      expect(staffAccountCapabilitiesFor('admin', { role: 'Admin', isActive })).toEqual({
        canDeactivate: false,
        canReactivate: false,
        canResetPassword: false,
        canRemove: false,
      });
    }
  });

  it('offers deactivate and reactivate as exact opposites on an Inspector', () => {
    for (const isActive of activity) {
      const caps = staffAccountCapabilitiesFor('admin', { role: 'Inspector', isActive });
      expect(caps.canDeactivate).toBe(!caps.canReactivate);
    }
  });

  it('asks for reactivation before a reset of an inactive account', () => {
    expect(
      staffAccountCapabilitiesFor('admin', { role: 'Inspector', isActive: false }).canResetPassword,
    ).toBeFalse();
  });
});
