import { hostKeys } from './support/registry';

/**
 * Runs once before the tests, and returns the teardown Playwright runs after
 * them, also when tests fail or the run is interrupted. On Windows it backs up
 * the native host keys the tests change, after it puts back any a killed run
 * left, and the teardown puts them back.
 */
export default function globalSetup(): () => void {
  if (process.platform !== 'win32') {
    return () => undefined;
  }
  const keys = hostKeys();
  keys.backUp();
  return () => keys.release();
}
