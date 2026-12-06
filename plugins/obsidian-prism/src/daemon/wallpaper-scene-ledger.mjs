import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { assertNotSymlinkSync, hasSymlinkSegment, writeFileAtomicSync } from './fs-atomic.mjs';
import { detectWeEnvironment } from './wallpaper-we-env.mjs';

const SCHEMA_VERSION = 1;
const MAX_LEDGER_ENTRIES = 64;
const SCENE_TITLE_RE = /^ObsidianPrismScene(?:_[A-Za-z0-9_-]{1,64})?$/;
const TEST_LEDGER = new Map();

function closeWithWeCommand(weExe, title, execFileImpl, timeoutMs) {
  const run = typeof execFileImpl === 'function' ? execFileImpl : execFile;
  return new Promise((resolve, reject) => {
    try {
      run(weExe, ['-control', 'closeWallpaper', '-location', title], {
        encoding: 'utf8', windowsHide: true, timeout: timeoutMs, maxBuffer: 512 * 1024,
      }, (error) => error ? reject(error) : resolve());
    } catch (error) {
      reject(error);
    }
  });
}

function isTestRuntime() {
  return Boolean(process.env.NODE_TEST_CONTEXT) || process.execArgv.some((arg) => arg === '--test' || arg.startsWith('--test-'));
}

function hasExplicitLedgerLocation(opts = {}) {
  return Boolean(
    (typeof opts.ledgerPath === 'string' && opts.ledgerPath.trim()) ||
    (typeof opts.sidecarDataDir === 'string' && opts.sidecarDataDir.trim()) ||
    opts.enableSceneLedger === true
  );
}

function diskLedgerEnabled(opts = {}) {
  return !isTestRuntime() || hasExplicitLedgerLocation(opts);
}

function memoryKey(opts = {}) {
  return resolveSceneLedgerPath(opts);
}

function emptyLedger() {
  return { schemaVersion: SCHEMA_VERSION, windows: [] };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const input = String(text || '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (char === '"') {
      if (quoted && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object' || !isManagedSceneWindowTitle(entry.title)) return null;
  return {
    title: entry.title,
    workshopId: typeof entry.workshopId === 'string' ? entry.workshopId : '',
    weExe: typeof entry.weExe === 'string' ? entry.weExe : '',
    pid: Number.isInteger(entry.pid) ? entry.pid : null,
    wePid: Number.isInteger(entry.wePid) ? entry.wePid : null,
    createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
  };
}

function safeLedgerPath(opts = {}) {
  return resolveSceneLedgerPath(opts);
}

function readLedgerFromDisk(filePath) {
  try {
    if (hasSymlinkSegment(path.parse(filePath).root, filePath)) return emptyLedger();
    const st = assertNotSymlinkSync(filePath, 'scene ledger');
    if (!st || !st.isFile()) return emptyLedger();
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const windows = Array.isArray(parsed?.windows)
      ? parsed.windows.map(normalizeEntry).filter(Boolean).slice(-MAX_LEDGER_ENTRIES)
      : [];
    return { schemaVersion: SCHEMA_VERSION, windows };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(opts, ledger) {
  if (!diskLedgerEnabled(opts)) {
    TEST_LEDGER.set(memoryKey(opts), ledger);
    return;
  }
  const filePath = safeLedgerPath(opts);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (hasSymlinkSegment(path.parse(dir).root, dir)) throw new Error(`Refusing symbolic link segment in scene ledger directory: ${dir}`);
  assertNotSymlinkSync(dir, 'scene ledger directory');
  assertNotSymlinkSync(filePath, 'scene ledger');
  writeFileAtomicSync(filePath, JSON.stringify(ledger, null, 2) + '\n', { mode: 0o600 });
}

export function resolveSceneLedgerPath({ sidecarDataDir, homeDir, ledgerPath } = {}) {
  if (typeof ledgerPath === 'string' && ledgerPath.trim()) return path.resolve(ledgerPath.trim());
  const baseDir = typeof sidecarDataDir === 'string' && sidecarDataDir.trim()
    ? path.resolve(sidecarDataDir.trim())
    : path.join(path.resolve(typeof homeDir === 'string' && homeDir.trim() ? homeDir : os.homedir()), '.gemini', 'antigravity', 'sidecar_data', 'obsidian-prism');
  return path.join(baseDir, 'scene-windows.json');
}

export function isManagedSceneWindowTitle(title) {
  return typeof title === 'string' && SCENE_TITLE_RE.test(title);
}

export function parseTasklistVerboseTitles(stdout) {
  const titles = new Set();
  for (const row of parseCsvRows(stdout)) {
    const title = row[row.length - 1]?.trim() || '';
    if (isManagedSceneWindowTitle(title)) titles.add(title);
  }
  return [...titles];
}

export async function discoverLiveWeSceneTitles({ execFileImpl, platform = process.platform, timeoutMs = 2500 } = {}) {
  if (platform !== 'win32' && typeof execFileImpl !== 'function') return [];
  const run = typeof execFileImpl === 'function' ? execFileImpl : execFile;
  return new Promise((resolve) => {
    try {
      run('tasklist.exe', ['/V', '/FO', 'CSV', '/NH', '/FI', 'IMAGENAME eq wallpaper64.exe'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
      }, (_error, stdout) => resolve(parseTasklistVerboseTitles(stdout)));
    } catch {
      resolve([]);
    }
  }).catch(() => []);
}

export function readSceneLedger(opts = {}) {
  if (!diskLedgerEnabled(opts)) {
    const saved = TEST_LEDGER.get(memoryKey(opts));
    return saved ? { schemaVersion: SCHEMA_VERSION, windows: saved.windows.map((entry) => ({ ...entry })) } : emptyLedger();
  }
  return readLedgerFromDisk(safeLedgerPath(opts));
}

export function recordSceneWindow(title, meta = {}, opts = {}) {
  if (!isManagedSceneWindowTitle(title)) return false;
  const ledger = readSceneLedger(opts);
  const entry = normalizeEntry({ ...meta, title, createdAt: meta.createdAt || new Date().toISOString() });
  const windows = ledger.windows.filter((item) => item.title !== title);
  windows.push(entry);
  writeLedger(opts, { schemaVersion: SCHEMA_VERSION, windows: windows.slice(-MAX_LEDGER_ENTRIES) });
  return true;
}

export function removeSceneWindow(title, opts = {}) {
  if (!isManagedSceneWindowTitle(title)) return false;
  const ledger = readSceneLedger(opts);
  const windows = ledger.windows.filter((item) => item.title !== title);
  if (windows.length === ledger.windows.length) return false;
  writeLedger(opts, { schemaVersion: SCHEMA_VERSION, windows });
  return true;
}

export async function cleanupAllSceneWindows({
  keepTitle = '', weExe = '', sidecarDataDir, homeDir, ledgerPath,
  execFileImpl, closeSceneWindowFn, discoverLiveTitlesFn, resolveWeExeFn,
  timeoutMs = 2500, discoverLive = true, enableSceneLedger = false,
} = {}) {
  const opts = { sidecarDataDir, homeDir, ledgerPath, enableSceneLedger };
  const ledger = readSceneLedger(opts);
  const canTouchHost = diskLedgerEnabled(opts);
  const live = discoverLive && canTouchHost
    ? await (typeof discoverLiveTitlesFn === 'function'
      ? discoverLiveTitlesFn({ execFileImpl, platform: process.platform, timeoutMs })
      : discoverLiveWeSceneTitles({ execFileImpl, platform: process.platform, timeoutMs }))
    : [];
  const titles = new Set(ledger.windows.map((entry) => entry.title));
  for (const title of live) if (isManagedSceneWindowTitle(title)) titles.add(title);
  const keep = isManagedSceneWindowTitle(keepTitle) ? keepTitle : '';
  const pending = [...titles].filter((title) => title !== keep);
  const closedTitles = [];
  const failedTitles = [];
  let resolvedWeExe = typeof weExe === 'string' ? weExe.trim() : '';
  if (!resolvedWeExe) resolvedWeExe = ledger.windows.find((entry) => entry.weExe)?.weExe || '';
  if (!resolvedWeExe && pending.length > 0 && canTouchHost && typeof closeSceneWindowFn !== 'function') {
    try {
      if (typeof resolveWeExeFn === 'function') {
        resolvedWeExe = String((await resolveWeExeFn()) || '').trim();
      } else if (!isTestRuntime()) {
        const envInfo = await detectWeEnvironment({ execFileImpl, skipFfmpeg: true });
        resolvedWeExe = typeof envInfo?.weExe === 'string' ? envInfo.weExe.trim() : '';
      }
    } catch {}
  }

  for (const title of pending) {
    try {
      if (typeof closeSceneWindowFn === 'function') {
        await closeSceneWindowFn(title, { timeoutMs });
      } else if (resolvedWeExe && canTouchHost) {
        await closeWithWeCommand(resolvedWeExe, title, execFileImpl, timeoutMs);
      } else {
        throw new Error('WE executable or close function is unavailable');
      }
      removeSceneWindow(title, opts);
      closedTitles.push(title);
    } catch {
      failedTitles.push(title);
    }
  }
  const remaining = new Set(failedTitles);
  if (keep && titles.has(keep)) remaining.add(keep);
  return { ok: failedTitles.length === 0, closedTitles, failedTitles, remainingTitles: [...remaining], weExe: resolvedWeExe };
}

export function cleanupLedgerSyncBestEffort({ ledgerPath, sidecarDataDir, homeDir, keepTitle = '', execFileSyncImpl } = {}) {
  const opts = { ledgerPath, sidecarDataDir, homeDir };
  if (!diskLedgerEnabled(opts)) return { closedTitles: [], failedTitles: [] };
  const ledger = readSceneLedger(opts);
  const keep = isManagedSceneWindowTitle(keepTitle) ? keepTitle : '';
  const closeSync = typeof execFileSyncImpl === 'function' ? execFileSyncImpl : execFileSync;
  const closedTitles = [];
  const failedTitles = [];
  for (const entry of ledger.windows) {
    if (entry.title === keep || !entry.weExe) continue;
    try {
      closeSync(entry.weExe, ['-control', 'closeWallpaper', '-location', entry.title], {
        windowsHide: true, timeout: 1500, stdio: 'ignore',
      });
      removeSceneWindow(entry.title, opts);
      closedTitles.push(entry.title);
    } catch {
      failedTitles.push(entry.title);
    }
  }
  return { closedTitles, failedTitles };
}
