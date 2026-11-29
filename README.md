<p align="center">
   <b>Using devlanes?</b> Please consider <a href="https://github.com/sponsors/arthurfiorette" target="_blank">donating</a> to support my open source work ❤️
  <br />
  <sup>
   Help devlanes grow! Star and share this amazing repository with your friends and co-workers!
  </sup>
</p>

<br />

<p align="center" title="devlanes">
  <a href="https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee" target="_blank" rel="noopener noreferrer">
    <img src="https://devlanes.run/assets/chrome-web-store/promo-marquee-1400x560.png" alt="devlanes browser extension: your lanes in the browser" />
  </a>
</p>

<br />

<p align="center">
  <a title="Apache-2.0 license" target="_blank" href="https://github.com/devlanes-run/browser/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/devlanes-run/browser"></a>
  <a title="Chrome Web Store" target="_blank" href="https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee"><img alt="Chrome Web Store version" src="https://img.shields.io/chrome-web-store/v/konofbnhgejkgkonkleipkkpkphbfgee"></a>
  <a title="Chrome Web Store" target="_blank" href="https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee"><img alt="Chrome Web Store users" src="https://img.shields.io/chrome-web-store/users/konofbnhgejkgkonkleipkkpkphbfgee"></a>
  <a title="CI" target="_blank" href="https://github.com/devlanes-run/browser/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/devlanes-run/browser/ci.yml?branch=main&label=ci"></a>
  <a title="Last commit" target="_blank" href="https://github.com/devlanes-run/browser/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/devlanes-run/browser"></a>
</p>

<br />
<br />

# devlanes browser extension

> Your lanes in Chrome, Chromium, Brave and Edge.

<br />

This is the browser extension for [devlanes](https://github.com/devlanes-run/devlanes). Its popup shows the services of the current tab's lane and lists your projects and lanes. It also fills test logins on every lane of a project.

## Install

1. Add devlanes from the [Chrome Web Store](https://chromewebstore.google.com/detail/devlanes/konofbnhgejkgkonkleipkkpkphbfgee). Brave, Chromium and Edge use the same page. When Edge asks to allow extensions from other stores, select Allow.
2. Run `devlanes setup`. It needs devlanes 0.17.0 or later.
3. Click the devlanes icon in the toolbar to open the popup.

For a browser that setup doesn't register, see [Use the browser extension](https://devlanes.run/docs/how-to/use-the-browser-extension/#if-setup-doesnt-register-your-browser).

## Features

- [The popup](https://devlanes.run/docs/how-to/use-the-browser-extension/#open-the-popup) opens on the lane of the current tab and shows one row per service with its URLs. Idle services stay hidden until you show them. "All lanes" lists every project and lane.
- ["Open this page in"](https://devlanes.run/docs/how-to/use-the-browser-extension/#open-this-page-in-another-lane) opens the current page on another lane with the same path, query and hash.
- When a remote box also has a lane, [you pick which machine serves it](https://devlanes.run/docs/how-to/use-the-browser-extension/#switch-which-box-serves-a-lane).
- The toolbar badge shows the lane number of the current tab.
- [Test logins](https://devlanes.run/docs/how-to/fill-test-logins/) you sign in with on one lane are offered on every lane of the project.

## Privacy

The extension talks to devlanes through native messaging, so nothing listens on a port, and it never receives environments, secrets or logs. Saved passwords are stored unencrypted in the browser, so use test accounts only. The [privacy policy](https://devlanes.run/privacy/) has the details.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers building, loading and testing the extension, and [AGENTS.md](AGENTS.md) has the conventions for people and agents working on the code.

## License

Licensed under the **Apache-2.0 License**. See [`LICENSE`](https://github.com/devlanes-run/browser/blob/main/LICENSE) for more information.

The extension ships the Overpass and JetBrains Mono fonts from [Fontsource](https://fontsource.org) under the SIL Open Font License 1.1. Their licence texts are in the build's `static/font/` folder.
