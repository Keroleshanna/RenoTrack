import { ActivatedRouteSnapshot, Route } from '@angular/router';

import { ParamRouteReuseStrategy } from './param-route-reuse-strategy';

describe('ParamRouteReuseStrategy', () => {
  const strategy = new ParamRouteReuseStrategy();

  function snapshot(routeConfig: Route, params: Record<string, string>): ActivatedRouteSnapshot {
    return { routeConfig, params, data: routeConfig.data ?? {} } as unknown as ActivatedRouteSnapshot;
  }

  it('gives a marked route a new page when its id changes', () => {
    const route: Route = { path: 'angebote/:id', data: { newPagePerParam: true } };

    expect(strategy.shouldReuseRoute(snapshot(route, { id: '9' }), snapshot(route, { id: '1' }))).toBeFalse();
    expect(strategy.shouldReuseRoute(snapshot(route, { id: '1' }), snapshot(route, { id: '1' }))).toBeTrue();
  });

  it('keeps the default for every other route', () => {
    const route: Route = { path: 'leads/:id' };
    const other: Route = { path: 'projekte/:id' };

    expect(strategy.shouldReuseRoute(snapshot(route, { id: '9' }), snapshot(route, { id: '1' }))).toBeTrue();
    expect(strategy.shouldReuseRoute(snapshot(other, { id: '1' }), snapshot(route, { id: '1' }))).toBeFalse();
  });
});
