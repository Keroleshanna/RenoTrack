import { Role } from '../core/auth/auth';
import { Strings } from '../core/i18n/strings';
import { canManageStaffAccounts } from '../features/benutzer/user-capabilities';

/** A navigation icon, drawn as stroked SVG paths on a 24 px grid. */
type Icon =
  | 'cockpit'
  | 'leads'
  | 'inspections'
  | 'angebote'
  | 'invoices'
  | 'projects'
  | 'catalog'
  | 'notifications'
  | 'users'
  | 'backup';

export interface NavItem {
  readonly label: string;
  /** Shown in the bar of a phone, where the full word does not fit. */
  readonly short?: string;
  readonly route: string;
  readonly icon: Icon;
  /** Carries the number of unseen news (D160). */
  readonly news?: true;
}

/** How many workspaces fit beside each other at the foot of a phone, next to "Mehr". */
export const MAIN_ITEMS = 4;

/** The paths of each icon. Kept here, not in an icon font: nine glyphs do not justify a dependency. */
export const ICON_PATHS: Record<Icon, string[]> = {
  // A cylinder: the database being saved.
  backup: ['M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3z', 'M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6', 'M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6'],
  cockpit: ['M3 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M14 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z', 'M14 14a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z', 'M3 18a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
  leads: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  inspections: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M16 3v4M8 3v4M3 11h18', 'M9 16l2 2 4-4'],
  angebote: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M9 13h6M9 17h4'],
  invoices: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6M9 12h6M9 16h3'],
  projects: ['M3 21h18', 'M5 21V9l7-5 7 5v12', 'M10 21v-6h4v6'],
  catalog: ['M4 19.5A2.5 2.5 0 0 1 6.5 17H20', 'M6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3z', 'M9 8h7'],
  notifications: ['M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9', 'M13.73 21a2 2 0 0 1-3.46 0'],
  users: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1'],
};

/**
 * The workspaces a role may actually reach. Invoices are Admin-only (§5), so the link is omitted rather
 * than shown and refused: a dead control implies a capability.
 */
export function navigationFor(role: Role | null, t: Strings): readonly NavItem[] {
  const items: NavItem[] = [
    { label: t.nav.cockpit, route: '/cockpit', icon: 'cockpit' },
    { label: t.nav.leads, route: '/leads', icon: 'leads' },
    { label: t.nav.inspections, short: t.nav.inspectionsShort, route: '/besichtigungen', icon: 'inspections' },
    { label: t.nav.angebote, route: '/angebote', icon: 'angebote' },
  ];

  if (role === 'admin') {
    items.push({ label: t.nav.invoices, route: '/rechnungen', icon: 'invoices' });
  }

  items.push({ label: t.nav.projects, route: '/projekte', icon: 'projects' });

  // Both roles browse the Catalog (§6 grants View F/F); only Admin sees the controls inside it.
  items.push({ label: t.nav.catalog, route: '/katalog', icon: 'catalog' });

  // Operational, not commercial, and Admin-only (§9) — so it sits last rather than beside the
  // workspaces, and an Inspector never sees the link at all.
  if (role === 'admin') {
    items.push({ label: t.nav.notifications, route: '/benachrichtigungen', icon: 'notifications', news: true });
  }

  // Account administration last of all: Admin only (§8), and used far less than the workspaces.
  if (canManageStaffAccounts(role)) {
    items.push({ label: t.nav.users, route: '/benutzer', icon: 'users' });
  }

  if (role === 'admin') {
    items.push({ label: t.nav.backup, route: '/sicherung', icon: 'backup' });
  }

  return items;
}
