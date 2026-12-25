import { PROJECT_STATUSES } from '../../core/api/contracts';
import { projectCapabilitiesFor } from './project-capabilities';

describe('projectCapabilitiesFor', () => {
  const allowed = (role: 'admin' | 'inspector' | null, action: 'canInvoice' | 'canComplete' | 'canHold' | 'canResume') =>
    PROJECT_STATUSES.filter((status) => projectCapabilitiesFor(role, status)[action]);

  it('completes and pauses only an active project, and resumes only a paused one', () => {
    expect(allowed('admin', 'canInvoice')).toEqual(['Active', 'OnHold']);
    expect(allowed('admin', 'canComplete')).toEqual(['Active']);
    expect(allowed('admin', 'canHold')).toEqual(['Active']);
    expect(allowed('admin', 'canResume')).toEqual(['OnHold']);
  });

  it('offers nothing to anybody else', () => {
    for (const role of ['inspector', null] as const) {
      expect(allowed(role, 'canInvoice')).toEqual([]);
      expect(allowed(role, 'canComplete')).toEqual([]);
      expect(allowed(role, 'canHold')).toEqual([]);
      expect(allowed(role, 'canResume')).toEqual([]);
    }
  });
});
