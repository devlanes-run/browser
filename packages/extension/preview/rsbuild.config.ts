import { defineConfig } from '@rsbuild/core';
import { pluginPreact } from '@rsbuild/plugin-preact';

// The popup with a fake background, for development and screenshots. It never ships in the extension.
export default defineConfig({
  plugins: [pluginPreact({ reactAliasesEnabled: false })],
  source: {
    entry: { index: './preview/index.tsx', menu: './preview/menu.tsx' }
  },
  html: {
    title: 'devlanes popup preview'
  },
  output: {
    // The stylesheets sit at the root, since the font URLs in them are relative to the page.
    distPath: { root: 'preview/dist', css: '' },
    // Relative paths let the screenshots load the build from file:// without a server.
    assetPrefix: './',
    overrideBrowserslist: ['chrome >= 120']
  }
});
