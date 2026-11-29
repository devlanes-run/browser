# Contributing

The extension is a pnpm workspace built with rsbuild and Preact. `AGENTS.md` has the code conventions.

## Setup

You need Node.js 24.16 or later and pnpm 12.23.0.

```sh
pnpm install
```

The workspace has these packages:

- `packages/protocol` holds the types and parsers of the messages the devlanes native host sends.
- `packages/extension` holds the background, the popup, and the content script and menu of the login fill, with no code tied to one browser.
- `apps/chromium` builds them with rsbuild into an extension for Chromium-based browsers.
- `e2e` tests the built extension in Playwright's Chromium, with a fake devlanes host.

## Loading a build

```sh
pnpm build
```

Open `chrome://extensions` (`edge://extensions` in Edge), turn on Developer mode, click "Load unpacked" and pick `apps/chromium/dist`.

The extension id is always `konofbnhgejkgkonkleipkkpkphbfgee`. The manifest's `key` is the public key of the extension's Chrome Web Store item, so an unpacked build gets the same id as a store install. The host that `devlanes setup` registers allows that id only, so never change the key.

## Previewing the popup

`pnpm -C packages/extension preview` serves the popup with a fake background, and `?case=<name>` picks one of the states in `packages/extension/preview/cases.ts`. `menu.html?menu=<name>` shows the login menu the same way.

`pnpm -C packages/extension screenshots` renders every case at its real size in light and dark into `packages/extension/preview/screenshots/`, which Git ignores. It needs Playwright's Chromium, from `npx playwright install chromium`.

## Checks

Run these before sending a change. CI runs the same ones.

```sh
pnpm lint-ci
pnpm build
pnpm test-types
pnpm test
pnpm zip
pnpm zip-store
pnpm e2e
```

Biome formats every file, and `pnpm lint-fix` applies its fixes. Unit tests run with `tsx --test` from `<package>/test/*.test.ts`.

## End-to-end tests

`pnpm e2e` builds the extension and runs the Playwright tests in `e2e/tests/`. Install Playwright's Chromium once with `pnpm --filter @devlanes/e2e exec playwright install chromium`. On Linux, add `--with-deps` the first time, so Playwright installs the libraries Chromium needs. To test another build, such as an older commit's, set `E2E_DIST` to its `dist` folder and run `pnpm --filter @devlanes/e2e e2e`, which skips the build.

Each test starts the browser with its own profile and a fake host that answers as devlanes would, so no devlanes install is needed. On Linux and macOS the host manifest goes into each test's own profile, so nothing outside it changes. On Windows, Playwright's Chromium reads `HKCU\Software\Chromium\NativeMessagingHosts\run.devlanes.browser` and then the same key under `Software\Google\Chrome`, and a real `devlanes setup` writes both. Before the first test the run saves both keys with `reg export` into `%TEMP%\devlanes-browser-e2e-host-keys`. Each test points them at its fake host or removes them, and after each test and at the end the run puts back exactly what it saved, including a key that was missing. The tests run one at a time for that reason, and a second run fails at the start while the first one holds the keys. If a run is killed, the next run puts the keys back before its first test, or you can run `pnpm --filter @devlanes/e2e restore-host-keys` while no run is going. Both leave a key alone when something other than the tests changed it since the killed run, such as a `devlanes setup` you ran to fix your browser. A key that was removed after the killed run is the exception, and it comes back from the backup. A key that still points at a test host from an earlier run stops the run, with the command that deletes it. Don't run `devlanes setup` during a run, since the run puts back the keys it saved. While a run goes, another Chromium-based browser you use can find the fake host, or no host at all.

`e2e/test/registry.test.ts` runs the save and restore against scratch keys under `HKCU\Software`. CI runs on Ubuntu and skips it, so a change to `e2e/support/registry.ts` needs `pnpm test` to pass on Windows before you push.

## Packaging

`pnpm zip` packs the build into `apps/chromium/artifacts/`.

`pnpm zip-store` writes the upload for the [Chrome Web Store listing](https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee) to `apps/chromium/artifacts/devlanes-<version>-store.zip`. Its manifest has no `key`, because the store refuses an upload that has one. The listing's privacy policy is https://devlanes.run/privacy/.

## Change intents

`apps/chromium/package.json` holds the extension's version, and the build writes it into the manifest. Releases use pnpm's own release management (https://pnpm.io/versioning). `@devlanes/chromium` is the only package with a version. `pnpm-workspace.yaml` lists the other packages under `versioning.ignore`, so a change intent always names `@devlanes/chromium` and its `CHANGELOG.md` is the extension's only changelog.

A change to what ships in the extension needs a change intent in the same PR:

```sh
pnpm change --bump patch --summary "Changed the popup to ..." @devlanes/chromium
```

Use `minor` for a new feature. Until 1.0, a breaking change is `minor` too. The summary is the changelog entry users read. When a change to shipped code needs no release, record that with `--bump none`. CI fails a PR that changes `apps/chromium/manifest.ts`, `manifest-plugin.ts`, `rsbuild.config.ts`, `public/`, `packages/extension/src` or `packages/protocol/src` without adding an intent. Dependency bumps in the package manifests need none. CI also runs `pnpm change check` on every PR. `pnpm change status` shows the release the pending intents make.

## Releases

On each push to `main` with pending intents, `.github/workflows/release.yml` runs `pnpm version -r` on the branch `release/main` and opens or updates the "Release" PR. It dispatches `ci.yml` on that branch, because GitHub holds the PR's own CI runs for approval when `GITHUB_TOKEN` opened it. Merging the PR is the approval to publish. The same workflow then tags the commit that set the version as `v<version>`, creates the GitHub release from the changelog section with the build zip that keeps `key`, and dispatches `.github/workflows/publish.yml` on the tag. GitHub refuses `GITHUB_TOKEN` a tag on an older commit whose workflow files differ from `main`'s. When the workflows changed after the version commit but nothing the build reads did, the newer commit gets the tag. When both changed, the run stops and prints the `gh api` command that creates the tag by hand. A rerun of a failed release run does only the steps that are missing. A tag ruleset blocks moving and deleting `v*` tags. To fix a wrong tag, an admin turns the ruleset off first.

`publish.yml` builds the store zip and checks that its version is higher than the store's. In the `crx-signing` environment it signs the zip into a CRX with Chrome's packer and the `CRX_PRIVATE_KEY` secret, and checks the CRX. In the `chrome-web-store` environment it gets a 30-minute Google token through Workload Identity Federation, uploads the CRX with the Chrome Web Store API and submits it for review. When the store still reviews an older version, it cancels that review first, and the summary names the cancelled version. When this version is already in review, the run ends without uploading. An approved version that isn't published yet stops the run, so publish or cancel it in the Developer Dashboard first. The store refuses zip uploads, because the item requires uploads signed with the CRX key. Both environments only accept `v*` tags. To retry a version, run `gh workflow run publish.yml --ref v<version>`. To test the pipeline on a branch, run `gh workflow run publish.yml --ref <branch> -f dry_run=true`, which signs with a throwaway key and uploads nothing.

`release.yml` and `publish.yml` handle the signing key and the store token, so every action in them, `actions/*` included, is pinned to a full commit SHA with its version in a comment. `ci.yml` pins only third-party actions.

## License

Contributions are licensed under Apache-2.0, the license of this repository.
