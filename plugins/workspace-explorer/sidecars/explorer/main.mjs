import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarApp, Response } from 'sidecar_sdk';
import {
  createEntry,
  deleteEntry,
  listAllFiles,
  listDir,
  openInSystem,
  querySqlite,
  readFileSmart,
  readRawBinary,
  renameEntry,
  searchWorkspace,
  writeFileSafe,
} from './fs-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = new SidecarApp();
const BOOT_ID = `${Date.now()}-${process.pid}`;
const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

const STATIC = {
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/markdown.js': ['markdown.js', 'application/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
  '/vendor/katex/katex.min.css': ['vendor/katex/katex.min.css', 'text/css; charset=utf-8'],
  '/vendor/katex/katex.min.js': ['vendor/katex/katex.min.js', 'application/javascript; charset=utf-8'],
};

function fileMtime(rel) {
  try {
    return Math.trunc(statSync(join(__dirname, rel)).mtimeMs);
  } catch {
    return 0;
  }
}

function getAssetStamp() {
  return [
    'index.html',
    'styles.css',
    'markdown.js',
    'app.js',
    'vendor/katex/katex.min.js',
  ].map(fileMtime).join('-');
}

function renderVersionedIndexHtml() {
  let html = readFileSync(join(__dirname, 'index.html'), 'utf-8');
  for (const [route, [relFile]] of Object.entries(STATIC)) {
    const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`((?:href|src)=["'])${escaped}(?:\\?[^"']*)?(["'])`, 'g');
    html = html.replace(re, `$1${route}?v=${fileMtime(relFile)}$2`);
  }
  return html;
}

app.page('/', () => new Response(renderVersionedIndexHtml(), {
  contentType: 'text/html; charset=utf-8',
  headers: NO_CACHE_HEADERS,
}));

for (const [route, [file, contentType]] of Object.entries(STATIC)) {
  app.api(route, () => new Response(readFileSync(join(__dirname, file), 'utf-8'), {
    contentType,
    headers: NO_CACHE_HEADERS,
  }), 'GET');
}

app.api('/api/version', () => new Response(JSON.stringify({
  bootId: BOOT_ID,
  assetStamp: getAssetStamp(),
}), {
  contentType: 'application/json; charset=utf-8',
  headers: NO_CACHE_HEADERS,
}), 'GET');

const katexFontsDir = join(__dirname, 'vendor', 'katex', 'fonts');
if (existsSync(katexFontsDir)) {
  for (const font of readdirSync(katexFontsDir)) {
    if (!font.endsWith('.woff2')) continue;
    const fontPath = join(katexFontsDir, font);
    app.api(`/vendor/katex/fonts/${font}`, () => new Response(readFileSync(fontPath), {
      contentType: 'font/woff2',
      headers: { 'Cache-Control': 'public, max-age=86400' },
    }), 'GET');
  }
}

// All filesystem APIs use POST so SidecarApp automatically enforces X-Sidecar-Token authentication.
app.api('/api/list', (data) => listDir(data.root, data.path || '', {
  showHidden: Boolean(data.showHidden),
  limit: data.limit,
}), 'POST');

app.api('/api/index', (data) => listAllFiles(data.root, {
  showHidden: Boolean(data.showHidden),
}), 'POST');

app.api('/api/read', async (data) => readFileSmart(data.root, data.path), 'POST');

app.api('/api/raw', (data) => {
  const { body, contentType } = readRawBinary(data.root, data.path);
  return new Response(body, { contentType, headers: { 'Cache-Control': 'no-store' } });
}, 'POST');

app.api('/api/write', (data) => writeFileSafe(
  data.root,
  data.path,
  data.content,
  data.expectedMtimeMs ?? null,
  Boolean(data.force),
), 'POST');

app.api('/api/create', (data) => createEntry(data.root, data.path, data.kind || 'file'), 'POST');

app.api('/api/rename', (data) => renameEntry(data.root, data.oldPath, data.newPath), 'POST');

app.api('/api/delete', (data) => deleteEntry(data.root, data.path), 'POST');

app.api('/api/search', (data) => searchWorkspace(data.root, data.query, {
  caseSensitive: Boolean(data.caseSensitive),
  regex: Boolean(data.regex),
  maxResults: data.maxResults,
}), 'POST');

app.api('/api/sqlite/query', async (data) => querySqlite(data.root, data.path, {
  table: data.table || '',
  sql: data.sql || '',
  limit: data.limit || 100,
}), 'POST');

app.api('/api/open-system', async (data) => openInSystem(data.root, data.path || '', {
  reveal: Boolean(data.reveal),
}), 'POST');

app.run();

if (process.env.EXPLORER_NO_WATCH !== '1') {
  const watchFiles = ['main.mjs', 'fs-core.mjs', 'vendor/katex/katex.min.js'];
  const initialMtimes = watchFiles.map(fileMtime);
  setInterval(() => {
    for (let i = 0; i < watchFiles.length; i++) {
      if (fileMtime(watchFiles[i]) !== initialMtimes[i]) {
        console.log('[workspace-explorer] backend changed on disk, exiting for auto-restart');
        process.exit(0);
      }
    }
  }, 2000).unref();
}
