import { LEAD_STATUSES } from '../../core/api/contracts';
import { inspectionCapabilitiesFor } from './inspection-capabilities';

/**
 * BR-10 in one table: a completed Inspection accepts nothing, and Admin never acts on one at all.
 */
describe('Inspection capabilities', () => {
  const COMPLETED = '2026-08-15T09:30:00';

  it('gives the Inspector every on-site control while the visit is open', () => {
    const capabilities = inspectionCapabilitiesFor('inspector', null, 'InspectionScheduled');

    expect(capabilities.canEditNotes).toBeTrue();
    expect(capabilities.canUploadPhoto).toBeTrue();
    expect(capabilities.canComplete).toBeTrue();
  });

  it('takes every control away once the visit is complete (BR-10)', () => {
    const capabilities = inspectionCapabilitiesFor('inspector', COMPLETED, 'InspectionDone');

    expect(capabilities.canEditNotes).toBeFalse();
    expect(capabilities.canUploadPhoto).toBeFalse();
    expect(capabilities.canComplete).toBeFalse();
  });

  /**
   * §2 marks photos, notes and completion Inspector `S` / Admin `—`, deliberately: the evidence
   * chain-of-custody should point at whoever was actually on site. Admin's `F` on *viewing* is
   * unaffected, and the screen still renders for them.
   */
  it('gives Verwaltung no on-site control, open or complete', () => {
    for (const completedAt of [null, COMPLETED]) {
      const capabilities = inspectionCapabilitiesFor('admin', completedAt, 'InspectionDone');

      expect(capabilities.canEditNotes).toBeFalse();
      expect(capabilities.canUploadPhoto).toBeFalse();
      expect(capabilities.canComplete).toBeFalse();
    }
  });

  it('grants nothing without a role', () => {
    const capabilities = inspectionCapabilitiesFor(null, null, 'InspectionScheduled');

    expect(capabilities.canEditNotes).toBeFalse();
    expect(capabilities.canUploadPhoto).toBeFalse();
    expect(capabilities.canComplete).toBeFalse();
    expect(capabilities.canReassign).toBeFalse();
  });

  it('grants nothing at all on the visit of a disqualified enquiry (BR-16)', () => {
    for (const role of ['admin', 'inspector', null] as const) {
      for (const completedAt of [null, COMPLETED]) {
        const granted = Object.values(inspectionCapabilitiesFor(role, completedAt, 'Disqualified'));

        expect(granted).toEqual([false, false, false, false, false, false]);
      }
    }
  });

  // ---- Reassignment (§2 — Admin F, Inspector —) ----

  it('lets Verwaltung reassign a visit that has not happened yet', () => {
    expect(inspectionCapabilitiesFor('admin', null, 'InspectionScheduled').canReassign).toBeTrue();
  });

  it('refuses reassignment once the visit is complete (BR-10)', () => {
    // A finished visit is immutable evidence of who attended it, so this is refused for the same
    // reason a late photo is — the server answers 409 either way.
    expect(inspectionCapabilitiesFor('admin', COMPLETED, 'InspectionDone').canReassign).toBeFalse();
  });

  // ---- Moving the appointment (D121 — Admin F, Inspector —) ----

  it('lets only Verwaltung move an open visit, and only while the enquiry is at InspectionScheduled', () => {
    for (const role of ['admin', 'inspector', null] as const) {
      for (const completedAt of [null, COMPLETED]) {
        for (const status of LEAD_STATUSES) {
          // An open visit on a later status is a reopened one: its date stays what it was.
          expect(inspectionCapabilitiesFor(role, completedAt, status).canReschedule)
            .withContext(`${role} / ${completedAt} / ${status}`)
            .toBe(role === 'admin' && completedAt === null && status === 'InspectionScheduled');
        }
      }
    }
  });

  // ---- Reopen (BR-10's own named remedy) ----

  it('offers reopen to Bauleitung only once the visit is complete', () => {
    // The exact inverse of the on-site controls: unavailable while open, available once closed.
    expect(inspectionCapabilitiesFor('inspector', null, 'InspectionScheduled').canReopen).toBeFalse();
    expect(inspectionCapabilitiesFor('inspector', COMPLETED, 'InspectionDone').canReopen).toBeTrue();
  });

  it('does not offer reopen to Verwaltung', () => {
    // §2 marks photos, notes and completion Inspector S / Admin — , so the action that re-enables
    // those edits belongs to the same person.
    expect(inspectionCapabilitiesFor('admin', COMPLETED, 'InspectionDone').canReopen).toBeFalse();
    expect(inspectionCapabilitiesFor('admin', null, 'InspectionScheduled').canReopen).toBeFalse();
  });

  it('never lets Bauleitung reassign, even their own open visit', () => {
    // Owning the work confers no say in who owns it — the mirror of the Lead assignment rule.
    expect(inspectionCapabilitiesFor('inspector', null, 'InspectionScheduled').canReassign).toBeFalse();
    expect(inspectionCapabilitiesFor('inspector', COMPLETED, 'InspectionDone').canReassign).toBeFalse();
  });
});
