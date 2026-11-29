import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The native messaging host name the extension connects to. */
export const HOST_NAME = 'run.devlanes.browser';

/**
 * The start of every folder name the tests make in the temp folder. A host key
 * whose default value contains it points at a fake host the tests wrote.
 */
export const TEST_FOLDERS = 'devlanes-browser-e2e-';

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

  /** The backup folder. */
  folder(): string {
    return this.#options.backup;
  }

  /**
   * Takes the backup before the run changes any key. A backup a dead run left
   * is put back first. A backup a live run holds stops this run, since both
   * would change the same keys.
   */
  backUp(): void {
    const dir = this.#options.backup;
    if (!claim(dir)) {
      const owner = ownerOf(dir);
      if (owner !== undefined && alive(owner)) {
        throw new Error(
          `Another e2e run (PID ${owner}) is using the native host keys. Wait for it to end, then run again. If no run is going, run \`pnpm --filter @devlanes/e2e restore-host-keys\`.`
        );
      }
      this.#takeOver();
      if (!claim(dir)) {
        throw new Error(
          `Another e2e run took ${dir} while this run put back the keys. Wait for it to end, then run again.`
        );
      }
    }
    const saved = this.keys().map((key, index): Saved => {
      if (!exists(key)) {
        return { key, file: null, created: highestMissing(this.#options.root, key) };
      }
      const file = join(dir, `${index}.reg`);
      run('export', key, file, '/y');
      return { key, file, created: null };
    });
    // The harness before #16 could leave a key pointing at a fake host. Backed up,
    // that path would come back after every run, so the owner removes it first.
    const leftovers = saved.filter(
      ({ file }) => file !== null && pointsIntoTestFolder(readFileSync(file))
    );
    if (leftovers.length > 0) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(
        leftovers
          .map(
            ({ key }) =>
              `${key} points at a test host from an earlier e2e run, so this run won't back it up. Delete it with \`reg delete "${key}" /f\`, then run \`devlanes setup\` if devlanes is installed.`
          )
          .join('\n')
      );
    }
    // Written last, because `point` and `clear` refuse to change a key until it exists.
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
      restoreKey(saved, this.#scratch(), false);
    }
  }

  /** Puts the keys back and drops the backup. The run calls it when it ends. */
  release(): void {
    this.restore();
    rmSync(this.#options.backup, { recursive: true, force: true });
  }

  /**
   * Puts back the keys from a backup a dead run left, and drops it. Returns how
   * many keys it kept because something else changed them, or `undefined` when
   * there was no backup. It also drops the lock of a takeover that died. Run it
   * only while no e2e run is going.
   */
  repair(): number | undefined {
    const repaired = this.#repairBackup();
    rmSync(`${this.#options.backup}.lock`, { recursive: true, force: true });
    return repaired;
  }

  /**
   * Puts back a dead run's backup under a lock, so two runs that start after a
   * crash don't both restore and remove it. The lock is an empty folder, so
   * making it is atomic and it can't be seen half made.
   */
  #takeOver(): void {
    const lock = `${this.#options.backup}.lock`;
    if (!makeDir(lock)) {
      throw new Error(
        'Another e2e run is putting back the keys a killed run left. Wait for it to end, then run again. If no run is going, run `pnpm --filter @devlanes/e2e restore-host-keys`.'
      );
    }
    try {
      // Another run may have put the keys back and claimed the folder before this run got the lock.
      const owner = ownerOf(this.#options.backup);
      if (owner === undefined || !alive(owner)) {
        this.#repairBackup();
      }
    } finally {
      rmSync(lock, { recursive: true, force: true });
    }
  }

  /**
   * Puts back the keys from the backup folder and drops it. A folder without
   * `backup.json` is from a run that stopped before it changed a key, so it
   * only goes away. Returns how many keys it kept, or `undefined` when there
   * was no folder.
   */
  #repairBackup(): number | undefined {
    const dir = this.#options.backup;
    if (!existsSync(dir)) {
      return undefined;
    }
    let kept = 0;
    if (existsSync(join(dir, 'backup.json'))) {
      for (const saved of this.#saved()) {
        if (!restoreKey(saved, this.#scratch(), true)) {
          kept++;
        }
      }
    }
    rmSync(dir, { recursive: true, force: true });
    return kept;
  }

  /** The file a restore exports a key into to compare it with its backup. */
  #scratch(): string {
    return join(this.#options.backup, 'current.reg');
  }

  /** The backup of this run. A key changes only once it exists. */
  #saved(): Saved[] {
    const text = readIfExists(join(this.#options.backup, 'backup.json'));
    if (text === undefined) {
      throw new Error(
        "The native host keys have no backup, so the tests won't change them. Run the tests with `pnpm e2e`, whose global setup backs them up first."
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
    backup: join(tmpdir(), `${TEST_FOLDERS}host-keys`)
  });
}

/**
 * Makes `key` match `saved` again, then checks it does. With `onlyOurs`, which
 * the repair after a dead run uses, a key changes only when it is in a state
 * the tests leave behind: as backed up, missing, or pointing into a test
 * folder. Anything else means something like `devlanes setup` wrote it after
 * the run died, and that stays. A missing key counts as the tests' state, so a
 * key that something removed after a killed run comes back from the backup.
 * Returns false when it kept the key as it is.
 */
function restoreKey(saved: Saved, scratch: string, onlyOurs: boolean): boolean {
  const current = exportOf(saved.key, scratch);
  const before = saved.file === null ? undefined : readFileSync(saved.file);
  if (before !== undefined && current?.equals(before)) {
    return true;
  }
  if (onlyOurs && current !== undefined && !pointsIntoTestFolder(current)) {
    console.warn(
      `${saved.key} changed after the killed run backed it up, so the repair left it as it is. If the browser can't find devlanes, run \`devlanes setup\`.`
    );
    return false;
  }
  if (saved.file === null || before === undefined) {
    if (current !== undefined) {
      run('delete', saved.key, '/f');
    }
    removeCreated(saved.key, saved.created);
    if (exists(saved.key)) {
      throw new Error(
        `${saved.key} was missing before the tests and is still there. Run \`reg delete "${saved.key}" /f\`.`
      );
    }
    return true;
  }
  // An import adds to a key and never removes, so the key goes first.
  if (current !== undefined) {
    run('delete', saved.key, '/f');
  }
  run('import', saved.file);
  if (!exportOf(saved.key, scratch)?.equals(before)) {
    throw new Error(
      `${saved.key} still differs from its backup. Run \`reg delete "${saved.key}" /f\`, then \`reg import "${saved.file}"\`.`
    );
  }
  return true;
}

/**
 * Whether the default value in `exported`, a `reg export` of one key, points
 * into a test folder. Only the key's own section counts: the values after its
 * header and before the next one, which is a subkey's.
 */
function pointsIntoTestFolder(exported: Buffer): boolean {
  const own = exported.toString('utf16le').split(/\r?\n\[/)[1] ?? '';
  return own.split(/\r?\n/).some((line) => line.startsWith('@="') && line.includes(TEST_FOLDERS));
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

/**
 * Makes the backup folder with this process as its `owner`. False when it
 * exists already, from a live run or a dead one. The folder is built under
 * another name and renamed into place, so another run never sees it without
 * its `owner`. Windows refuses to rename a folder onto one that exists.
 */
function claim(dir: string): boolean {
  const draft = `${dir}.${process.pid}-${randomUUID()}`;
  mkdirSync(draft);
  writeFileSync(join(draft, 'owner'), String(process.pid));
  try {
    renameSync(draft, dir);
    return true;
  } catch (error) {
    rmSync(draft, { recursive: true, force: true });
    if (existsSync(dir)) {
      return false;
    }
    throw error;
  }
}

/** Makes the folder `dir`. False when it exists already. */
function makeDir(dir: string): boolean {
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

/** The PID in the backup folder's `owner`, or `undefined` when the folder is gone. */
function ownerOf(dir: string): number | undefined {
  const pid = Number(readIfExists(join(dir, 'owner')));
  return Number.isInteger(pid) && pid > 0 ? pid : undefined;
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
