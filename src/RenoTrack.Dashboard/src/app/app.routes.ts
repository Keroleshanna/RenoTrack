import { Routes } from '@angular/router';

import { authGuard, passwordChangeGuard, roleGuard } from './core/auth/auth-guard';
import { unsavedChangesGuard } from './core/forms/unsaved-changes';

/**
 * The application's routes.
 *
 * **`/cockpit` is the landing page**, the station board (D162). The address kept its old name, because
 * people have it bookmarked.
 *
 * German path segments throughout, matching the product's primary language. The English UI
 * translates labels, never URLs — a URL is an address, not a string a user reads (D79).
 *
 * `title` is a key, not a text: `LocalizedTitle` turns it into the current language.
 *
 * **Guards are presentation, never a security boundary** (CLAUDE.md §23). Every endpoint behind
 * these screens carries its own `[Authorize]`; deleting this file would make the app ruder, not less
 * secure. `/rechnungen` carries a role guard because `PermissionMatrix.md` §5 makes every Invoice
 * action Admin-only, so sending an Inspector there would only earn them a 403.
 */
export const routes: Routes = [
  {
    path: 'anmelden',
    title: 'login',
    loadComponent: () => import('./features/login/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'cockpit',
    title: 'cockpit',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/board/board-page').then((m) => m.BoardPage),
  },
  {
    path: 'leads',
    title: 'leads',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/workspaces/leads-page').then((m) => m.LeadsPage),
  },
  {
    path: 'leads/:id',
    title: 'leads',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/leads/lead-detail-page').then((m) => m.LeadDetailPage),
  },
  {
    // The notebook of one customer (D157), for both roles: written on site, read at the desk.
    path: 'leads/:id/notizen',
    title: 'notebook',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/notizen/notebook-page').then((m) => m.NotebookPage),
  },
  {
    path: 'besichtigungen',
    title: 'inspections',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/workspaces/inspections-page').then((m) => m.InspectionsPage),
  },
  {
    // Wireframe C3, the on-site screen. Both roles may open it (§2 gives Admin "F" on viewing an
    // Inspection); only the assigned Inspector gets the controls, and only until BR-10 closes it.
    path: 'besichtigungen/:id',
    title: 'inspections',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/besichtigungen/inspection-detail-page').then(
        (m) => m.InspectionDetailPage,
      ),
  },
  {
    path: 'angebote',
    title: 'angebote',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/workspaces/angebote-page').then((m) => m.AngebotePage),
  },
  {
    // The builder (Wireframe D1) and the review screen (D3) are one route: D3 is D1's read view,
    // and what differs is capability, not layout. See `angebot-capabilities.ts`.
    path: 'angebote/:id',
    title: 'angebote',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    // A duplicate or a revision opens from this same page: a new id must be a new page.
    data: { newPagePerParam: true },
    loadComponent: () =>
      import('./features/angebote/angebot-detail-page').then((m) => m.AngebotDetailPage),
  },
  {
    path: 'rechnungen',
    title: 'invoices',
    canActivate: [roleGuard('admin')],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/workspaces/invoices-page').then((m) => m.InvoicesPage),
  },
  {
    path: 'projekte',
    title: 'projects',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/workspaces/projects-page').then((m) => m.ProjectsPage),
  },
  {
    // Readable by both roles (§5 grants Inspector "R"), so no role guard — the Invoice *actions* on
    // it are Admin-only, and each endpoint enforces that itself.
    path: 'projekte/:id',
    title: 'projects',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/projekte/project-detail-page').then((m) => m.ProjectDetailPage),
  },
  {
    // Wireframe F1. Both roles read the Catalog (§6 grants View F/F), so no role guard — the
    // management controls inside are Admin-only, and each endpoint enforces that itself.
    path: 'katalog',
    title: 'catalog',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/catalog/catalog-page').then((m) => m.CatalogPage),
  },
  {
    // `PermissionMatrix.md` §9 gives an Inspector no access to either action, so the role guard
    // spares them a screen that would 403 on every request.
    path: 'benachrichtigungen',
    title: 'notifications',
    canActivate: [roleGuard('admin')],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./features/notifications/notifications-page').then((m) => m.NotificationsPage),
  },
  {
    // `PermissionMatrix.md` §8 (D117): only Admin manages accounts, and only Inspector accounts.
    path: 'benutzer',
    title: 'users',
    canActivate: [roleGuard('admin')],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/benutzer/users-page').then((m) => m.UsersPage),
  },
  {
    // Admin only: backing up is an office task, and the API refuses everyone else anyway.
    path: 'sicherung',
    title: 'backup',
    canActivate: [roleGuard('admin')],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/backup/backup-page').then((m) => m.BackupPage),
  },
  {
    // The own password, for both roles. The one route a forced account may reach — so its guard
    // checks the session only, and every other guard redirects here while the flag is set.
    path: 'konto/passwort',
    title: 'changePassword',
    canActivate: [passwordChangeGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/konto/password-page').then((m) => m.PasswordPage),
  },
  {
    // Never navigated to by a link: the guards show it in place of a page while the server cannot be
    // reached, leaving the address bar on the page that was asked for.
    path: 'keine-verbindung',
    title: 'connection',
    loadComponent: () =>
      import('./features/connection/no-connection-page').then((m) => m.NoConnectionPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'cockpit' },
  { path: '**', redirectTo: 'cockpit' },
];
