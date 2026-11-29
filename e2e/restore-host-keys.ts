import { hostKeys } from './support/registry';

/**
 * Puts back the Windows native host keys from the backup a killed e2e run left,
 * except a key something else changed since. Run it only while no e2e run is
 * going, since it takes the backup of a live run too. The next `pnpm e2e` does
 * the same before its first test.
 */
function main(): void {
  if (process.platform !== 'win32') {
    console.log('Only the Windows tests change anything outside their own folders.');
    return;
  }
  const keys = hostKeys();
  const dir = keys.folder();
  const kept = keys.repair();
  if (kept === undefined) {
    console.log(`No e2e run left a backup in ${dir}, so there is nothing to put back.`);
    return;
  }
  const note = kept > 0 ? ' A key named in a warning above stays as it was.' : '';
  console.log(`Put back the host keys from the backup in ${dir}.${note}`);
}

main();
