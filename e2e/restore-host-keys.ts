import { hostKeys } from './support/registry';

/**
 * Puts back the Windows native host keys from the backup a killed e2e run left.
 * Run it only while no e2e run is going, since it takes the backup of a live
 * run too. The next `pnpm e2e` does the same before its first test.
 */
function main(): void {
  if (process.platform !== 'win32') {
    console.log('Only the Windows tests change anything outside their own folders.');
    return;
  }
  const keys = hostKeys();
  if (keys.repair()) {
    console.log(`Put back from the backup: ${keys.keys().join(', ')}`);
  } else {
    console.log('No e2e run left a backup, so the host keys are as the tests found them.');
  }
}

main();
