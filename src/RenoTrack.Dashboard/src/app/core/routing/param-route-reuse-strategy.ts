import { ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';

/**
 * Angular reuses a component when only a route parameter changes, so a page that reads its id once
 * (as the detail pages do) would keep showing the previous record after a jump such as
 * "Angebot überarbeiten" → the new revision. Routes marked `data: { newPagePerParam: true }` get a
 * fresh component whenever their parameters change; every other route keeps the default.
 */
export class ParamRouteReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, current: ActivatedRouteSnapshot): boolean {
    if (future.routeConfig !== current.routeConfig) {
      return false;
    }
    if (future.data['newPagePerParam'] !== true) {
      return true;
    }
    return JSON.stringify(future.params) === JSON.stringify(current.params);
  }
}
