import { LEAD_STATUSES } from '../../core/api/contracts';
import { canDisqualifyLead } from './lead-capabilities';

describe('Lead capabilities (BR-16)', () => {
  it('offers Verwaltung disqualification in exactly the three states before an Angebot', () => {
    expect(LEAD_STATUSES.filter((status) => canDisqualifyLead('admin', status))).toEqual([
      'New',
      'InspectionScheduled',
      'InspectionDone',
    ]);
  });

  it('offers it to nobody else, in any state', () => {
    for (const role of ['inspector', null] as const) {
      expect(LEAD_STATUSES.filter((status) => canDisqualifyLead(role, status))).toEqual([]);
    }
  });
});
