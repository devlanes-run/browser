import { HostKeys } from '../support/registry';

// A run that backs up the keys, maybe changes them, and dies before it puts them
// back. The arguments are the options as JSON, what the run does to the keys,
// and the manifest it points them at.
const [options, change, manifest] = process.argv.slice(2) as [
  string,
  'point' | 'clear' | 'none',
  string
];
const keys = new HostKeys(JSON.parse(options));
keys.backUp();
if (change === 'point') {
  keys.point(manifest);
} else if (change === 'clear') {
  keys.clear();
}
process.exit(1);
