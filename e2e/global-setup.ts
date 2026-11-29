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
  // The harness before #16 saved one key's value here. That value can be the
  // `(value not set)` text that broke the key, so the run deletes the file
  // without reading it.
  rmSync(join(tmpdir(), `${TEST_FOLDERS}registry.json`), { force: true });
  const keys = hostKeys();
  keys.backUp();
  return () => keys.release();
}
