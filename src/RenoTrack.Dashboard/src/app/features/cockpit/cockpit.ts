import { Role } from '../../core/auth/auth';
import { BackupStatusDto, DashboardSummaryDto, InspectionDetailDto, NotificationDeliveryDto, PagedResult, ProjectListItemDto } from '../../core/api/contracts';
import { FunnelRow } from '../../shared/charts/charts';

/** A headline figure, already formatted for the active language. */
export interface Kpi {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint: string;
  readonly alarming?: boolean;
  readonly route: readonly unknown[];
  readonly queryParams?: Readonly<Record<string, string>>;
}

/** One thing waiting on this user. Every entry routes somewhere real. */
export interface Decision {
  readonly id: string;
  readonly severity: 'high' | 'medium' | 'info';
  /** How many, or null for something that is not counted. */
  readonly count: number | null;
  readonly title: string;
  readonly hint: string;
  readonly value: string | null;
  readonly route: readonly unknown[];
  readonly queryParams?: Readonly<Record<string, string>>;
}

export interface Appointment {
  readonly id: number;
  readonly time: string;
  readonly customer: string;
  readonly address: string;
  /** Who goes. Null for an Inspector, whose plan holds only their own visits. */
  readonly inspector: string | null;
  readonly done: boolean;
}

export interface Schedule {
  readonly today: readonly Appointment[];
  readonly tomorrow: readonly Appointment[];
}

export interface ProjectRow {
  readonly id: number;
  readonly customer: string;
  readonly angebotNumber: string;
  readonly status: string;
  readonly agreed: string;
}

export interface Pipeline {
  readonly stages: readonly FunnelRow[];
  readonly successRate: string | null;
}

/** One independently loaded part of the page: its content, or why there is none. */
export type Part<T> = { readonly value: T; readonly error?: never } | { readonly value?: never; readonly error: string };

/** Everything the Cockpit loads from the API, before any label is written. */
export interface CockpitData {
  readonly role: Role;
  readonly summary: Part<DashboardSummaryDto>;
  /** Every visit from today through the next seven days. */
  readonly week: Part<readonly InspectionDetailDto[]>;
  readonly projects: Part<PagedResult<ProjectListItemDto>>;
  /** Null for an Inspector, who has no part in backups. */
  readonly backup: Part<BackupStatusDto> | null;
  /** Null for an Inspector, who has no part in email delivery (§9). */
  readonly failedMails: Part<PagedResult<NotificationDeliveryDto>> | null;
  readonly now: Date;
}

export interface Cockpit {
  readonly kpis: readonly Kpi[];
  readonly decisions: readonly Decision[];
  readonly pipeline: Pipeline | null;
  readonly schedule: Schedule | null;
  readonly projects: readonly ProjectRow[] | null;
}
