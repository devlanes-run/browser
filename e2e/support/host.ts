import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { View } from '@devlanes/protocol';
import { expect } from '@playwright/test';
import { HOST_NAME, hostKeys, TEST_FOLDERS } from './registry';

/** The extension's fixed id, from the `key` in its manifest. */
export const EXTENSION_ID = 'konofbnhgejkgkonkleipkkpkphbfgee';

/** An id that isn't this extension's, for a host that allows another extension only. */
const OTHER_EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

/**
 * The start of every test folder's name in the temp folder. The fake host's
 * manifest sits in it, so a host key a test pointed at it counts as the tests'.
 */
export const TEST_FOLDER_PREFIX = `${TEST_FOLDERS}run-`;

const SCRIPT = fileURLToPath(new URL('../host/fake-host.mjs', import.meta.url));

/** A reply the fake host sends to `use` or `stop_and_use`: a `result` or an `error`. */
export type SwitchReply = { result: unknown } | { error: unknown };

/** What the fake host does, in the order the extension asks. */
export interface Scenario {
  /**
   * The answer to `hello`. A daemon state answers with it, `silent` never
   * answers, and an object is sent as the reply after the `id`.
   * Defaults to `running`.
   */
  hello?: 'running' | 'stopped' | 'outdated' | 'silent' | { error: unknown };
  /** The view sent right after `watch`. */
  view?: View;
  /** Replies to `use` in order. Past the list, every switch goes through. */
  use?: SwitchReply[];
  /** Replies to `stop_and_use` in order. Past the list, every switch goes through. */
  stop_and_use?: SwitchReply[];
}

/** A request the extension sent the host. */
export interface Logged {
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

/**
 * The fake devlanes host of one test, in the test's own folder. It registers
 * itself where the browser looks: the profile's `NativeMessagingHosts` folder on
 * Linux and macOS, the current user's registry on Windows.
 */
export class FakeHost {
  readonly dir: string;
  #manifest: string;
  /** Whether this test changed the Windows host keys and has to put them back. */
  #changed = false;

  /**
   * @param dir The test's folder, which holds the scenario and the logs.
   * @param scenario What the host answers.
   * @param allowed False lists another extension in the manifest instead of this
   *   one, as a devlanes from before the store id does.
   */
  constructor(dir: string, scenario: Scenario, allowed = true) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'scenario.json'), JSON.stringify(scenario));
    this.#manifest = join(dir, `${HOST_NAME}.json`);
    writeFileSync(
      this.#manifest,
      JSON.stringify({
        name: HOST_NAME,
        description: 'The fake devlanes host of the end-to-end tests',
        path: this.#launcher(),
        type: 'stdio',
        allowed_origins: [`chrome-extension://${allowed ? EXTENSION_ID : OTHER_EXTENSION_ID}/`]
      })
    );
  }

  /**
   * Writes the program the manifest names. The browser starts it with its own
   * environment, so it names this Node binary by its full path.
   */
  #launcher(): string {
    if (process.platform === 'win32') {
      const path = join(this.dir, 'fake-host.bat');
      writeFileSync(path, `@echo off\r\n"${process.execPath}" "${SCRIPT}" "${this.dir}" %*\r\n`);
      return path;
    }
    const path = join(this.dir, 'fake-host.sh');
    writeFileSync(path, `#!/bin/sh\nexec "${process.execPath}" "${SCRIPT}" "${this.dir}" "$@"\n`);
    chmodSync(path, 0o755);
    return path;
  }

  /**
   * Makes the browser of `userDataDir` find this host. With `installed` false,
   * it makes sure no host is found, as on a machine without `devlanes setup`.
   *
   * On Linux and macOS the browser reads the user's hosts from `userDataDir`
   * only, so a real `devlanes setup`, which writes into each browser's own user
   * data folder, never reaches it. On Windows it reads keys under `HKCU` that a real setup writes,
   * so the test changes them all and {@link unregister} puts them back.
   */
  register(userDataDir: string, installed: boolean): void {
    if (process.platform !== 'win32') {
      if (installed) {
        const folder = join(userDataDir, 'NativeMessagingHosts');
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, `${HOST_NAME}.json`), readFileSync(this.#manifest));
      }
      return;
    }
    // Set first, so a change that fails halfway still gets put back.
    this.#changed = true;
    if (installed) {
      hostKeys().point(this.#manifest);
    } else {
      hostKeys().clear();
    }
  }

  /** Puts the Windows host keys back as they were before the run. */
  unregister(): void {
    if (!this.#changed) {
      return;
    }
    hostKeys().restore();
    this.#changed = false;
  }

  /** Sends `message` to the extension through every connected host process. */
  send(message: unknown): void {
    appendFileSync(join(this.dir, 'send.jsonl'), `${JSON.stringify(message)}\n`);
  }

  /** Every request the extension sent, in order. */
  requests(): Logged[] {
    const log = join(this.dir, 'requests.jsonl');
    if (!existsSync(log)) {
      return [];
    }
    return readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Logged);
  }

  /** Waits until the extension sent a `method` request and returns the latest one. */
  async request(method: string): Promise<Logged> {
    await expect
      .poll(() => this.requests().some((each) => each.method === method), {
        message: `the extension sends ${method}`
      })
      .toBe(true);
    return this.requests().findLast((each) => each.method === method) as Logged;
  }
}
