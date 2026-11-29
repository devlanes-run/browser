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

## License

Contributions are licensed under Apache-2.0, the license of this repository.
