import { HostKeys } from '../support/registry';

// A run that backs up the keys, changes them, and dies before it puts them back.
// The arguments are the options as JSON and what the run does to the keys.
const [options, change] = process.argv.slice(2) as [string, 'point' | 'clear'];
const keys = new HostKeys(JSON.parse(options));
keys.backUp();
if (change === 'point') {
  keys.point('C:\\fake\\run.devlanes.browser.json');
} else {
  keys.clear();
}
process.exit(1);
