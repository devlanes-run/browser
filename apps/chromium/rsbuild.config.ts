import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineConfig } from '@rsbuild/core';
import { pluginPreact } from '@rsbuild/plugin-preact';
// rsbuild loads this file with Node's own TypeScript support, which needs the `.ts` extension.
import { manifest } from './manifest.ts';
import { pluginManifest } from './manifest-plugin.ts';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// The fonts come with the extension package, so their licences resolve from there.
const fromExtension = createRequire(import.meta.resolve('@devlanes/extension/popup'));

/** The font files each page shows from its first frame, as rsbuild names them in `static/font/`. */
const FONTS: Record<string, string[]> = {
  popup: [
    'overpass-latin-400-normal.woff2',
    'overpass-latin-600-normal.woff2',
    'overpass-latin-700-normal.woff2',
    'overpass-latin-900-normal.woff2',
    'jetbrains-mono-latin-400-normal.woff2',
    'jetbrains-mono-latin-700-normal.woff2'
  ],
  menu: [
    'overpass-latin-400-normal.woff2',
    'overpass-latin-600-normal.woff2',
    'jetbrains-mono-latin-400-normal.woff2',
    'jetbrains-mono-latin-700-normal.woff2'
  ]
};

export default defineConfig({
  plugins: [pluginPreact({ reactAliasesEnabled: false }), pluginManifest(manifest(version))],
  source: {
    entry: {
      background: { import: '@devlanes/extension/background', html: false },
      // Content scripts load as classic scripts, so this entry is one file with no imports.
      content: { import: '@devlanes/extension/content', html: false },
      menu: '@devlanes/extension/menu',
      popup: '@devlanes/extension/popup'
    }
  },
  html: {
    title: 'devlanes',
    // The pages render from JavaScript, which is when the browser would first ask for a font.
    // Preloading starts the fonts with the page instead, so text in a `font-display: block` face
    // shows in the website's font from its first frame and never swaps.
    tags: (tags, { entryName }) => [
      ...tags,
      ...(FONTS[entryName] ?? []).map((file) => ({
        tag: 'link',
        head: true,
        attrs: {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          href: `/static/font/${file}`,
          crossorigin: ''
        }
      }))
    ]
  },
  output: {
    // The manifest names files by path, so they keep fixed names at the root.
    filenameHash: false,
    distPath: { js: '', css: '' },
    // The SIL Open Font License asks for its text next to the fonts it covers.
    copy: [
      {
        from: fromExtension.resolve('@fontsource/overpass/LICENSE'),
        to: 'static/font/OFL-overpass.txt'
      },
      {
        from: fromExtension.resolve('@fontsource/jetbrains-mono/LICENSE'),
        to: 'static/font/OFL-jetbrains-mono.txt'
      }
    ],
    overrideBrowserslist: ['chrome >= 120']
  },
  // A service worker can't load split chunks, so each entry is one file.
  // This is rsbuild 2's form of `performance.chunkSplit: { strategy: 'all-in-one' }`.
  splitChunks: false
});
