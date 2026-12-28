import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const sharedRendererDir = resolve(rootDir, '../electron-app/renderer');

/**
 * Reutiliza el mismo marcado que la app de escritorio para no duplicar el editor
 * ni los diálogos. Solo se inyecta el contenido de <body>; la CSP, el CSS y el
 * script propios del móvil se definen en mobile/index.html.
 */
function sharedRendererMarkup() {
  const sharedIndex = resolve(sharedRendererDir, 'index.html');
  return {
    name: 'misnotas-shared-renderer-markup',
    enforce: 'pre',
    transformIndexHtml(html) {
      const source = readFileSync(sharedIndex, 'utf8');
      const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(source)?.[1] || '';
      const markup = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');
      return html.replace('<!-- SHARED_APP_MARKUP -->', markup);
    },
    generateBundle() {
      const fileName = 'marked.LICENSE.txt';
      const source = readFileSync(resolve(sharedRendererDir, 'vendor', fileName));
      this.emitFile({ type: 'asset', fileName, source });
    }
  };
}

export default defineConfig(({ mode }) => ({
  root: rootDir,
  base: './',
  publicDir: resolve(rootDir, 'public'),
  server: {
    host: '0.0.0.0',
    port: 4173,
    fs: {
      allow: [rootDir, resolve(rootDir, '..')]
    }
  },
  preview: {
    host: '0.0.0.0',
    port: 4173
  },
  build: {
    outDir: resolve(rootDir, mode === 'android' ? 'dist-android' : 'dist'),
    emptyOutDir: true,
    target: 'es2020'
  },
  plugins: [sharedRendererMarkup()]
}));
