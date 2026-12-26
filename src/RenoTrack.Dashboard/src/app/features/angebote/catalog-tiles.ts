import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

import { CatalogItemDto } from '../../core/api/contracts';
import { RenoTrackApi } from '../../core/api/renotrack-api';
import { I18n } from '../../core/i18n/i18n';
import { Icon } from '../../shared/ui/icons';
import { SearchField } from '../../shared/ui/search-field';
import { catalogIcon } from './catalog-icon';

/** What a screen of tiles holds. Everything else is found by searching. */
const TILES = 24;

/**
 * The Catalog as tiles, the services quoted most often first (Wireframe D2, D162).
 *
 * Retired entries never appear, and there is no switch to include them: BR-12 makes retirement a rule
 * about what can be found, and a line already built from such an entry keeps working (BR-14).
 */
@Component({
  selector: 'app-catalog-tiles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon, SearchField],
  templateUrl: './catalog-tiles.html',
  styleUrl: './catalog-tiles.scss',
})
export class CatalogTiles {
  /** The ids of the services the open section holds already. */
  readonly used = input.required<ReadonlySet<number>>();
  readonly pressed = output<CatalogItemDto>();
  /** A line written by hand. */
  readonly own = output<void>();

  private readonly api = inject(RenoTrackApi);
  protected readonly i18n = inject(I18n);
  protected readonly t = this.i18n.t;
  protected readonly icon = catalogIcon;

  protected readonly term = signal('');
  private readonly searches = new Subject<string>();
  /** Null when they could not be loaded. */
  protected readonly tiles = signal<readonly CatalogItemDto[] | null>([]);
  protected readonly loading = signal(true);

  constructor() {
    // The same term asked twice is asked twice: a colleague may have added an entry in between (FR-4.10).
    this.searches
      .pipe(
        startWith(''),
        switchMap((term) => {
          this.loading.set(true);
          // Caught inside, so that one failed search does not end the stream for the next one.
          return this.api.catalogItems(term, TILES, 'MostUsed').pipe(
            map(({ items }) => items),
            catchError(() => of(null)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((tiles) => {
        this.tiles.set(tiles);
        this.loading.set(false);
      });
  }

  protected search(term: string): void {
    this.term.set(term);
    this.searches.next(term);
  }
}
