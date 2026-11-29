import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The native messaging host name the extension connects to. */
export const HOST_NAME = 'run.devlanes.browser';

/** Where the host keys sit and where their backup goes. */
export interface HostKeysOptions {
  /** The key the browser folders sit under, such as `HKCU\Software`. */
  root: string;
  /** The folders under `root` whose host key the test browser reads. */
  browsers: readonly string[];
  /**
   * The folder that holds the backup while a run has it. Its name is fixed, so
   * a second run finds the first one's, and a run after a crash finds the backup
   * the crashed run left.
   */
  backup: string;
}

/** One host key as the backup saw it. */
interface Saved {
  key: string;
  /** The export of the key, or `null` when it was missing. */
  file: string | null;
  /** The highest key on the way down to `key` that was missing, so a restore removes it again. */
  created: string | null;
}

/**
 * The Windows registry keys that name the host manifest for the test browser.
 * Playwright's Chromium has no Google Chrome branding, so it reads
 * `Software\Chromium` and then `Software\Google\Chrome` under `HKCU`
 * (`GetManifestPathWithFlags` in Chromium's `launch_context_win.cc`). A real
 * `devlanes setup` writes both, so a test has to set or clear both.
 *
 * The run backs them up once with `reg export` and puts back exactly that,
 * after every test and when it ends. That keeps a missing key missing, a key
 * without a default value without one, and every other value as it was. A run
 * that dies before the end leaves its backup folder, and the next run, or
 * `pnpm --filter @devlanes/e2e restore-host-keys`, puts it back.
 */
export class HostKeys {
  readonly #options: HostKeysOptions;

  /** @param options Where the keys and the backup are. Tests pass scratch places. */
  constructor(options: HostKeysOptions) {
    this.#options = options;
  }

  /** The full path of every host key, in the order the browser reads them. */
  keys(): string[] {
    const { root, browsers } = this.#options;
    return browsers.map((browser) => `${root}\\${browser}\\NativeMessagingHosts\\${HOST_NAME}`);
  }

  /**
   * Takes the backup before the run changes any key. A backup a dead run left
   * is put back first. A backup a live run holds stops this run, since both
   * would change the same keys.
   */
  backUp(): void {
    const dir = this.#options.backup;
    if (!claim(dir)) {
      const owner = Number(readIfExists(join(dir, 'owner')));
      if (owner > 0 && alive(owner)) {
        throw new Error(
          `Another e2e run (PID ${owner}) is using the native host keys. Wait for it to end, then run again.`
        );
      }
      this.repair();
      if (!claim(dir)) {
        throw new Error(`${dir} came back while this run cleaned it up. Run the tests again.`);
      }
    }
    writeFileSync(join(dir, 'owner'), String(process.pid));
    const saved = this.keys().map((key, index): Saved => {
      if (!exists(key)) {
        return { key, file: null, created: highestMissing(this.#options.root, key) };
      }
      const file = join(dir, `${index}.reg`);
      run('export', key, file, '/y');
      return { key, file, created: null };
    });
    // Written last: until it exists, this run hasn't changed a key.
    writeFileSync(join(dir, 'backup.json'), JSON.stringify(saved));
  }

  /** Points every host key at `manifest`. */
  point(manifest: string): void {
    this.#saved();
    for (const key of this.keys()) {
      run('add', key, '/ve', '/t', 'REG_SZ', '/d', manifest, '/f');
    }
  }

  /** Removes every host key, so the browser finds no host under `HKCU`. */
  clear(): void {
    this.#saved();
    for (const key of this.keys()) {
      if (exists(key)) {
        run('delete', key, '/f');
      }
    }
  }

  /** Puts every key back as the backup saw it, and checks that it is. */
  restore(): void {
    for (const saved of this.#saved()) {
      restoreKey(saved, join(this.#options.backup, 'current.reg'));
    }
  }

  /** Puts the keys back and drops the backup. The run calls it when it ends. */
  release(): void {
    this.restore();
    rmSync(this.#options.backup, { recursive: true, force: true });
  }

  /**
   * Puts back the keys from a backup a run left, and drops it. Returns false
   * when there was none. A folder without `backup.json` is from a run that
   * stopped before it changed a key, so it only goes away.
   */
  repair(): boolean {
    const dir = this.#options.backup;
    if (!existsSync(dir)) {
      return false;
    }
    if (existsSync(join(dir, 'backup.json'))) {
      this.restore();
    }
    rmSync(dir, { recursive: true, force: true });
    return true;
  }

  /** The backup of this run. A key changes only once it exists. */
  #saved(): Saved[] {
    const text = readIfExists(join(this.#options.backup, 'backup.json'));
    if (text === undefined) {
      throw new Error(
        "The native host keys have no backup, so the tests won't change them. Run the tests with playwright test, which backs them up first."
      );
    }
    return JSON.parse(text) as Saved[];
  }
}

/** The host keys of the test browser under the current user. */
export function hostKeys(): HostKeys {
  return new HostKeys({
    root: 'HKCU\\Software',
    browsers: ['Chromium', 'Google\\Chrome'],
    backup: join(tmpdir(), 'devlanes-browser-e2e-host-keys')
  });
}

/** Makes `key` match `saved` again, then checks it does. */
function restoreKey(saved: Saved, scratch: string): void {
  if (saved.file === null) {
    if (exists(saved.key)) {
      run('delete', saved.key, '/f');
    }
    removeCreated(saved.key, saved.created);
    if (exists(saved.key)) {
      throw new Error(`${saved.key} is still there after the tests removed it.`);
    }
    return;
  }
  const before = readFileSync(saved.file);
  if (exportOf(saved.key, scratch)?.equals(before)) {
    return;
  }
  // An import adds to a key and never removes, so the key goes first.
  if (exists(saved.key)) {
    run('delete', saved.key, '/f');
  }
  run('import', saved.file);
  if (!exportOf(saved.key, scratch)?.equals(before)) {
    throw new Error(
      `${saved.key} differs from its backup in ${saved.file}. Import that file by hand.`
    );
  }
}

/**
 * Removes the empty keys a test made on the way to `key`, from its parent up
 * to `created`. A key that holds anything now stays, since something other than
 * the tests put it there.
 */
function removeCreated(key: string, created: string | null): void {
  if (created === null) {
    return;
  }
  let parent = key.slice(0, key.lastIndexOf('\\'));
  while (parent.length >= created.length) {
    // `reg query` lists a key's values and subkeys, and prints nothing for an empty key.
    const listing = reg('query', parent);
    if (listing !== undefined && lines(listing).length === 0) {
      run('delete', parent, '/f');
    }
    parent = parent.slice(0, parent.lastIndexOf('\\'));
  }
}

/** The highest missing key between `root` and `key`, or `null` when `key`'s parent exists. */
function highestMissing(root: string, key: string): string | null {
  const parts = key.slice(root.length + 1).split('\\');
  // `key` itself is missing, so only its parents can be the highest.
  for (let depth = 1; depth < parts.length; depth++) {
    const path = `${root}\\${parts.slice(0, depth).join('\\')}`;
    if (!exists(path)) {
      return path;
    }
  }
  return null;
}

/** The export of `key` as bytes, or `undefined` when it is missing. */
function exportOf(key: string, file: string): Buffer | undefined {
  if (reg('export', key, file, '/y') === undefined) {
    return undefined;
  }
  const bytes = readFileSync(file);
  rmSync(file, { force: true });
  return bytes;
}

/** Whether `key` exists. */
function exists(key: string): boolean {
  return reg('query', key) !== undefined;
}

/** Makes the backup folder. False when it already exists, which another run's backup can be. */
function claim(dir: string): boolean {
  try {
    mkdirSync(dir);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

/** Whether a process with `pid` runs. EPERM means it runs as another user. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The text of `file`, or `undefined` when it is missing. */
function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

/** The non-empty lines of `text`. */
function lines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.trim() !== '');
}

/** Runs `reg` with `args` and returns its output, or `undefined` when it fails. */
function reg(...args: string[]): string | undefined {
  try {
    return run(...args);
  } catch {
    return undefined;
  }
}

/** Runs `reg` with `args` and returns its output. A failure throws with what `reg` said. */
function run(...args: string[]): string {
  try {
    return execFileSync('reg', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const said = String((error as { stderr?: unknown }).stderr ?? '').trim();
    throw new Error(`reg ${args.join(' ')} failed: ${said}`);
  }
}
