import type { Lane, Project, Route, View } from '@devlanes/protocol';

/** A lane of the view with its project. */
export interface LaneAt {
  project: Project;
  lane: Lane;
}

/** The routes of one service of a lane, with the worst of their states. */
export interface Service {
  name: string;
  state: string;
  routes: Route[];
  /** True when the current tab is on one of its routes. */
  here: boolean;
}

/**
 * How bad a route state is: failed, then any state on its way somewhere such as
 * `starting`, then ready, then idle. A state a newer daemon adds counts as busy,
 * so it shows instead of hiding with the idle services.
 */
function rank(state: string): number {
  switch (state) {
    case 'failed':
      return 3;
    case 'ready':
      return 1;
    case 'idle':
      return 0;
    default:
      return 2;
  }
}

/** The worst state of `routes`, or `idle` for none. */
function worst(routes: Route[]): string {
  let state = 'idle';
  for (const route of routes) {
    if (rank(route.state) > rank(state)) {
      state = route.state;
    }
  }
  return state;
}

/**
 * The services of `lane`, grouped by `route.service`. The service of `at`, the
 * route the current tab is on, comes first, then failed, busy, ready and idle
 * ones, each group in the daemon's order.
 */
export function services(lane: Lane, at: Route | undefined): Service[] {
  const groups = new Map<string, Route[]>();
  for (const route of lane.routes) {
    const group = groups.get(route.service);
    if (group) {
      group.push(route);
    } else {
      groups.set(route.service, [route]);
    }
  }
  const list = [...groups].map(([name, routes]) => ({
    name,
    state: worst(routes),
    routes,
    here: at !== undefined && routes.includes(at)
  }));
  // The sort is stable, so the daemon's order holds inside each group.
  const key = (service: Service) => (service.here ? 4 : rank(service.state));
  return list.sort((a, b) => key(b) - key(a));
}

/** True when the table hides `service` behind the idle line. The tab's own service always shows. */
export function hidden(service: Service): boolean {
  return service.state === 'idle' && !service.here;
}

/**
 * How many services of `lane` are in each state that isn't idle, least bad
 * first, for the lane list. Empty when nothing runs.
 */
export function stateCounts(lane: Lane): { state: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const service of services(lane, undefined)) {
    if (service.state !== 'idle') {
      counts.set(service.state, (counts.get(service.state) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([state, count]) => ({ state, count }))
    .sort((a, b) => rank(a.state) - rank(b.state));
}

/** The lane `ref` with its project, or `undefined` when the view no longer has it. */
export function findLane(view: View, ref: string): LaneAt | undefined {
  for (const project of view.projects) {
    const lane = project.lanes.find((each) => each.ref === ref);
    if (lane) {
      return { project, lane };
    }
  }
  return undefined;
}

/**
 * The lane the popup opens on: the one of `at`, the route the current tab is on,
 * else the only lane of the view. `undefined` opens the lane list.
 */
export function openingLane(view: View, at: LaneAt | undefined): LaneAt | undefined {
  if (at) {
    return { project: at.project, lane: at.lane };
  }
  const all = view.projects.flatMap((project) => project.lanes.map((lane) => ({ project, lane })));
  return all.length === 1 ? all[0] : undefined;
}

/**
 * `host` split before `.domain`, so the popup can dim the part every host of
 * the lane shares. A host outside the domain, or the domain itself, is all label.
 */
export function splitHost(host: string, domain: string | null): { label: string; rest: string } {
  const suffix = domain ? `.${domain.toLowerCase()}` : undefined;
  const at = suffix ? host.toLowerCase().lastIndexOf(suffix) : -1;
  // The suffix has to end the hostname, or be followed by the port.
  if (suffix && at > 0 && /^(:\d+)?$/.test(host.slice(at + suffix.length))) {
    return { label: host.slice(0, at), rest: host.slice(at) };
  }
  return { label: host, rest: '' };
}
