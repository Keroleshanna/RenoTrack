import { ANGEBOT_STATUSES, AngebotStatusDto } from '../../core/api/contracts';
import { EDITABLE_STATUSES, capabilitiesFor } from './angebot-capabilities';

/**
 * The permission rules the Angebot screen renders, tested exhaustively over every status.
 *
 * **Exhaustive, not happy-path**, for the same reason `CLAUDE.md` §14 tests a guarded state machine
 * from every state: what matters about a permission table is where it says *no*, and a spot check of
 * the two interesting states proves nothing about the other five.
 *
 * These are presentation rules. The server enforces the real boundary — that is not a reason to test
 * these loosely, it is the reason they must agree with it exactly.
 */
describe('Angebot capabilities', () => {
  const OTHER: readonly AngebotStatusDto[] = ANGEBOT_STATUSES;

  describe('Bauleitung (Inspector)', () => {
    it('may edit exactly the two editable states (StateMachine.md §2.4)', () => {
      const editable = OTHER.filter((status) => capabilitiesFor('inspector', status).canEdit);

      expect(editable).toEqual([...EDITABLE_STATUSES]);
    });

    /**
     * Submitting is available from **both** editable states.
     *
     * This test previously asserted `['Draft']` only, mirroring an aggregate that accepted nothing
     * else. QA found the dead end that created: an Inspector who read the Admin's comment and
     * concluded nothing needed changing had no way to send the quote back, because reaching
     * `Draft` required editing something first. The workaround — adding and deleting a section to
     * "unlock" it — is a state change made purely to satisfy a guard.
     *
     * The aggregate now accepts either editable state; this asserts the screen agrees with it,
     * which is the whole contract of this module.
     */
    it('may submit from either editable state, so a returned quote can go straight back', () => {
      const submittable = OTHER.filter(
        (status) => capabilitiesFor('inspector', status).canSubmitForReview,
      );

      expect(submittable).toEqual([...EDITABLE_STATUSES]);
      expect(capabilitiesFor('inspector', 'ChangesRequested').canSubmitForReview).toBeTrue();
    });

    it('flags ChangesRequested as awaiting rework, so the screen can explain the next step', () => {
      expect(capabilitiesFor('inspector', 'ChangesRequested').awaitingRework).toBeTrue();
      expect(capabilitiesFor('inspector', 'Draft').awaitingRework).toBeFalse();
    });

    it('never reviews, sends, re-sends or converts — every one of those is Admin "F" (§4, §5)', () => {
      for (const status of OTHER) {
        const capabilities = capabilitiesFor('inspector', status);

        expect(capabilities.canReview).toBeFalse();
        expect(capabilities.canReturnForCorrection).toBeFalse();
        expect(capabilities.canSend).toBeFalse();
        expect(capabilities.canResend).toBeFalse();
        expect(capabilities.canOpenWhatsApp).toBeFalse();
      expect(capabilities.canMarkSent).toBeFalse();
      expect(capabilities.canRecordDecision).toBeFalse();
        expect(capabilities.canRevise).toBeFalse();
        expect(capabilities.canConvertToProject).toBeFalse();
      }
    });

    it('may always contribute a custom line to the Catalog — §6 grants it flatly', () => {
      for (const status of OTHER) {
        expect(capabilitiesFor('inspector', status).canSaveCustomItemToCatalog).toBeTrue();
      }
    });

    it('may duplicate from any status — §3 names past drafts and decided quotes alike', () => {
      // Not state-scoped on purpose: a finished quote is the most useful template there is. The
      // rules that do apply (ownership of source and target, one active quote per Lead) need data
      // this function does not have, so they stay server-side.
      for (const status of OTHER) {
        expect(capabilitiesFor('inspector', status).canDuplicate).toBeTrue();
      }
    });
  });

  describe('Verwaltung (Admin)', () => {
    /**
     * Inverted by D115. This test asserted "never edits — §3 marks that R". The Product Owner gave
     * the Admin the Inspector's full operational capability on an editable Angebot, so the same rule
     * is now pinned the other way — and still exhaustively, because what matters is that `InReview`
     * and every later state stay closed to the Admin as well.
     */
    it('may edit exactly the two editable states, like the Inspector (D115)', () => {
      const editable = OTHER.filter((status) => capabilitiesFor('admin', status).canEdit);

      expect(editable).toEqual([...EDITABLE_STATUSES]);
    });

    it('may submit from either editable state (D115)', () => {
      const submittable = OTHER.filter(
        (status) => capabilitiesFor('admin', status).canSubmitForReview,
      );

      expect(submittable).toEqual([...EDITABLE_STATUSES]);
    });

    it('may take a quote back for correction only while it is in review (FR-5.5, D115)', () => {
      const returnable = OTHER.filter(
        (status) => capabilitiesFor('admin', status).canReturnForCorrection,
      );

      expect(returnable).toEqual(['InReview']);
    });

    it('is never shown the author-addressed rework explanation', () => {
      for (const status of OTHER) {
        expect(capabilitiesFor('admin', status).awaitingRework).toBeFalse();
      }
    });

    it('reviews only what is actually in review', () => {
      const reviewable = OTHER.filter((status) => capabilitiesFor('admin', status).canReview);

      expect(reviewable).toEqual(['InReview']);
    });

    it('sends only after internal approval (BR-1 is the gate)', () => {
      const sendable = OTHER.filter((status) => capabilitiesFor('admin', status).canSend);

      expect(sendable).toEqual(['ApprovedInternally']);
    });

    it('re-issues the link only while Sent — the one window a link exists undecided (D99)', () => {
      expect(OTHER.filter((status) => capabilitiesFor('admin', status).canOpenWhatsApp)).toEqual(['Sent']);
      const resendable = OTHER.filter((status) => capabilitiesFor('admin', status).canResend);

      expect(resendable).toEqual(['Sent']);
    });

    it('marks as sent only what may be sent — the same gate as Send', () => {
      const markable = OTHER.filter((status) => capabilitiesFor('admin', status).canMarkSent);

      expect(markable).toEqual(['ApprovedInternally']);
    });

    it('records the customer decision only while Sent', () => {
      const decidable = OTHER.filter((status) => capabilitiesFor('admin', status).canRecordDecision);

      expect(decidable).toEqual(['Sent']);
    });

    it('revises only a sent or declined quote', () => {
      const revisable = OTHER.filter((status) => capabilitiesFor('admin', status).canRevise);

      expect(revisable).toEqual(['Sent', 'CustomerRejected']);
    });

    it('converts only a customer-approved quote (BR-2)', () => {
      const convertible = OTHER.filter(
        (status) => capabilitiesFor('admin', status).canConvertToProject,
      );

      expect(convertible).toEqual(['CustomerApproved']);
    });

    it('never saves a Catalog item from a line and never duplicates — both stay Inspector-only', () => {
      for (const status of OTHER) {
        const capabilities = capabilitiesFor('admin', status);

        // §6: the Admin curates the Catalog directly instead.
        expect(capabilities.canSaveCustomItemToCatalog).toBeFalse();

        // §3 marks duplication Inspector S / Admin — ; D115 kept creating and duplicating as non-goals.
        expect(capabilities.canDuplicate).toBeFalse();
      }
    });
  });

  /**
   * A session with no resolved role must reach nothing.
   *
   * `Auth.roleFrom` already fails secure by mapping anything unrecognised to the *narrower* role, so
   * `null` here only occurs before a session exists — and "before a session exists" must not be a
   * state in which the screen offers a commercial action.
   */
  it('grants nothing without a role', () => {
    for (const status of OTHER) {
      const capabilities = capabilitiesFor(null, status);

      expect(capabilities.canEdit).toBeFalse();
      expect(capabilities.canSubmitForReview).toBeFalse();
      expect(capabilities.canReview).toBeFalse();
      expect(capabilities.canReturnForCorrection).toBeFalse();
      expect(capabilities.canSend).toBeFalse();
      expect(capabilities.canResend).toBeFalse();
      expect(capabilities.canMarkSent).toBeFalse();
      expect(capabilities.canRecordDecision).toBeFalse();
      expect(capabilities.canRevise).toBeFalse();
      expect(capabilities.canConvertToProject).toBeFalse();
      expect(capabilities.canSaveCustomItemToCatalog).toBeFalse();
      expect(capabilities.canDuplicate).toBeFalse();
      expect(capabilities.awaitingRework).toBeFalse();
    }
  });
});
