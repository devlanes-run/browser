import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOST_NAME, HostKeys, type HostKeysOptions, TEST_FOLDERS } from '../support/registry';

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
// A fake host's manifest sits in a test folder, as the e2e fixture's does.
const MANIFEST = `C:\\Temp\\${TEST_FOLDERS}run-test\\host\\${HOST_NAME}.json`;
const REAL = 'C:\\Users\\acme\\.devlanes\\browser\\run.devlanes.browser.json';
const CRASHED_RUN = fileURLToPath(new URL('crashed-run.ts', import.meta.url));

/** The host key of `browser` under the scratch root. */
function hostKey(browser: string): string {
  return `${ROOT}\\${browser}\\NativeMessagingHosts\\${HOST_NAME}`;
}

/** `key` without its last `levels` parts. */
function up(key: string, levels: number): string {
  return key.split('\\').slice(0, -levels).join('\\');
}

/**
 * The states a host key can be in before a run, each set up on every browser
 * folder. A key without a default value and an empty one are what the harness
 * before #16 left behind.
 */
const BEFORE = {
  noBrowserFolder: { name: 'no browser folder', setUp: (_key: string) => undefined },
  browserFolderOnly: {
    name: 'a browser folder without NativeMessagingHosts',
    setUp: (key: string) => reg('add', up(key, 2), '/v', 'other', '/d', 'x', '/f')
  },
  hostsFolderOnly: {
    name: 'a NativeMessagingHosts folder without the host',
    setUp: (key: string) => reg('add', up(key, 1), '/v', 'other', '/d', 'x', '/f')
  },
  real: {
    name: 'a real manifest and another value',
    setUp: (key: string) => {
      reg('add', key, '/ve', '/t', 'REG_SZ', '/d', REAL, '/f');
      reg('add', key, '/v', 'other', '/d', 'x', '/f');
    }
  },
  subkey: {
    name: 'a subkey under the host key',
    setUp: (key: string) => {
      reg('add', key, '/ve', '/t', 'REG_SZ', '/d', REAL, '/f');
      reg('add', `${key}\\sub`, '/v', 'other', '/d', 'x', '/f');
    }
  },
  noDefault: {
    name: 'a key without a default value',
    setUp: (key: string) => {
      reg('add', key, '/ve', '/d', 'x', '/f');
      reg('delete', key, '/ve', '/f');
    }
  },
  empty: {
    name: 'an empty default value',
    setUp: (key: string) => reg('add', key, '/ve', '/d', '', '/f')
  }
};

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

/** Runs a child process that backs up the keys, applies `change`, and dies. */
function crash(options: HostKeysOptions, change: 'point' | 'clear' | 'none'): void {
  assert.throws(() =>
    execFileSync(
      process.execPath,
      [...process.execArgv, CRASHED_RUN, JSON.stringify(options), change, MANIFEST],
      { stdio: 'ignore' }
    )
  );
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

  for (const { name, setUp } of Object.values(BEFORE)) {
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

  // Every state a run can leave a key in when it dies: pointed at its fake host,
  // over a key or where none was, removed, or not changed yet. Each one counts
  // as the tests', so the next run puts the backup back.
  const CRASHES = [
    { left: 'pointed at the fake host over a real key', before: BEFORE.subkey, change: 'point' },
    {
      left: 'pointed at the fake host where no key was',
      before: BEFORE.noBrowserFolder,
      change: 'point'
    },
    { left: 'removed', before: BEFORE.noDefault, change: 'clear' },
    { left: 'as it was', before: BEFORE.real, change: 'none' }
  ] as const;

  for (const { left, before: state, change } of CRASHES) {
    it(`puts back a key a killed run left ${left}, in the next run`, () => {
      for (const browser of BROWSERS) {
        state.setUp(hostKey(browser));
      }
      const before = snapshot();
      crash(options, change);

      const keys = new HostKeys(options);
      keys.backUp();
      assert.equal(snapshot(), before);
      keys.release();
      assert.equal(snapshot(), before);
      assert.equal(existsSync(options.backup), false);
    });
  }

  it('puts back the keys a killed run left, in restore-host-keys', () => {
    BEFORE.real.setUp(hostKey('Chromium'));
    BEFORE.empty.setUp(hostKey('Google\\Chrome'));
    const before = snapshot();
    crash(options, 'point');

    assert.equal(new HostKeys(options).repair(), 0);
    assert.equal(snapshot(), before);
    assert.equal(existsSync(options.backup), false);
  });

  it('keeps keys a real setup wrote after a run died', () => {
    // The run saw Chromium's key missing and Chrome's pointing at an older install.
    reg('add', hostKey('Google\\Chrome'), '/ve', '/t', 'REG_SZ', '/d', 'C:\\old\\m.json', '/f');
    crash(options, 'clear');
    for (const browser of BROWSERS) {
      reg('add', hostKey(browser), '/ve', '/t', 'REG_SZ', '/d', REAL, '/f');
    }
    const keys = new HostKeys(options);
    keys.backUp();
    keys.release();
    for (const browser of BROWSERS) {
      assert.equal(defaultOf(hostKey(browser)), REAL);
    }
    assert.equal(existsSync(options.backup), false);
  });

  it('keeps a key whose subkey, and not the key, points into a test folder', () => {
    BEFORE.real.setUp(hostKey('Chromium'));
    crash(options, 'clear');
    // Something else writes the key again, with a subkey that names a test folder.
    reg('add', hostKey('Chromium'), '/ve', '/t', 'REG_SZ', '/d', REAL, '/f');
    reg('add', `${hostKey('Chromium')}\\sub`, '/ve', '/t', 'REG_SZ', '/d', MANIFEST, '/f');
    const after = snapshot();

    assert.equal(new HostKeys(options).repair(), 1);
    assert.equal(snapshot(), after);
  });

  it('refuses to back up a key that points at a test host from an earlier run', () => {
    BEFORE.real.setUp(hostKey('Chromium'));
    reg('add', hostKey('Google\\Chrome'), '/ve', '/t', 'REG_SZ', '/d', MANIFEST, '/f');
    const before = snapshot();

    assert.throws(
      () => new HostKeys(options).backUp(),
      (error: Error) =>
        error.message.includes(`reg delete "${hostKey('Google\\Chrome')}" /f`) &&
        !error.message.includes(hostKey('Chromium'))
    );
    assert.equal(snapshot(), before);
    assert.equal(existsSync(options.backup), false);
  });

  it('refuses to start while a live run holds the backup', () => {
    BEFORE.real.setUp(hostKey('Chromium'));
    const first = new HostKeys(options);
    first.backUp();
    first.point(MANIFEST);
    const during = snapshot();

    assert.throws(() => new HostKeys(options).backUp(), /Another e2e run \(PID \d+\)/);
    assert.equal(snapshot(), during);
    first.release();
    assert.equal(defaultOf(hostKey('Chromium')), REAL);
  });

  it("refuses to change a key it hasn't backed up", () => {
    assert.throws(() => new HostKeys(options).point(MANIFEST), /no backup/);
    assert.equal(reg('query', hostKey('Chromium')), undefined);
  });
});
