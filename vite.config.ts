/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve, basename, join } from 'node:path';

/**
 * DEV-ONLY bridge to the private, not-yet-approved CAD preview GLBs.
 *
 * Blueprint §2.2 / RG-02: preview GLBs derived from company STEP files must never be copied
 * into public/ or a production bundle. This plugin is `apply: 'serve'`, so it does not exist in
 * `vite build`; the production app falls back to dimension-accurate envelope boxes instead.
 * Only an explicit allow-list of file names is served.
 */
const PRIVATE_PREVIEW_DIR = resolve(import.meta.dirname, 'source-assets-private/preview-glb');
const PRIVATE_ALLOW = new Set(['sensor-n1.preview.glb', 'sensor-n2.preview.glb', 'sensor-neo-e.preview.glb']);

function privatePreviewAssets(): Plugin {
  return {
    name: 'nvisage-private-preview-assets',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__private-preview/', (req, res, next) => {
        const name = basename(decodeURIComponent((req.url ?? '').split('?')[0] ?? ''));
        const file = resolve(PRIVATE_PREVIEW_DIR, name);
        if (!PRIVATE_ALLOW.has(name) || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.setHeader('Content-Length', String(statSync(file).size));
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex');
        createReadStream(file).pipe(res);
      });
    },
  };
}

/**
 * Third-party notices (DL-46): MIT / OFL require the copyright and licence text to travel with the copies.
 * Collects every npm package that ends up in the build (rendered JS modules and imported fonts / CSS) plus the
 * Rocketbox golfer, and emits dist/THIRD_PARTY_NOTICES.txt, linked from the results panel.
 */
const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

function packageRoot(id: string): string | null {
  const p = id.replace(/\\/g, '/').split('?')[0] ?? '';
  const i = p.lastIndexOf('/node_modules/');
  if (i < 0) return null;
  const rest = p.slice(i + '/node_modules/'.length).split('/');
  const name = rest[0]?.startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return name ? p.slice(0, i) + '/node_modules/' + name : null;
}

function licenseText(dir: string): string | null {
  for (const d of [dir, join(dir, 'dist')]) {
    if (!existsSync(d)) continue;
    const f = readdirSync(d).find((n) => /^(licen[cs]e|copying|ofl)(\.(md|txt))?$/i.test(n));
    if (f) return readFileSync(join(d, f), 'utf8').trim();
  }
  return null;
}

function thirdPartyNotices(): Plugin {
  return {
    name: 'nvisage-third-party-notices',
    apply: 'build',
    generateBundle(_options, bundle) {
      const roots = new Set<string>();
      for (const out of Object.values(bundle)) {
        if (out.type !== 'chunk') continue;
        for (const [id, m] of Object.entries(out.modules)) if (m.renderedLength > 0) { const r = packageRoot(id); if (r) roots.add(r); }
      }
      // fonts / stylesheets imported from packages (emitted as assets, not chunk modules)
      for (const id of this.getModuleIds()) if (/\.(css|woff2?)($|\?)/.test(id)) { const r = packageRoot(id); if (r) roots.add(r); }
      const entries = [...roots].map((dir) => {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
        const text = licenseText(dir)
          ?? (pkg.license === 'MIT' ? `MIT License\n\nCopyright (c) ${author ?? `${pkg.name} contributors`}\n\n${MIT_TEXT}` : null);
        if (!text) throw new Error(`third-party notices: no licence text for ${pkg.name}`);
        return { name: `${pkg.name} ${pkg.version}`, license: String(pkg.license), text };
      }).sort((a, b) => a.name.localeCompare(b.name));
      entries.push({
        name: 'Microsoft Rocketbox Avatar Library — golfer figure (Male_Adult_02), converted to glTF, textures resized',
        license: 'MIT',
        text: readFileSync(resolve(import.meta.dirname, 'src/assets/golfer/LICENSE-Rocketbox.md'), 'utf8').trim(),
      });
      const rule = '='.repeat(78);
      const body = [
        'NVISAGE Installation Planner — third-party notices',
        'Copyright (c) 2026 NVISAGE. All rights reserved. The planner itself is proprietary;',
        'no right to copy, modify or redistribute it is granted without the written permission of NVISAGE.',
        '',
        'This web app includes the open-source software, fonts and 3D assets listed below,',
        'each under its own licence. Their licence texts follow.',
        '',
        ...entries.map((e) => `  - ${e.name} (${e.license})`),
        '',
        ...entries.flatMap((e) => [rule, `${e.name}  —  ${e.license}`, rule, '', e.text, '']),
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: body });
    },
  };
}

export default defineConfig(({ command }) => ({
  // relative asset URLs: the same build works at a domain root or under a sub-path (e.g. GitHub Pages /<repo>/)
  base: './',
  plugins: [react(), privatePreviewAssets(), thirdPartyNotices()],
  define: {
    __PRIVATE_PREVIEW__: JSON.stringify(command === 'serve'),
  },
  build: {
    rolldownOptions: { output: { postBanner: '/*! NVISAGE Installation Planner — (c) 2026 NVISAGE. All rights reserved. Proprietary; no copying, modification or redistribution without written permission. */' } },
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
}));
