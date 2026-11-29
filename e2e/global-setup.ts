import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostKeys, TEST_FOLDERS } from './support/registry';

/**
 * Runs once before the tests, and returns the teardown Playwright runs after
 * them, also when tests fail or the run is interrupted. On Windows it puts back
 * keys a killed run left, unless something changed them since, then backs up
 * the keys the tests change. The teardown puts them back.
 */
export default function globalSetup(): () => void {
  if (process.platform !== 'win32') {
    return () => undefined;
  }
  // The harness before the backup folder kept one key's value here, and nothing
  // reads it any more. Its value can be the text `(value not set)` that broke
  // the key, so it isn't worth putting back.
  rmSync(join(tmpdir(), `${TEST_FOLDERS}registry.json`), { force: true });
  const keys = hostKeys();
  keys.backUp();
  return () => keys.release();
}
