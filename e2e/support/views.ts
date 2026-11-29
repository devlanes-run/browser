// Views the fake host sends, after the examples in the native host contract.

import type { Lane, Route, Source, View } from '@devlanes/protocol';

/** A route of `service` on `host`, ready unless `state` says otherwise. The native host sends a wildcard route with no URL. */
export function route(host: string, service: string, state = 'ready'): Route {
  return { host, url: host.startsWith('*.') ? null : `https://${host}`, service, state };
}

/** This machine's source of a lane. */
export function local(serving = true): Source {
  return { box: null, state: 'running', branch: 'main', serving };
}

/** A lane of `project`, named by the contract's rule, served by this machine unless `parts` says otherwise. */
export function lane(project: string, index: number, parts: Partial<Lane> = {}): Lane {
  return {
    ref: `${project}@${index}`,
    index,
    name: index === 0 ? 'main' : `lane${index}`,
    domain: index === 0 ? `${project}.localhost` : `${project}${index}.localhost`,
    served_by: null,
    sources: [local()],
    routes: [],
    ...parts
  };
}

/** `lane` without `served_by`, as the host sends a lane nothing serves. */
function unserved({ served_by: _, ...rest }: Lane): Lane {
  return rest;
}

/** Two acme lanes with a web and an api route each, and one shop lane. Only this machine serves them. */
export const LOCAL: View = {
  boxes: [],
  projects: [
    {
      name: 'acme',
      lanes: [
        lane('acme', 0, {
          routes: [route('app.acme.localhost', 'web'), route('api.acme.localhost', 'api')]
        }),
        lane('acme', 1, {
          routes: [route('app.acme1.localhost', 'web'), route('api.acme1.localhost', 'api')]
        })
      ]
    },
    { name: 'shop', lanes: [lane('shop', 0, { routes: [route('shop.localhost', 'web')] })] }
  ]
};

/**
 * The contract's example: fork-a serves acme@0, and fork-b has it too but the
 * daemon chose fork-a, so a plain `use` can switch to fork-b.
 */
export const BOXES: View = {
  boxes: [
    { name: 'fork-a', state: 'connected' },
    { name: 'fork-b', state: 'connected' }
  ],
  projects: [
    {
      name: 'acme',
      lanes: [
        lane('acme', 0, {
          served_by: 'fork-a',
          sources: [
            local(false),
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
        }),
        lane('acme', 1, { routes: [route('app.acme1.localhost', 'web')] })
      ]
    }
  ]
};

/** The idle services of {@link LARGE}'s big lane, one route each. */
export const IDLE_SERVICES = [
  'mail',
  'queue',
  'cron',
  'metrics',
  'logs',
  'traces',
  'cache',
  'files',
  'images',
  'pdf',
  'export',
  'import',
  'sync',
  'webhooks',
  'notify',
  'sms',
  'push',
  'chat',
  'feeds',
  'reports',
  'audit',
  'flags',
  'geo',
  'tax',
  'invoices',
  'payouts',
  'ledger',
  'rates',
  'catalog',
  'reviews',
  'ratings',
  'promo',
  'loyalty',
  'gifts',
  'returns',
  'shipping',
  'tracking',
  'labels'
];

/**
 * A big lane, as a real project has: acme@0 routes about 50 hostnames, most of
 * them idle, with services on several hosts, wildcards, one failed and one
 * starting. Four boxes aren't connected, and a second project has two lanes.
 */
export const LARGE: View = {
  boxes: [
    { name: 'fork-a', state: 'needs_auth' },
    { name: 'fork-b', state: 'reconnecting' },
    { name: 'fork-c', state: 'needs_pairing' },
    { name: 'fork-d', state: 'connecting' }
  ],
  projects: [
    {
      name: 'acme',
      lanes: [
        lane('acme', 0, {
          sources: [{ box: null, state: 'running', branch: 'main', serving: true }],
          routes: [
            route('app.acme.localhost', 'web'),
            route('admin.acme.localhost', 'web'),
            route('www.acme.localhost', 'web', 'idle'),
            route('api.acme.localhost', 'api'),
            route('api-v2.acme.localhost', 'api'),
            route('auth.acme.localhost', 'auth'),
            route('docs.acme.localhost', 'docs'),
            route('ws.acme.localhost', 'realtime', 'starting'),
            route('billing.acme.localhost', 'billing', 'failed'),
            route('search.acme.localhost', 'search'),
            route('*.sites.acme.localhost', 'sites'),
            route('storybook.acme.localhost', 'storybook-for-the-checkout-components'),
            route('gateway.example.invalid', 'gateway'),
            ...IDLE_SERVICES.map((service) => route(`${service}.acme.localhost`, service, 'idle'))
          ]
        }),
        lane('acme', 1, {
          name: 'feat-checkout',
          sources: [{ box: null, state: 'running', branch: 'feat/checkout', serving: true }],
          routes: [
            route('app.acme1.localhost', 'web'),
            route('api.acme1.localhost', 'api', 'starting'),
            route('mail.acme1.localhost', 'mail', 'idle')
          ]
        }),
        lane('acme', 2, {
          name: 'perf',
          sources: [{ box: null, state: 'idle', branch: 'agent/perf-review', serving: true }],
          routes: [route('app.acme2.localhost', 'web', 'idle')]
        }),
        // Only fork-a has acme@3, and fork-a isn't connected, so nothing serves it.
        unserved(
          lane('acme', 3, {
            sources: [{ box: 'fork-a', state: 'running', branch: null, serving: false }]
          })
        )
      ]
    },
    {
      name: 'shop',
      lanes: [
        lane('shop', 0, {
          routes: [route('shop.localhost', 'storefront'), route('*.shop.localhost', 'tenants')]
        }),
        lane('shop', 1, { routes: [route('shop1.localhost', 'storefront', 'failed')] })
      ]
    }
  ]
};

/** Two acme lanes with an app and a wildcard for tenant sites, which has no URL. */
export const WILDCARD: View = {
  boxes: [],
  projects: [
    {
      name: 'acme',
      lanes: [
        lane('acme', 0, {
          routes: [route('app.acme.localhost', 'web'), route('*.sites.acme.localhost', 'sites')]
        }),
        lane('acme', 1, {
          routes: [route('app.acme1.localhost', 'web'), route('*.sites.acme1.localhost', 'sites')]
        })
      ]
    }
  ]
};
