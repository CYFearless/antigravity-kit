import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

const STATIC = {
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/markdown.js': ['markdown.js', 'application/javascript; charset=utf-8'],
  '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
  '/vendor/katex/katex.min.css': ['vendor/katex/katex.min.css', 'text/css; charset=utf-8'],
  '/vendor/katex/katex.min.js': ['vendor/katex/katex.min.js', 'application/javascript; charset=utf-8'],
};

app.page('/', () => readFileSync(join(__dirname, 'index.html'), 'utf-8'));

for (const [route, [file, contentType]] of Object.entries(STATIC)) {
  app.api(route, () => new Response(readFileSync(join(__dirname, file), 'utf-8'), { contentType }), 'GET');
}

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
