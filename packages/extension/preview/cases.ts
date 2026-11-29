// The popup's preview cases, built from the examples in the native host contract.
// They use fake names only (acme, shop, fork-a).

import type { Lane, Route, Source, View } from '@devlanes/protocol';
import type { Claimed } from '../src/logins';
import type { LoginState } from '../src/popup/bridge';
import type { Snapshot, UseMethod, UseReply } from '../src/state';

/** One state of the popup, with the answers its fake background gives. */
export interface Case {
  name: string;
  title: string;
  snapshot: Snapshot;
  /** The URL of the active tab. */
  page?: string;
  /** The reply to `use` and `stop_and_use`. Without it, every switch succeeds. */
  answer?: (method: UseMethod) => UseReply;
  /** What the screenshot clicks first, by accessible name. */
  clicks?: string[];
  /** What shows once the clicks took effect. Without it, a switch's answer or the settings. */
  settled?: string;
  /** The button the screenshot gives keyboard focus last, by accessible name. */
  focus?: string;
  /** The login settings and saved logins. Without it, both settings are on and two projects have logins. */
  logins?: LoginState;
}

/** The saved logins of the settings cases. */
export const SAVED: LoginState = {
  settings: { fill: true, remember: true },
  saved: [
    { project: 'acme', count: 3 },
    { project: 'shop', count: 1 }
  ]
};

/** One state of the login menu. */
export interface MenuCase {
  name: string;
  title: string;
  claimed: Claimed;
  /** The login highlighted, as after the arrow keys. */
  selected?: number;
}

const ACME_LOGINS: Claimed = {
  project: 'acme',
  logins: [
    { username: 'alice@example.invalid', lane: 'acme@1', used: 3 },
    { username: 'admin', lane: 'acme@0', used: 2 },
    {
      username: 'a-very-long-test-account-name-for-checkout@example.invalid',
      lane: 'acme@2',
      used: 1
    }
  ]
};

/** Every menu case, in the order the index lists them. */
export const MENU_CASES: MenuCase[] = [
  { name: 'logins', title: 'Saved logins of a project', claimed: ACME_LOGINS },
  {
    name: 'selected',
    title: 'A login picked with the arrow keys',
    claimed: ACME_LOGINS,
    selected: 1
  },
  {
    name: 'one',
    title: 'One saved login',
    claimed: { project: 'shop', logins: [{ username: 'buyer', lane: 'shop@0', used: 1 }] }
  }
];

/** A route of `service` on `host`. The native host sends a wildcard route with no URL. */
function route(host: string, service: string, state = 'ready'): Route {
  return { host, url: host.startsWith('*.') ? null : `https://${host}`, service, state };
}

/** This machine's source of a lane. */
function local(state: string, branch: string, serving = true): Source {
  return { box: null, state, branch, serving };
}

/** A lane of `project`, with the name rule of the contract. */
function lane(
  project: string,
  index: number,
  parts: { name?: string; sources: Source[]; routes: Route[]; served_by?: string | null }
): Lane {
  const domain = index === 0 ? `${project}.localhost` : `${project}${index}.localhost`;
  const shaped: Lane = {
    ref: `${project}@${index}`,
    index,
    name: parts.name ?? (index === 0 ? 'main' : `lane${index}`),
    domain: parts.routes.length > 0 ? domain : null,
    sources: parts.sources,
    routes: parts.routes
  };
  if (parts.served_by !== undefined) {
    shaped.served_by = parts.served_by;
  }
  return shaped;
}

const ACME_LOCAL: Lane[] = [
  lane('acme', 0, {
    served_by: null,
    sources: [local('running', 'main')],
    routes: [route('app.acme.localhost', 'web'), route('api.acme.localhost', 'api')]
  }),
  lane('acme', 1, {
    served_by: null,
    sources: [local('running', 'feat/checkout')],
    routes: [route('app.acme1.localhost', 'web'), route('api.acme1.localhost', 'api', 'starting')]
  }),
  lane('acme', 2, {
    name: 'perf',
    served_by: null,
    sources: [local('failed', 'agent/perf-review-of-the-checkout-flow')],
    routes: [route('app.acme2.localhost', 'web', 'failed')]
  }),
  lane('acme', 3, {
    served_by: null,
    sources: [local('idle', 'fix/login')],
    routes: []
  })
];

const SHOP: View['projects'][number] = {
  name: 'shop',
  lanes: [
    lane('shop', 0, {
      served_by: null,
      sources: [local('idle', 'main')],
      routes: [route('shop.localhost', 'storefront', 'idle'), route('*.shop.localhost', 'tenants')]
    })
  ]
};

const LOCAL_VIEW: View = { boxes: [], projects: [{ name: 'acme', lanes: ACME_LOCAL }, SHOP] };

/** The contract's example lane: fork-a serves it, fork-b has it but was passed over. */
const MIRRORED = lane('acme', 0, {
  served_by: 'fork-a',
  sources: [
    local('idle', 'main', false),
    { box: 'fork-a', state: 'running', branch: null, serving: true },
    {
      box: 'fork-b',
      state: 'running',
      branch: null,
      serving: false,
      skipped: { cause: 'box_chosen', can_use: true }
    }
  ],
  routes: [route('app.acme.localhost', 'web')]
});

const BOXES_VIEW: View = {
  boxes: [
    { name: 'fork-a', state: 'connected' },
    { name: 'fork-b', state: 'connected' },
    { name: 'fork-c', state: 'reconnecting' }
  ],
  projects: [
    {
      name: 'acme',
      lanes: [
        MIRRORED,
        lane('acme', 1, {
          served_by: 'fork-b',
          sources: [{ box: 'fork-b', state: 'starting', branch: null, serving: true }],
          routes: [route('app.acme1.localhost', 'web', 'starting')]
        }),
        // Nothing serves acme@2, a case the popup still has to handle.
        lane('acme', 2, {
          sources: [local('idle', 'fix/login', false)],
          routes: []
        })
      ]
    }
  ]
};

/** acme@0 runs here, so a plain switch to fork-b would be refused. */
const RUNNING_HERE: View = {
  boxes: [{ name: 'fork-b', state: 'connected' }],
  projects: [
    {
      name: 'acme',
      lanes: [
        lane('acme', 0, {
          served_by: null,
          sources: [
            local('running', 'main'),
            {
              box: 'fork-b',
              state: 'running',
              branch: null,
              serving: false,
              skipped: { cause: 'local_running', can_use: false }
            }
          ],
          routes: [route('app.acme.localhost', 'web'), route('api.acme.localhost', 'api')]
        }),
        ACME_LOCAL[1] as Lane
      ]
    }
  ]
};

/** The idle services of {@link CHECKOUT}, one route each. */
const IDLE = ['docs', 'mail', 'storybook', 'metrics', 'search', 'cron', 'exports', 'webhooks'];

/** A lane as a real project has it: services on several hosts, one starting, one failed, idle ones. */
const CHECKOUT = lane('acme', 1, {
  name: 'feat-checkout',
  served_by: null,
  sources: [local('running', 'feat/checkout')],
  routes: [
    route('app.acme1.localhost', 'web'),
    route('admin.acme1.localhost', 'web'),
    route('api.acme1.localhost', 'api'),
    route('auth.acme1.localhost', 'auth'),
    route('jobs.acme1.localhost', 'worker', 'starting'),
    route('billing.acme1.localhost', 'billing', 'failed'),
    route('*.sites.acme1.localhost', 'sites'),
    ...IDLE.map((service) => route(`${service}.acme1.localhost`, service, 'idle'))
  ]
});

const LANE_VIEW: View = {
  boxes: [],
  projects: [
    {
      name: 'acme',
      lanes: [ACME_LOCAL[0] as Lane, CHECKOUT, ACME_LOCAL[2] as Lane, ACME_LOCAL[3] as Lane]
    },
    SHOP
  ]
};

const running: Snapshot['status'] = { state: 'running' };

/** A switch of acme@0 to fork-b that went through. */
const switched = {
  lane: 'acme@0',
  box: 'fork-b',
  previous: null,
  mirrored: true,
  pending: false,
  waits_for: null
};

/** Every preview case, in the order the index lists them. */
export const CASES: Case[] = [
  {
    name: 'local',
    title: 'Local lanes only',
    snapshot: { status: running, devlanes: '0.17.0', view: LOCAL_VIEW, notices: [] },
    page: 'https://app.acme.localhost/orders?page=2#latest'
  },
  {
    name: 'lane',
    title: "The tab's lane with many services",
    snapshot: { status: running, devlanes: '0.17.0', view: LANE_VIEW, notices: [] },
    page: 'https://admin.acme1.localhost/orders/7'
  },
  {
    name: 'lane-idle',
    title: "The tab's lane with its idle services shown",
    snapshot: { status: running, devlanes: '0.17.0', view: LANE_VIEW, notices: [] },
    page: 'https://admin.acme1.localhost/orders/7',
    clicks: [`Show ${IDLE.length} idle services`],
    settled: '.more[aria-expanded="true"]'
  },
  {
    name: 'lane-list',
    title: 'Every lane, from the lane of the tab',
    snapshot: { status: running, devlanes: '0.17.0', view: LANE_VIEW, notices: [] },
    page: 'https://admin.acme1.localhost/orders/7',
    clicks: ['All lanes'],
    settled: '.list'
  },
  {
    name: 'boxes',
    title: 'Boxes with a skipped lane',
    snapshot: {
      status: running,
      devlanes: '0.17.0',
      view: BOXES_VIEW,
      notices: [
        {
          id: 1,
          notice: {
            code: 'lane_switched',
            // The lane and the box on screen: fork-a serves acme@0 after this switch.
            lane: 'acme@0',
            from: 'fork-b',
            to: 'fork-a',
            message: 'acme@0 now comes from fork-a'
          }
        }
      ]
    },
    page: 'https://app.acme.localhost/'
  },
  {
    name: 'focus-chip',
    title: 'Keyboard focus on a lane to open the page in',
    snapshot: { status: running, devlanes: '0.17.0', view: BOXES_VIEW, notices: [] },
    page: 'https://app.acme.localhost/',
    focus: 'acme@1'
  },
  {
    name: 'focus-picker',
    title: 'Keyboard focus on a box to switch to',
    snapshot: { status: running, devlanes: '0.17.0', view: BOXES_VIEW, notices: [] },
    page: 'https://app.acme.localhost/',
    focus: 'fork-b'
  },
  {
    name: 'refusal',
    title: 'Switching a lane that runs here',
    snapshot: { status: running, devlanes: '0.17.0', view: RUNNING_HERE, notices: [] },
    page: 'https://app.acme.localhost/',
    clicks: ['fork-b']
  },
  {
    name: 'containers',
    title: 'Containers hold the ports',
    snapshot: { status: running, devlanes: '0.17.0', view: RUNNING_HERE, notices: [] },
    answer: (method) =>
      method === 'stop_and_use'
        ? {
            ok: false,
            error: {
              code: 'containers_hold_ports',
              message: 'The containers of acme@0 still hold its ports.',
              data: {
                commands: ['docker compose -p acme stop', 'docker stop acme-redis-1 acme-mail-1']
              }
            }
          }
        : { ok: true, result: switched },
    page: 'https://app.acme.localhost/',
    clicks: ['fork-b', 'Stop and switch']
  },
  {
    name: 'daemon-stopped',
    title: 'Daemon stopped',
    snapshot: {
      status: {
        state: 'daemon_stopped',
        message: "devlanes isn't running. Run devlanes in a terminal."
      },
      devlanes: '0.17.0',
      view: LOCAL_VIEW,
      notices: []
    }
  },
  {
    name: 'not-installed',
    title: 'Host not installed',
    snapshot: { status: { state: 'not_installed' }, notices: [] }
  },
  {
    name: 'not-allowed',
    title: "Host doesn't allow this extension",
    snapshot: { status: { state: 'not_allowed' }, notices: [] }
  },
  {
    name: 'outdated',
    title: 'Daemon outdated',
    snapshot: {
      status: {
        state: 'outdated',
        message: 'Restart the daemon with devlanes daemon restart.'
      },
      devlanes: '0.17.0',
      view: LOCAL_VIEW,
      notices: []
    }
  },
  {
    name: 'protocol-mismatch',
    title: 'Protocol mismatch',
    snapshot: { status: { state: 'protocol_mismatch', supported: [2] }, notices: [] }
  },
  {
    name: 'settings',
    title: 'Login settings with saved logins',
    snapshot: { status: running, devlanes: '0.17.0', view: LOCAL_VIEW, notices: [] },
    clicks: ['Login settings']
  },
  {
    name: 'settings-off',
    title: 'Login settings turned off, nothing saved',
    snapshot: { status: running, devlanes: '0.17.0', view: LOCAL_VIEW, notices: [] },
    logins: { settings: { fill: false, remember: false }, saved: [] },
    clicks: ['Login settings']
  },
  {
    name: 'settings-remember-off',
    title: 'Remembering off with logins still saved',
    snapshot: { status: running, devlanes: '0.17.0', view: LOCAL_VIEW, notices: [] },
    logins: { ...SAVED, settings: { fill: true, remember: false } },
    clicks: ['Login settings']
  },
  {
    name: 'settings-delete',
    title: 'Delete asking for a second click',
    snapshot: { status: running, devlanes: '0.17.0', view: LOCAL_VIEW, notices: [] },
    clicks: ['Login settings', 'Delete the saved logins of acme']
  },
  {
    name: 'host-failed',
    title: 'Host stopped',
    snapshot: {
      status: { state: 'host_failed', detail: 'Native host has exited.' },
      devlanes: '0.17.0',
      view: LOCAL_VIEW,
      notices: []
    }
  }
];
