import { execFile } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const PREVIEW_SLICE_BYTES = 512 * 1024;
const MAX_WRITE_BYTES = 4 * 1024 * 1024;
const MAX_RAW_BYTES = 32 * 1024 * 1024;
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;

const IGNORED_SEARCH_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  '.pytest_cache',
  '.mypy_cache',
  '.next',
  '.nuxt',
  'dist',
  'build',
  '.cache',
]);

const BINARY_EXTS = new Set([
  '.parquet', '.sqlite', '.sqlite3', '.db', '.db-shm', '.db-wal', '.sqlite3-shm', '.sqlite3-wal',
  '.pptx', '.docx', '.xlsx', '.xls', '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff', '.avif',
  '.mp4', '.mov', '.webm', '.mp3', '.wav', '.m4a', '.ogg',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.pyc', '.pyo', '.so', '.dylib', '.dll', '.exe', '.o', '.a', '.class', '.wasm', '.DS_Store',
]);

const IMAGE_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

const SQLITE_EXTS = new Set(['.sqlite', '.sqlite3', '.db']);
const TABLE_EXTS = new Set(['.csv', '.tsv', '.jsonl']);

const BLOCKED_ROOT_PREFIXES = (() => {
  const home = homedir();
  return [
    '/etc',
    '/private/etc',
    '/System',
    '/Library/Keychains',
    join(home, '.ssh'),
    join(home, '.aws'),
    join(home, '.gnupg'),
    join(home, '.kube'),
  ].map((p) => {
    try { return realpathSync(p); } catch { return resolve(p); }
  });
})();

function isSubPath(target, parent) {
  const p = parent.endsWith(sep) ? parent : parent + sep;
  return target === parent || target.startsWith(p);
}

export function uriToPath(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('Missing workspace root');
  }
  const trimmed = input.trim();
  if (trimmed.startsWith('file://')) {
    return fileURLToPath(trimmed);
  }
  return trimmed;
}

export function normalizeRoot(rootInput) {
  const raw = uriToPath(rootInput);
  if (!isAbsolute(raw)) throw new Error('Workspace root must be an absolute path');
  const real = realpathSync(raw);
  const st = statSync(real);
  if (!st.isDirectory()) throw new Error('Workspace root is not a directory');
  for (const blocked of BLOCKED_ROOT_PREFIXES) {
    if (isSubPath(real, blocked)) {
      throw new Error('Access to sensitive directory is blocked');
    }
  }
  return real;
}

export function resolveSafePath(rootInput, relPath = '', { allowMissing = false } = {}) {
  const rootReal = normalizeRoot(rootInput);
  const rel = typeof relPath === 'string' ? relPath.replace(/\\/g, '/').trim() : '';
  if (rel.includes('\0')) throw new Error('Invalid path');

  const candidate = !rel || rel === '.'
    ? rootReal
    : resolve(rootReal, rel.startsWith('/') ? rel.slice(1) : rel);

  if (!isSubPath(candidate, rootReal)) {
    throw new Error('Path escapes workspace root');
  }

  if (existsSync(candidate)) {
    const real = realpathSync(candidate);
    if (!isSubPath(real, rootReal)) {
      throw new Error('Symlink escapes workspace root');
    }
    return { rootReal, absPath: real, relPath: toPosixRel(rootReal, real) };
  }

  if (!allowMissing) {
    throw new Error('Path not found');
  }

  // Verify the nearest existing ancestor stays inside rootReal (blocks symlinked parent escape).
  let cur = dirname(candidate);
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) throw new Error('Invalid parent path');
    cur = parent;
  }
  const realAncestor = realpathSync(cur);
  if (!isSubPath(realAncestor, rootReal)) {
    throw new Error('Parent escapes workspace root');
  }
  const suffix = relative(cur, candidate);
  const finalAbs = join(realAncestor, suffix);
  if (!isSubPath(finalAbs, rootReal)) {
    throw new Error('Target escapes workspace root');
  }
  return { rootReal, absPath: finalAbs, relPath: toPosixRel(rootReal, finalAbs) };
}

function toPosixRel(rootReal, absPath) {
  const r = relative(rootReal, absPath);
  return r ? r.split(sep).join('/') : '';
}

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

export function listDir(rootInput, relPath = '', { showHidden = false, limit = 500 } = {}) {
  const { rootReal, absPath, relPath: cleanRel } = resolveSafePath(rootInput, relPath);
  const st = statSync(absPath);
  if (!st.isDirectory()) throw new Error('Not a directory');

  const dirents = readdirSync(absPath, { withFileTypes: true });
  const items = [];
  for (const d of dirents) {
    if (!showHidden && d.name.startsWith('.')) continue;
    const childAbs = join(absPath, d.name);
    let kind = d.isDirectory() ? 'dir' : 'file';
    let size = 0;
    let mtimeMs = 0;
    try {
      const lst = lstatSync(childAbs);
      if (lst.isSymbolicLink()) {
        const realChild = realpathSync(childAbs);
        if (!isSubPath(realChild, rootReal)) continue;
        const cst = statSync(realChild);
        kind = cst.isDirectory() ? 'dir' : 'file';
        size = cst.size;
        mtimeMs = cst.mtimeMs;
      } else {
        kind = lst.isDirectory() ? 'dir' : 'file';
        size = lst.size;
        mtimeMs = lst.mtimeMs;
      }
    } catch {
      continue;
    }
    items.push({
      name: d.name,
      path: toPosixRel(rootReal, childAbs),
      kind,
      ext: kind === 'file' ? extname(d.name).toLowerCase() : '',
      size,
      mtimeMs,
    });
  }

  items.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return collator.compare(a.name, b.name);
  });

  const cap = Math.max(50, Math.min(Number(limit) || 500, 2000));
  const truncated = items.length > cap;
  return {
    root: rootReal,
    rootName: basename(rootReal),
    path: cleanRel,
    total: items.length,
    truncated,
    entries: truncated ? items.slice(0, cap) : items,
  };
}

export function listAllFiles(rootInput, { showHidden = false, maxFiles = 5000, maxPerDir = 300 } = {}) {
  const rootReal = normalizeRoot(rootInput);
  const files = [];
  const queue = [rootReal];
  const visited = new Set([rootReal]);

  while (queue.length > 0 && files.length < maxFiles) {
    const dir = queue.shift();
    let dirents;
    try {
      dirents = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    let dirFileCount = 0;
    for (const d of dirents) {
      if (files.length >= maxFiles) break;
      if (!showHidden && d.name.startsWith('.')) continue;
      if (d.isDirectory() && IGNORED_SEARCH_DIRS.has(d.name)) continue;
      const childAbs = join(dir, d.name);
      try {
        const lst = lstatSync(childAbs);
        if (lst.isSymbolicLink()) {
          const realChild = realpathSync(childAbs);
          if (!isSubPath(realChild, rootReal)) continue;
          const cst = statSync(realChild);
          if (cst.isDirectory()) {
            if (!visited.has(realChild)) { visited.add(realChild); queue.push(realChild); }
          } else if (dirFileCount < maxPerDir) {
            dirFileCount++;
            files.push({ name: d.name, path: toPosixRel(rootReal, childAbs), ext: extname(d.name).toLowerCase(), size: cst.size });
          }
        } else if (lst.isDirectory()) {
          if (!visited.has(childAbs)) { visited.add(childAbs); queue.push(childAbs); }
        } else if (dirFileCount < maxPerDir) {
          dirFileCount++;
          files.push({ name: d.name, path: toPosixRel(rootReal, childAbs), ext: extname(d.name).toLowerCase(), size: lst.size });
        }
      } catch {
        continue;
      }
    }
  }
  return { root: rootReal, files, truncated: files.length >= maxFiles };
}

function looksBinary(buf) {
  const len = Math.min(buf.length, 8192);
  let suspicious = 0;
  for (let i = 0; i < len; i++) {
    const b = buf[i];
    if (b === 0) return true;
    if (b < 7 || (b > 13 && b < 32)) suspicious++;
  }
  return len > 0 && suspicious / len > 0.25;
}

async function inspectSqlite(absPath) {
  const sql = `SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name;`;
  const { stdout } = await execFileAsync('/usr/bin/sqlite3', ['-readonly', '-json', absPath, sql], {
    timeout: 5000,
    maxBuffer: 2 * 1024 * 1024,
  });
  const rows = stdout.trim() ? JSON.parse(stdout) : [];
  // Fetch approximate row counts only for <= 40 tables to keep large quant DBs snappy.
  const tables = [];
  for (const r of rows.slice(0, 60)) {
    const qName = '"' + String(r.name).replace(/"/g, '""') + '"';
    let count = null;
    if (rows.length <= 35 && r.type === 'table') {
      try {
        const cRes = await execFileAsync('/usr/bin/sqlite3', ['-readonly', '-json', absPath, `SELECT COUNT(*) AS n FROM ${qName};`], { timeout: 1500 });
        const parsed = cRes.stdout.trim() ? JSON.parse(cRes.stdout) : [];
        if (parsed[0] && typeof parsed[0].n === 'number') count = parsed[0].n;
      } catch {}
    }
    tables.push({ name: r.name, type: r.type, count });
  }
  return tables;
}

export async function querySqlite(rootInput, relPath, { table = '', sql = '', limit = 100 } = {}) {
  const { absPath } = resolveSafePath(rootInput, relPath);
  if (!SQLITE_EXTS.has(extname(absPath).toLowerCase())) {
    throw new Error('Not a SQLite database');
  }
  const cap = Math.max(1, Math.min(Number(limit) || 100, 500));

  let stmt = '';
  let columns = null;
  if (sql && sql.trim()) {
    const cleaned = sql.trim().replace(/;+\s*$/, '');
    if (!/^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(cleaned)) {
      throw new Error('Only read-only SELECT / WITH / PRAGMA / EXPLAIN queries are allowed');
    }
    stmt = cleaned + ';';
  } else if (table) {
    const meta = await inspectSqlite(absPath);
    const hit = meta.find((t) => t.name === table);
    if (!hit) throw new Error('Table or view not found');
    const qName = '"' + hit.name.replace(/"/g, '""') + '"';
    try {
      const info = await execFileAsync('/usr/bin/sqlite3', ['-readonly', '-json', absPath, `PRAGMA table_info(${qName});`], { timeout: 3000 });
      columns = info.stdout.trim() ? JSON.parse(info.stdout) : [];
    } catch {}
    stmt = `SELECT * FROM ${qName} LIMIT ${cap};`;
  } else {
    throw new Error('Specify a table or read-only SQL query');
  }

  const { stdout } = await execFileAsync('/usr/bin/sqlite3', ['-readonly', '-json', absPath, stmt], {
    timeout: 6000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const rows = stdout.trim() ? JSON.parse(stdout) : [];
  return { rows: rows.slice(0, cap), columns, totalReturned: rows.length };
}

async function inspectPptx(absPath) {
  const py = [
    'import sys, json, re, zipfile, xml.etree.ElementTree as ET',
    'p = sys.argv[1]',
    'slides = []',
    'with zipfile.ZipFile(p, "r") as z:',
    '  names = sorted([n for n in z.namelist() if re.match(r"^ppt/slides/slide\\d+\\.xml$", n)], key=lambda s: int(re.search(r"(\\d+)", s).group(1)))',
    '  for idx, name in enumerate(names, 1):',
    '    root = ET.fromstring(z.read(name))',
    '    paras = []',
    '    for pnode in root.iter():',
    '      if pnode.tag.endswith("}p"):',
    '        t = "".join(t.text or "" for t in pnode.iter() if t.tag.endswith("}t")).strip()',
    '        if t: paras.append(t)',
    '    notes_name = f"ppt/notesSlides/notesSlide{idx}.xml"',
    '    notes = []',
    '    if notes_name in z.namelist():',
    '      nroot = ET.fromstring(z.read(notes_name))',
    '      for pnode in nroot.iter():',
    '        if pnode.tag.endswith("}p"):',
    '          t = "".join(t.text or "" for t in pnode.iter() if t.tag.endswith("}t")).strip()',
    '          if t and not t.isdigit(): notes.append(t)',
    '    slides.append({"index": idx, "title": paras[0] if paras else f"Slide {idx}", "texts": paras, "notes": notes})',
    'print(json.dumps(slides, ensure_ascii=False))',
  ].join('\n');
  const { stdout } = await execFileAsync('/usr/bin/python3', ['-c', py, absPath], {
    timeout: 8000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return JSON.parse(stdout || '[]');
}

export async function readFileSmart(rootInput, relPath) {
  const { absPath, relPath: cleanRel } = resolveSafePath(rootInput, relPath);
  const st = statSync(absPath);
  if (!st.isFile()) throw new Error('Not a file');

  const ext = extname(absPath).toLowerCase();
  const base = {
    path: cleanRel,
    absPath,
    name: basename(absPath),
    ext,
    size: st.size,
    mtimeMs: st.mtimeMs,
  };

  if (IMAGE_MIME[ext]) {
    return { ...base, kind: 'image', mime: IMAGE_MIME[ext], editable: false };
  }
  if (ext === '.pdf') {
    return { ...base, kind: 'pdf', mime: 'application/pdf', editable: false };
  }
  if (SQLITE_EXTS.has(ext)) {
    try {
      const tables = await inspectSqlite(absPath);
      return { ...base, kind: 'sqlite', tables, editable: false };
    } catch (err) {
      return { ...base, kind: 'binary', note: `SQLite 读取失败: ${err.message}`, editable: false };
    }
  }
  if (ext === '.pptx') {
    try {
      const slides = await inspectPptx(absPath);
      return { ...base, kind: 'pptx', slides, editable: false };
    } catch (err) {
      return { ...base, kind: 'binary', note: `PPTX 解析失败: ${err.message}`, editable: false };
    }
  }

  const readLen = Math.min(st.size, st.size > MAX_TEXT_BYTES ? PREVIEW_SLICE_BYTES : MAX_TEXT_BYTES);
  const fullBuf = readFileSync(absPath);
  const sliceBuf = fullBuf.subarray(0, readLen);
  if (BINARY_EXTS.has(ext) || looksBinary(sliceBuf)) {
    return { ...base, kind: 'binary', editable: false };
  }

  const truncated = st.size > MAX_TEXT_BYTES;
  const content = sliceBuf.toString('utf8');
  if (ext === '.md' || ext === '.markdown') {
    return { ...base, kind: 'markdown', content, truncated, editable: !truncated };
  }
  if (TABLE_EXTS.has(ext)) {
    return { ...base, kind: 'table', content, truncated, editable: !truncated };
  }
  return { ...base, kind: 'text', content, truncated, editable: !truncated };
}

export function readRawBinary(rootInput, relPath) {
  const { absPath } = resolveSafePath(rootInput, relPath);
  const st = statSync(absPath);
  if (!st.isFile()) throw new Error('Not a file');
  if (st.size > MAX_RAW_BYTES) throw new Error('File too large for inline preview (>32MB)');
  const ext = extname(absPath).toLowerCase();
  const mime = IMAGE_MIME[ext] || (ext === '.pdf' ? 'application/pdf' : 'application/octet-stream');
  return { body: readFileSync(absPath), contentType: mime };
}

export function writeFileSafe(rootInput, relPath, content, expectedMtimeMs = null, force = false) {
  if (typeof content !== 'string') throw new Error('Content must be a string');
  if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
    throw new Error('File content exceeds 4 MB limit');
  }
  const { absPath, relPath: cleanRel } = resolveSafePath(rootInput, relPath);
  const st = statSync(absPath);
  if (!st.isFile()) throw new Error('Target is not a file');

  if (!force && expectedMtimeMs != null && Math.abs(st.mtimeMs - Number(expectedMtimeMs)) > 10) {
    return { conflict: true, path: cleanRel, currentMtimeMs: st.mtimeMs };
  }

  writeFileSync(absPath, content, 'utf8');
  const next = statSync(absPath);
  return { saved: true, path: cleanRel, size: next.size, mtimeMs: next.mtimeMs };
}

export function createEntry(rootInput, relPath, kind = 'file') {
  const { absPath, relPath: cleanRel } = resolveSafePath(rootInput, relPath, { allowMissing: true });
  if (!cleanRel) throw new Error('Invalid entry name');
  if (existsSync(absPath)) throw new Error('Target already exists');
  mkdirSync(dirname(absPath), { recursive: true });
  if (kind === 'dir') {
    mkdirSync(absPath);
  } else {
    writeFileSync(absPath, '', 'utf8');
  }
  return { created: true, path: cleanRel, kind };
}

export function renameEntry(rootInput, oldRelPath, newRelPath) {
  const src = resolveSafePath(rootInput, oldRelPath);
  if (!src.relPath) throw new Error('Cannot rename workspace root');
  const dst = resolveSafePath(rootInput, newRelPath, { allowMissing: true });
  if (!dst.relPath) throw new Error('Invalid target name');
  if (existsSync(dst.absPath)) throw new Error('Target already exists');
  mkdirSync(dirname(dst.absPath), { recursive: true });
  renameSync(src.absPath, dst.absPath);
  return { renamed: true, from: src.relPath, to: dst.relPath };
}

export function deleteEntry(rootInput, relPath) {
  const { absPath, relPath: cleanRel } = resolveSafePath(rootInput, relPath);
  if (!cleanRel) throw new Error('Cannot delete workspace root');
  rmSync(absPath, { recursive: true, force: false });
  return { deleted: true, path: cleanRel };
}

export function searchWorkspace(rootInput, query, { caseSensitive = false, regex = false, maxResults = 200 } = {}) {
  const rootReal = normalizeRoot(rootInput);
  if (typeof query !== 'string' || !query.trim()) {
    return { results: [], totalMatches: 0, truncated: false };
  }
  let matcher;
  if (regex) {
    matcher = new RegExp(query, caseSensitive ? 'g' : 'gi');
  } else {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    matcher = new RegExp(escaped, caseSensitive ? 'g' : 'gi');
  }

  const cap = Math.max(20, Math.min(Number(maxResults) || 200, 500));
  const results = [];
  let totalMatches = 0;
  let scannedFiles = 0;
  const MAX_SCAN_FILES = 3000;

  const queue = [rootReal];
  const visited = new Set([rootReal]);

  while (queue.length > 0 && totalMatches < cap && scannedFiles < MAX_SCAN_FILES) {
    const dir = queue.shift();
    let dirents;
    try { dirents = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const d of dirents) {
      if (totalMatches >= cap || scannedFiles >= MAX_SCAN_FILES) break;
      if (d.name.startsWith('.') && d.name !== '.env.example') continue;
      const childAbs = join(dir, d.name);
      try {
        const lst = lstatSync(childAbs);
        if (lst.isSymbolicLink()) continue;
        if (lst.isDirectory()) {
          if (!IGNORED_SEARCH_DIRS.has(d.name) && !visited.has(childAbs)) {
            visited.add(childAbs);
            queue.push(childAbs);
          }
          continue;
        }
        if (lst.size === 0 || lst.size > MAX_SEARCH_FILE_BYTES) continue;
        const ext = extname(d.name).toLowerCase();
        if (BINARY_EXTS.has(ext)) continue;

        scannedFiles++;
        const buf = readFileSync(childAbs);
        if (looksBinary(buf)) continue;
        const text = buf.toString('utf8');
        matcher.lastIndex = 0;
        if (!matcher.test(text)) continue;

        const lines = text.split(/\r?\n/);
        const fileMatches = [];
        for (let i = 0; i < lines.length && totalMatches < cap; i++) {
          const line = lines[i];
          matcher.lastIndex = 0;
          const m = matcher.exec(line);
          if (m) {
            totalMatches++;
            fileMatches.push({
              line: i + 1,
              column: m.index + 1,
              preview: line.length > 240 ? line.slice(Math.max(0, m.index - 60), m.index + 180) : line,
            });
            if (fileMatches.length >= 25) break;
          }
        }
        if (fileMatches.length > 0) {
          results.push({ path: toPosixRel(rootReal, childAbs), name: d.name, matches: fileMatches });
        }
      } catch {
        continue;
      }
    }
  }

  return { results, totalMatches, scannedFiles, truncated: totalMatches >= cap || scannedFiles >= MAX_SCAN_FILES };
}

export async function openInSystem(rootInput, relPath, { reveal = false } = {}) {
  const { absPath } = resolveSafePath(rootInput, relPath);
  if (process.platform === 'darwin') {
    await execFileAsync('/usr/bin/open', reveal ? ['-R', absPath] : [absPath], { timeout: 5000 });
    return { ok: true };
  }
  throw new Error('System open is currently implemented for macOS');
}
