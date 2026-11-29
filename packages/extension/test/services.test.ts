import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Lane, Route, View } from '@devlanes/protocol';
import { findLane, hidden, openingLane, services, splitHost, stateCounts } from '../src/services';

/** A route of `service` on `host` in `state`. A wildcard route has no URL, as in the contract. */
function route(host: string, service: string, state: string): Route {
  return { host, url: host.startsWith('*.') ? null : `https://${host}`, service, state };
}

/** A local acme lane with `routes`. */
function lane(index: number, routes: Route[]): Lane {
  return {
    ref: `acme@${index}`,
    index,
    name: `lane${index}`,
    domain: `acme${index}.localhost`,
    served_by: null,
    sources: [{ box: null, state: 'running', branch: 'main', serving: true }],
    routes
  };
}

const HERE = route('admin.acme1.localhost', 'admin', 'ready');
const MIXED = lane(1, [
  route('app.acme1.localhost', 'web', 'ready'),
  route('mail.acme1.localhost', 'mail', 'idle'),
  route('api.acme1.localhost', 'api', 'ready'),
  route('api2.acme1.localhost', 'api', 'failed'),
  route('ws.acme1.localhost', 'ws', 'starting'),
  route('www.acme1.localhost', 'web', 'idle'),
  HERE,
  route('jobs.acme1.localhost', 'jobs', 'migrating'),
  route('cron.acme1.localhost', 'cron', 'idle')
]);

describe('services', () => {
  it("puts the tab's service first, then failed, busy, ready and idle, in the daemon's order", () => {
    assert.deepEqual(
      services(MIXED, HERE).map(({ name, state }) => [name, state]),
      [
        ['admin', 'ready'],
        ['api', 'failed'],
        ['ws', 'starting'],
        ['jobs', 'migrating'],
        ['web', 'ready'],
        ['mail', 'idle'],
        ['cron', 'idle']
      ]
    );
  });

  it("hides idle services, except the tab's own", () => {
    const idleHere = route('mail.acme1.localhost', 'mail', 'idle');
    const shown = services(
      lane(1, [idleHere, route('cron.acme1.localhost', 'cron', 'idle')]),
      idleHere
    )
      .filter((service) => !hidden(service))
      .map((service) => service.name);
    assert.deepEqual(shown, ['mail']);
  });

  it('gives no services and no counts for a lane with no routes', () => {
    assert.deepEqual(services(lane(2, []), undefined), []);
    assert.deepEqual(stateCounts(lane(2, [])), []);
  });

  it("makes a wildcard-only service the tab's when the tab is on its wildcard", () => {
    const tenants = route('*.sites.acme1.localhost', 'sites', 'starting');
    const wild = lane(1, [route('app.acme1.localhost', 'web', 'failed'), tenants]);
    assert.deepEqual(
      services(wild, undefined).map(({ name, state }) => [name, state]),
      [
        ['web', 'failed'],
        ['sites', 'starting']
      ]
    );
    assert.deepEqual(stateCounts(wild), [
      { state: 'starting', count: 1 },
      { state: 'failed', count: 1 }
    ]);
    assert.deepEqual(
      services(wild, tenants).map(({ name, here }) => [name, here]),
      [
        ['sites', true],
        ['web', false]
      ]
    );
  });
});

describe('stateCounts', () => {
  it('counts the services that run by state, and nothing for a lane where none runs', () => {
    assert.deepEqual(stateCounts(MIXED), [
      { state: 'ready', count: 2 },
      { state: 'starting', count: 1 },
      { state: 'migrating', count: 1 },
      { state: 'failed', count: 1 }
    ]);
    assert.deepEqual(stateCounts(lane(2, [route('mail.acme2.localhost', 'mail', 'idle')])), []);
  });
});

describe('openingLane', () => {
  const one: View = { boxes: [], projects: [{ name: 'acme', lanes: [MIXED] }] };
  const two: View = { boxes: [], projects: [{ name: 'acme', lanes: [MIXED, lane(2, [])] }] };

  it("opens the tab's lane, else the only lane, else the list", () => {
    const project = two.projects[0]!;
    const tab = { project, lane: project.lanes[1]! };
    assert.equal(openingLane(two, tab)?.lane.ref, 'acme@2');
    assert.equal(openingLane(one, undefined)?.lane.ref, 'acme@1');
    assert.equal(openingLane(two, undefined), undefined);
  });

  it('finds no lane for a reference the view no longer has', () => {
    assert.equal(findLane(two, 'acme@2')?.lane.ref, 'acme@2');
    assert.equal(findLane(two, 'acme@9'), undefined);
  });
});

describe('splitHost', () => {
  for (const [host, domain, label, rest] of [
    ['app.acme1.localhost', 'acme1.localhost', 'app', '.acme1.localhost'],
    ['app.acme1.localhost:8443', 'acme1.localhost', 'app', '.acme1.localhost:8443'],
    ['APP.Acme1.localhost', 'acme1.localhost', 'APP', '.Acme1.localhost'],
    ['acme1.localhost', 'acme1.localhost', 'acme1.localhost', ''],
    ['shop.localhost', 'acme1.localhost', 'shop.localhost', ''],
    ['shopacme1.localhost', 'acme1.localhost', 'shopacme1.localhost', ''],
    [
      'app.acme1.localhost.example.invalid',
      'acme1.localhost',
      'app.acme1.localhost.example.invalid',
      ''
    ],
    ['app.acme1.localhost', null, 'app.acme1.localhost', '']
  ] as const) {
    it(`splits ${host} under ${domain}`, () => {
      assert.deepEqual(splitHost(host, domain), { label, rest });
    });
  }
});
