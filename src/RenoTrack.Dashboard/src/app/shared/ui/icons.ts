import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Every icon of the Dashboard: stroked paths on a 24 px grid, two pixels wide with round ends.
 *
 * Kept here, not in an icon font: a few dozen outlines do not justify a dependency (D75), and an icon
 * that is only decoration never needs a name of its own.
 */
export const ICONS = {
  // The road
  customer: 'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 21v-1a7 7 0 0 1 11-5.7M18 14v6M15 17h6',
  house: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  document: 'M6 3h8l4 4v14H6zM9 12h6M9 16h4',
  hourglass: 'M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9',
  hammer: 'M14 4l6 6-3 3-6-6zM12.5 8.5L4 17l3 3 8.5-8.5',
  euro: 'M18 6a7 7 0 1 0 0 12M4 10h9M4 14h9',

  // What to do
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 12.5v5M9.5 15h5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  pen: 'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4',
  send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z',
  phone: 'M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  check: 'M5 13l4 4L19 7',
  pause: 'M9 5v14M15 5v14',

  // Contact
  chat: 'M4 5h16v11H9l-5 4z',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  pin: 'M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',

  // Getting around
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M19 12H5M11 6l-6 6 6 6',
  next: 'M9 5l7 7-7 7',
  previous: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
  board: 'M3 12h18M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  visits: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  catalog: 'M5 4h14v16H5zM9 4v16M12 9h4',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  backup: 'M4 6c0-1.66 3.58-3 8-3s8 1.34 8 3-3.58 3-8 3-8-1.34-8-3zM4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l9-9M16 7l3 3',
  leave: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  note: 'M5 3h14v12l-5 6H5zM14 21v-6h5M9 8h6M9 12h3',

  // The catalog's tiles
  crane: 'M4 20h16M7 20L11 5h2l4 15M9 13h6',
  container: 'M2 9h20l-3 10H5zM8 9v10M16 9v10M12 9v10',
  drop: 'M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z',
  wallTiles: 'M4 4h16v16H4zM4 9.3h16M4 14.6h16M12 4v5.3M8 9.3v5.3M16 9.3v5.3M12 14.6V20',
  floorTiles: 'M7 6h10l5 13H2zM12 6v13M4.5 12.5h15',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  profile: 'M5 4v15h15M9 4v11h11',
  panels: 'M4 4h16v16H4zM9.3 4v16M14.6 4v16',
  door: 'M6 21V3h12v18M3 21h18M14.5 12v1',
  window: 'M4 4h16v16H4zM12 4v16M4 12h16',
  planks: 'M3 5h18v14H3zM3 9.7h18M3 14.3h18M10 5v4.7M15 9.7v4.6M8 14.3V19',
  roller: 'M4 4h14v6H4zM18 7h3v5h-9v3M10 15h4v6h-4z',
  bolt: 'M13 2L5 14h6l-1 8 9-13h-6z',
  flame: 'M12 21a6 6 0 0 0 6-6c0-5-6-7-5-12-4 2-7 7-7 11a6 6 0 0 0 6 7z',
  tile: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
} as const;

export type IconName = keyof typeof ICONS;

/** Decoration only: whatever carries it says in words what it means. */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path [attr.d]="path()" /></svg>
  `,
  styles: `
    :host {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: var(--icon-size, 22px);
      height: var(--icon-size, 22px);
    }
    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => ICONS[this.name()]);
}
