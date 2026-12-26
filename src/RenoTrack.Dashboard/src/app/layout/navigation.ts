import { Role } from '../core/auth/auth';
import { Strings } from '../core/i18n/strings';
import { canManageStaffAccounts } from '../features/benutzer/user-capabilities';
import { IconName } from '../shared/ui/icons';

export interface NavItem {
  readonly label: string;
  readonly route: string;
  readonly icon: IconName;
  /** A workspace used all day: it also stands in the header of every page that is not the board. */
  readonly main?: true;
  /** Carries the number of unseen news (D160). */
  readonly news?: true;
}

/**
 * The workspaces a role may actually reach. Invoices are Admin-only (§5), so the link is omitted rather
 * than shown and refused: a dead control implies a capability.
 */
export function navigationFor(role: Role | null, t: Strings): readonly NavItem[] {
  const items: NavItem[] = [
    { label: t.nav.cockpit, route: '/cockpit', icon: 'board', main: true },
    { label: t.nav.leads, route: '/leads', icon: 'people', main: true },
    { label: t.nav.inspections, route: '/besichtigungen', icon: 'visits', main: true },
    { label: t.nav.angebote, route: '/angebote', icon: 'document', main: true },
    { label: t.nav.projects, route: '/projekte', icon: 'hammer', main: true },
  ];

  if (role === 'admin') {
    items.push({ label: t.nav.invoices, route: '/rechnungen', icon: 'invoice', main: true });
  }

  // Both roles browse the Catalog (§6 grants View F/F); only Admin sees the controls inside it.
  items.push({ label: t.nav.catalog, route: '/katalog', icon: 'catalog' });

  // Operational, not commercial, and Admin-only (§9), so an Inspector never sees the link at all.
  if (role === 'admin') {
    items.push({ label: t.nav.notifications, route: '/benachrichtigungen', icon: 'bell', news: true });
  }

  // Account administration last of all: Admin only (§8), and used far less than the workspaces.
  if (canManageStaffAccounts(role)) {
    items.push({ label: t.nav.users, route: '/benutzer', icon: 'user' });
  }

  if (role === 'admin') {
    items.push({ label: t.nav.backup, route: '/sicherung', icon: 'backup' });
  }

  return items;
}
