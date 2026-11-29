import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOST_NAME, HostKeys, type HostKeysOptions } from '../support/registry';

/** Runs `reg` with `args`, or returns `undefined` when it fails. */
function reg(...args: string[]): string | undefined {
  try {
    return execFileSync('reg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
}

// A scratch key per test process, so the tests never touch a browser's real keys.
const ROOT = `HKCU\\Software\\devlanes-browser-e2e-test-${process.pid}`;
const BROWSERS = ['Chromium', 'Google\\Chrome'];
const MANIFEST = 'C:\\fake\\run.devlanes.browser.json';
const CRASHED_RUN = fileURLToPath(new URL('crashed-run.ts', import.meta.url));

/** The host key of `browser` under the scratch root. */
function hostKey(browser: string): string {
  return `${ROOT}\\${browser}\\NativeMessagingHosts\\${HOST_NAME}`;
}

/**
 * The states a host key can be in before a run, each set up on every browser
 * folder. The last two are what the old harness left behind: a key without a
 * default value, and an empty one.
 */
const BEFORE: { name: string; setUp: (key: string) => void }[] = [
  { name: 'no browser folder', setUp: () => undefined },
  {
    name: 'a NativeMessagingHosts folder without the host',
    setUp: (key) => reg('add', key.slice(0, key.lastIndexOf('\\')), '/v', 'other', '/d', 'x', '/f')
  },
  {
    name: 'a real manifest and another value',
    setUp: (key) => {
      reg(
        'add',
        key,
        '/ve',
        '/t',
        'REG_SZ',
        '/d',
        'C:\\Users\\acme\\.devlanes\\browser\\m.json',
        '/f'
      );
      reg('add', key, '/v', 'other', '/d', 'x', '/f');
    }
  },
  {
    name: 'a key without a default value',
    setUp: (key) => {
      reg('add', key, '/ve', '/d', 'x', '/f');
      reg('delete', key, '/ve', '/f');
    }
  },
  { name: 'an empty default value', setUp: (key) => reg('add', key, '/ve', '/d', '', '/f') }
];

/** Everything under the scratch root, as `reg export` writes it. */
function snapshot(): string {
  const file = join(tmpdir(), `devlanes-browser-e2e-test-${process.pid}.reg`);
  execFileSync('reg', ['export', ROOT, file, '/y'], { stdio: 'ignore' });
  const text = readFileSync(file).toString('utf16le');
  rmSync(file);
  return text;
}

/** The default value of `key` as `reg query` prints it, `undefined` when the key is missing. */
function defaultOf(key: string): string | undefined {
  return reg('query', key, '/ve')?.match(/REG_SZ {4}(.*)/)?.[1];
}

describe('HostKeys', { skip: process.platform !== 'win32' && 'reg.exe is Windows only' }, () => {
  let options: HostKeysOptions;

  beforeEach(() => {
    // The root holds a value, so it exists for the snapshot whatever the case removes.
    reg('add', ROOT, '/v', 'marker', '/d', 'x', '/f');
    const dir = mkdtempSync(join(tmpdir(), 'devlanes-browser-e2e-test-'));
    options = { root: ROOT, browsers: BROWSERS, backup: join(dir, 'backup') };
  });

  afterEach(() => {
    reg('delete', ROOT, '/f');
    rmSync(join(options.backup, '..'), { recursive: true, force: true });
  });

  for (const { name, setUp } of BEFORE) {
    it(`puts back ${name} after a test with a host and one without`, () => {
      for (const browser of BROWSERS) {
        setUp(hostKey(browser));
      }
      const before = snapshot();
      const keys = new HostKeys(options);
      keys.backUp();

      keys.point(MANIFEST);
      for (const browser of BROWSERS) {
        assert.equal(defaultOf(hostKey(browser)), MANIFEST);
      }
      keys.restore();
      assert.equal(snapshot(), before);

      keys.clear();
      for (const browser of BROWSERS) {
        assert.equal(reg('query', hostKey(browser)), undefined);
      }
      keys.restore();
      assert.equal(snapshot(), before);

      keys.release();
      assert.equal(snapshot(), before);
      assert.equal(existsSync(options.backup), false);
    });
  }

  for (const change of ['point', 'clear'] as const) {
    for (const repair of ['the next run', 'restore-host-keys'] as const) {
      it(`puts back the keys a run killed after ${change} left, in ${repair}`, () => {
        for (const [index, browser] of BROWSERS.entries()) {
          // A different state per folder, so a restore that mixes them up shows.
          BEFORE[index + 2]?.setUp(hostKey(browser));
        }
        const before = snapshot();
        assert.throws(() =>
          execFileSync(
            process.execPath,
            [...process.execArgv, CRASHED_RUN, JSON.stringify(options), change],
            { stdio: 'ignore' }
          )
        );
        assert.notEqual(snapshot(), before);

        const keys = new HostKeys(options);
        if (repair === 'the next run') {
          keys.backUp();
          assert.equal(snapshot(), before);
          keys.release();
        } else {
          assert.equal(keys.repair(), true);
        }
        assert.equal(snapshot(), before);
        assert.equal(existsSync(options.backup), false);
      });
    }
  }

  it('refuses to start while a live run holds the backup', () => {
    BEFORE[2]?.setUp(hostKey('Chromium'));
    const first = new HostKeys(options);
    first.backUp();
    first.point(MANIFEST);
    const during = snapshot();

    assert.throws(() => new HostKeys(options).backUp(), /Another e2e run \(PID \d+\)/);
    assert.equal(snapshot(), during);
    first.release();
    assert.equal(defaultOf(hostKey('Chromium')), 'C:\\Users\\acme\\.devlanes\\browser\\m.json');
  });

  it("refuses to change a key it hasn't backed up", () => {
    assert.throws(() => new HostKeys(options).point(MANIFEST), /no backup/);
    assert.equal(reg('query', hostKey('Chromium')), undefined);
  });
});
