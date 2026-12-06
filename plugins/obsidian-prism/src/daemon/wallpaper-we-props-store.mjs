// Obsidian Prism — Wallpaper Engine 场景属性唯一持久化真源、旧档只读迁移与 WE 原生配置只读借用（Tier 2 ESM）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNotSymlinkSync, writeFileAtomicSync } from './fs-atomic.mjs';
import { normalizePropertyValues } from './wallpaper-we-properties.mjs';
import { resolveWallpaperConfigPath } from '../../vendor/wallpaper/media-security.mjs';

export const WE_PROPS_STORE_FILENAME = 'obsidian-prism-we-props.json';
export const WE_PROPS_SCHEMA_VERSION = 1;
export const WORKSHOP_ID_RE = /^\d{1,20}$/;

const MAX_STORE_BYTES = 8 * 1024 * 1024;
const MAX_LEGACY_BYTES = 256 * 1024;
const MAX_WE_CONFIG_BYTES = 16 * 1024 * 1024;
const MAX_CORRUPT_BACKUPS = 2;
const WE_CONFIG_PARSE_CACHE = new Map();
const WE_CONFIG_PARSE_CACHE_LIMIT = 8;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const FORBIDDEN_KEYS = new Set([
  '__proto__', 'constructor', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const LEGACY_WRAPPER_KEYS = new Set(['workshopId', 'properties', 'updatedAt', 'schemaVersion']);
const VALID_SOURCES = new Set(['prism', 'we-imported', 'default']);

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const hasOwn = (o, k) => Boolean(o && !FORBIDDEN_KEYS.has(k) && Object.prototype.hasOwnProperty.call(o, k));

function hasSchemaProps(parsedSchema) {
  if (Array.isArray(parsedSchema)) return parsedSchema.length > 0;
  return Boolean(parsedSchema && typeof parsedSchema === 'object' && Array.isArray(parsedSchema.properties) && parsedSchema.properties.length > 0);
}

function assertWorkshopId(workshopId) {
  const idStr = String(workshopId ?? '').trim();
  if (!WORKSHOP_ID_RE.test(idStr)) {
    const err = new Error(`Invalid Steam Workshop ID: "${idStr}"`);
    err.code = 'invalid-workshop-id';
    throw err;
  }
  return idStr;
}

function sanitizePropValue(val, depth = 0) {
  if (depth > 6) return null;
  if (val === null || typeof val === 'boolean') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') return val.replace(/\0/g, '');
  if (Array.isArray(val)) return val.map((item) => sanitizePropValue(item, depth + 1));
  if (isPlainObject(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_KEYS.has(k) || v === undefined) continue;
      out[k] = sanitizePropValue(v, depth + 1);
    }
    return out;
  }
  return undefined;
}

function sanitizeValuesMap(raw, { unwrapValueObj = false } = {}) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [k, rawVal] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(k) || rawVal === undefined) continue;
    const unwrapped = unwrapValueObj && isPlainObject(rawVal) && hasOwn(rawVal, 'value') ? rawVal.value : rawVal;
    const clean = sanitizePropValue(unwrapped, 0);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

function normalizeCmpKey(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function normalizePosixPath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '').toLowerCase();
}

/** 解析唯一属性存储路径：与 obsidian-prism-wallpaper.json 同目录。 */
export function resolveWePropsStorePath({ configPath, homeDir } = {}) {
  if (typeof configPath === 'string' && configPath.trim()) {
    return path.join(path.dirname(resolveWallpaperConfigPath({ configPath })), WE_PROPS_STORE_FILENAME);
  }
  if (typeof homeDir === 'string' && homeDir.trim()) {
    return path.join(path.resolve(homeDir.trim()), '.gemini', 'config', WE_PROPS_STORE_FILENAME);
  }
  return path.join(path.dirname(resolveWallpaperConfigPath({})), WE_PROPS_STORE_FILENAME);
}

function parseCorruptSuffixRank(name, prefix, fullPath) {
  const suffix = name.slice(prefix.length);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(suffix);
  if (m) return { ts: Number(m[1]) || 0, seq: Number(m[2]) || 0, name };
  let mtime = 0;
  try { mtime = fs.lstatSync(fullPath).mtimeMs || 0; } catch {}
  return { ts: mtime, seq: 0, name };
}

function quarantineCorruptStoreSync(storePath) {
  const resolved = path.resolve(storePath);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved);
  const prefix = `${base}.corrupt.`;
  let backupPath = '';
  try {
    const st = assertNotSymlinkSync(resolved, 'we-props store');
    if (!st) return null;
    const ts = Date.now();
    backupPath = path.join(dir, `${prefix}${ts}`);
    let seq = 1;
    while (fs.existsSync(backupPath) && seq < 1000) {
      backupPath = path.join(dir, `${prefix}${ts}.${seq}`);
      seq += 1;
    }
    try {
      fs.renameSync(resolved, backupPath);
    } catch (err) {
      if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(err?.code)) {
        fs.copyFileSync(resolved, backupPath);
        try { fs.unlinkSync(resolved); } catch {}
      } else {
        throw err;
      }
    }
  } catch {
    return null;
  }

  // 自动清理更老的 .corrupt.* 备份，仅保留最新 MAX_CORRUPT_BACKUPS (2) 份
  try {
    const entries = fs.readdirSync(dir)
      .filter((name) => name.startsWith(prefix))
      .map((name) => {
        const full = path.join(dir, name);
        return { name, full, rank: parseCorruptSuffixRank(name, prefix, full) };
      })
      .sort((a, b) => (
        b.rank.ts !== a.rank.ts
          ? b.rank.ts - a.rank.ts
          : (b.rank.seq !== a.rank.seq ? b.rank.seq - a.rank.seq : b.name.localeCompare(a.name))
      ));
    for (let i = MAX_CORRUPT_BACKUPS; i < entries.length; i += 1) {
      try {
        const st = fs.lstatSync(entries[i].full);
        if (!st.isSymbolicLink() && st.isFile()) fs.unlinkSync(entries[i].full);
      } catch {}
    }
  } catch {}

  return backupPath;
}

function sanitizeStoreItems(rawItems) {
  const items = {};
  if (!isPlainObject(rawItems)) return items;
  for (const [k, rawEntry] of Object.entries(rawItems)) {
    if (FORBIDDEN_KEYS.has(k) || !WORKSHOP_ID_RE.test(k) || !isPlainObject(rawEntry)) continue;
    const source = VALID_SOURCES.has(rawEntry.source) ? rawEntry.source : 'prism';
    const values = sanitizeValuesMap(rawEntry.values);
    const updatedAt = Number.isFinite(Number(rawEntry.updatedAt)) && Number(rawEntry.updatedAt) >= 0
      ? Math.floor(Number(rawEntry.updatedAt))
      : 0;
    const entry = { values, source, updatedAt };
    if (Number.isFinite(Number(rawEntry.resetAt)) && Number(rawEntry.resetAt) > 0) {
      entry.resetAt = Math.floor(Number(rawEntry.resetAt));
    }
    items[k] = entry;
  }
  return items;
}

export function readWePropsStoreSync(opts = {}) {
  const storePath = resolveWePropsStorePath(opts);
  let st;
  try {
    st = assertNotSymlinkSync(storePath, 'we-props store');
  } catch {
    return { schemaVersion: WE_PROPS_SCHEMA_VERSION, items: {}, storePath, quarantinedPath: null };
  }
  if (!st) {
    return { schemaVersion: WE_PROPS_SCHEMA_VERSION, items: {}, storePath, quarantinedPath: null };
  }
  if (!st.isFile() || st.size > MAX_STORE_BYTES) {
    const quarantinedPath = quarantineCorruptStoreSync(storePath);
    return { schemaVersion: WE_PROPS_SCHEMA_VERSION, items: {}, storePath, quarantinedPath };
  }
  try {
    const raw = fs.readFileSync(storePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed) || parsed.schemaVersion !== WE_PROPS_SCHEMA_VERSION || !isPlainObject(parsed.items)) {
      const quarantinedPath = quarantineCorruptStoreSync(storePath);
      return { schemaVersion: WE_PROPS_SCHEMA_VERSION, items: {}, storePath, quarantinedPath };
    }
    return {
      schemaVersion: WE_PROPS_SCHEMA_VERSION,
      items: sanitizeStoreItems(parsed.items),
      storePath,
      quarantinedPath: null,
    };
  } catch {
    const quarantinedPath = quarantineCorruptStoreSync(storePath);
    return { schemaVersion: WE_PROPS_SCHEMA_VERSION, items: {}, storePath, quarantinedPath };
  }
}

export function writeWePropsStoreSync(storeObj, opts = {}) {
  const storePath = resolveWePropsStorePath(opts);
  const dir = path.dirname(storePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  assertNotSymlinkSync(dir, 'we-props store dir');
  const payload = {
    schemaVersion: WE_PROPS_SCHEMA_VERSION,
    items: sanitizeStoreItems(storeObj?.items),
  };
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  const maxBytes = Number.isInteger(opts.maxStoreBytes) && opts.maxStoreBytes > 0 ? opts.maxStoreBytes : MAX_STORE_BYTES;
  const byteLength = Buffer.byteLength(serialized, 'utf8');
  if (byteLength > maxBytes) {
    return {
      ok: false,
      code: 'store_size_limit_exceeded',
      error: `WE props store exceeds ${maxBytes} bytes limit (${byteLength} bytes)`,
      bytes: byteLength,
      maxBytes,
      storePath,
    };
  }
  writeFileAtomicSync(storePath, serialized, { mode: 0o600 });
  return { ok: true, storePath, store: payload, bytes: byteLength };
}

function collectLegacyCandidatePaths(workshopId, opts = {}) {
  const candidates = [];
  const seen = new Set();
  const pushFile = (fp) => {
    if (typeof fp !== 'string' || !fp.trim()) return;
    const key = normalizeCmpKey(fp);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(path.resolve(fp));
  };

  if (Array.isArray(opts.legacyDirs)) {
    for (const d of opts.legacyDirs) {
      if (typeof d !== 'string' || !d.trim()) continue;
      const abs = path.resolve(d.trim());
      pushFile(path.join(abs, `${workshopId}.json`));
      pushFile(path.join(abs, 'we-scene-props', `${workshopId}.json`));
    }
  }
  if (typeof opts.baseDir === 'string' && opts.baseDir.trim()) {
    pushFile(path.join(path.resolve(opts.baseDir.trim()), 'we-scene-props', `${workshopId}.json`));
  }
  if (opts.sidecarDataDir !== false && opts.sidecarDataDir !== null) {
    const sidecarDir = typeof opts.sidecarDataDir === 'string' && opts.sidecarDataDir.trim()
      ? path.resolve(opts.sidecarDataDir.trim())
      : path.join(path.resolve(opts.homeDir || os.homedir()), '.gemini', 'antigravity', 'sidecar_data', 'obsidian-prism');
    pushFile(path.join(sidecarDir, 'we-scene-props', `${workshopId}.json`));
  }
  return candidates;
}

/** 幂等只读探测旧 we-scene-props/<id>.json（绝不删除旧文件）。 */
export function readLegacyScenePropsSync(workshopId, opts = {}) {
  const idStr = String(workshopId ?? '').trim();
  if (!WORKSHOP_ID_RE.test(idStr)) return { found: false, values: null, filePath: '' };
  for (const filePath of collectLegacyCandidatePaths(idStr, opts)) {
    try {
      const st = assertNotSymlinkSync(filePath, 'legacy scene props file');
      if (!st || !st.isFile() || st.size <= 0 || st.size > MAX_LEGACY_BYTES) continue;
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '').trim());
      if (!isPlainObject(parsed)) continue;
      const keys = Object.keys(parsed);
      const payload = isPlainObject(parsed.properties) && keys.every((k) => LEGACY_WRAPPER_KEYS.has(k))
        ? parsed.properties
        : parsed;
      const clean = sanitizeValuesMap(payload);
      if (Object.keys(clean).length > 0) {
        return { found: true, values: clean, filePath };
      }
    } catch {}
  }
  return { found: false, values: null, filePath: '' };
}

function resolveWeConfigPath(weExe, opts = {}) {
  if (typeof opts.weConfigPath === 'string' && opts.weConfigPath.trim()) {
    return opts.weConfigPath.trim();
  }
  if (typeof weExe !== 'string' || !weExe.trim() || CONTROL_CHAR_RE.test(weExe)) return '';
  const trimmed = weExe.trim();
  const useWin32 = trimmed.includes('\\') || /^[a-zA-Z]:/.test(trimmed);
  return useWin32
    ? path.win32.join(path.win32.dirname(trimmed), 'config.json')
    : path.join(path.dirname(trimmed), 'config.json');
}

function extractWeMonitorOverrides(entryObj) {
  if (!isPlainObject(entryObj)) return { hasOverrides: false, overrides: {}, monitorKey: null };
  const keys = Object.keys(entryObj).filter((k) => !FORBIDDEN_KEYS.has(k));
  const monitorKeys = keys
    .map((k) => {
      const m = /^Monitor(\d+)$/i.exec(k);
      return m ? { key: k, idx: Number(m[1]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.idx - b.idx);

  if (monitorKeys.length > 0) {
    // 优先 Monitor0，否则按序号升序取首个非空监视器对象
    const m0 = monitorKeys.find((m) => m.idx === 0);
    const ordered = m0 ? [m0, ...monitorKeys.filter((m) => m !== m0)] : monitorKeys;
    for (const mon of ordered) {
      const candidate = entryObj[mon.key];
      if (!isPlainObject(candidate)) continue;
      const clean = sanitizeValuesMap(candidate, { unwrapValueObj: true });
      if (Object.keys(clean).length > 0) {
        return { hasOverrides: true, overrides: clean, monitorKey: mon.key };
      }
    }
    return { hasOverrides: false, overrides: {}, monitorKey: ordered[0].key };
  }

  const flat = sanitizeValuesMap(entryObj, { unwrapValueObj: true });
  return {
    hasOverrides: Object.keys(flat).length > 0,
    overrides: flat,
    monitorKey: Object.keys(flat).length > 0 ? 'flat' : null,
  };
}

function rankWePropertyKey(normKey, idStr, metaDir, metaFile) {
  const seg = `/431960/${idStr}`;
  const isWorkshopMatch = normKey.includes(`${seg}/`) || normKey.endsWith(seg) || normKey.startsWith(`431960/${idStr}/`);
  const endsWithFile = Boolean(metaFile) && (normKey.endsWith(`/${metaFile}`) || normKey === metaFile);
  if (isWorkshopMatch) return endsWithFile ? 4 : 3;
  if (metaDir) {
    if (metaFile && normKey === `${metaDir}/${metaFile}`) return 2;
    if (normKey === metaDir || normKey.startsWith(`${metaDir}/`)) return endsWithFile ? 2 : 1;
  }
  return 0;
}

/**
 * 严格只读读取正版 Wallpaper Engine `<weDir>/config.json` 中 `<User>.wproperties` 覆盖项。
 * 绝不写入原版 WE 的任何文件；任何路径缺失/权限/格式异常均安全降级返回 found:false。
 */
export function readWeNativeOverrides(weExe, workshopId, projectMeta = {}, opts = {}) {
  const empty = { found: false, hasOverrides: false, overrides: null, monitorKey: null, matchedKey: '' };
  const idStr = String(workshopId ?? '').trim();
  if (!WORKSHOP_ID_RE.test(idStr)) return empty;

  const weConfigPath = resolveWeConfigPath(weExe, opts);
  if (!weConfigPath || CONTROL_CHAR_RE.test(weConfigPath)) return empty;

  let rawText = '';
  let cachedConfig = null;
  let configStat = null;
  try {
    if (typeof opts.readFileSync === 'function') {
      rawText = String(opts.readFileSync(weConfigPath, 'utf8') ?? '');
      if (!rawText || Buffer.byteLength(rawText, 'utf8') > MAX_WE_CONFIG_BYTES) return empty;
    } else {
      configStat = fs.lstatSync(weConfigPath);
      if (configStat.isSymbolicLink() || !configStat.isFile() || configStat.size <= 0 || configStat.size > MAX_WE_CONFIG_BYTES) return empty;
      const cacheKey = path.resolve(weConfigPath);
      const cacheEntry = WE_CONFIG_PARSE_CACHE.get(cacheKey) || null;
      cachedConfig = cacheEntry?.mtimeMs === configStat.mtimeMs && cacheEntry.size === configStat.size ? cacheEntry : null;
      if (cachedConfig) {
        WE_CONFIG_PARSE_CACHE.delete(cacheKey);
        WE_CONFIG_PARSE_CACHE.set(cacheKey, cachedConfig);
      } else {
        rawText = fs.readFileSync(weConfigPath, 'utf8');
      }
    }
  } catch {
    return empty;
  }

  let parsed = cachedConfig?.parsed || null;
  if (!parsed) {
    try {
      parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
    } catch {
      return empty;
    }
    if (typeof opts.readFileSync !== 'function') {
      if (configStat?.isFile() && !configStat.isSymbolicLink() && configStat.size > 0 && configStat.size <= MAX_WE_CONFIG_BYTES) {
        const cacheKey = path.resolve(weConfigPath);
        WE_CONFIG_PARSE_CACHE.delete(cacheKey);
        WE_CONFIG_PARSE_CACHE.set(cacheKey, { mtimeMs: configStat.mtimeMs, size: configStat.size, parsed });
        while (WE_CONFIG_PARSE_CACHE.size > WE_CONFIG_PARSE_CACHE_LIMIT) {
          WE_CONFIG_PARSE_CACHE.delete(WE_CONFIG_PARSE_CACHE.keys().next().value);
        }
      }
    }
  }
  if (!isPlainObject(parsed)) return empty;

  const preferredUser = String(opts.username || process.env.USERNAME || process.env.USER || '').trim().toLowerCase();
  const userEntries = [];
  for (const [k, v] of Object.entries(parsed)) {
    if (!k || k.startsWith('?') || FORBIDDEN_KEYS.has(k) || !isPlainObject(v) || !isPlainObject(v.wproperties)) continue;
    userEntries.push({ user: k, wproperties: v.wproperties, priority: preferredUser && k.toLowerCase() === preferredUser ? 0 : 1 });
  }
  userEntries.sort((a, b) => a.priority - b.priority);

  const metaDir = typeof projectMeta?.projectDir === 'string' && projectMeta.projectDir.trim()
    ? normalizePosixPath(projectMeta.projectDir)
    : '';
  const metaFile = typeof projectMeta?.file === 'string' && projectMeta.file.trim()
    ? normalizePosixPath(projectMeta.file).replace(/^\/+/, '')
    : '';

  const parsedSchema = opts.parsedSchema || projectMeta?.parsedSchema || null;

  for (const { wproperties } of userEntries) {
    let best = null;
    for (const [rawKey, val] of Object.entries(wproperties)) {
      if (FORBIDDEN_KEYS.has(rawKey) || !isPlainObject(val)) continue;
      const norm = normalizePosixPath(rawKey);
      const rank = rankWePropertyKey(norm, idStr, metaDir, metaFile);
      if (rank <= 0) continue;
      if (!best || rank > best.rank) {
        best = { rank, matchedKey: rawKey, val };
      }
    }
    if (best) {
      const extracted = extractWeMonitorOverrides(best.val);
      const result = {
        found: true,
        hasOverrides: extracted.hasOverrides,
        overrides: extracted.overrides,
        monitorKey: extracted.monitorKey,
        matchedKey: best.matchedKey,
      };
      if (hasSchemaProps(parsedSchema)) {
        result.normalizedValues = normalizePropertyValues(parsedSchema, extracted.overrides);
      }
      return result;
    }
  }

  return empty;
}

export function clearWeConfigParseCache() {
  WE_CONFIG_PARSE_CACHE.clear();
}

export function loadScenePropsEntry(workshopId, opts = {}) {
  const idStr = assertWorkshopId(workshopId);
  const parsedSchema = opts.parsedSchema || null;
  const schemaReady = hasSchemaProps(parsedSchema);
  const weNative = (opts.weExe || opts.weConfigPath)
    ? readWeNativeOverrides(opts.weExe, idStr, opts.projectMeta, { ...opts, parsedSchema })
    : { found: false, hasOverrides: false, overrides: null, monitorKey: null, matchedKey: '' };
  const hasWeNativeOverrides = Boolean(weNative.hasOverrides);
  const weNativeMonitor = weNative.monitorKey || null;

  const storeRes = readWePropsStoreSync(opts);
  if (hasOwn(storeRes.items, idStr)) {
    const entry = storeRes.items[idStr];
    const source = VALID_SOURCES.has(entry.source) ? entry.source : 'prism';
    const saved = source === 'default' ? {} : sanitizeValuesMap(entry.values);
    const values = schemaReady
      ? normalizePropertyValues(parsedSchema, source === 'default' ? (parsedSchema.defaults || {}) : saved)
      : { ...saved };
    return {
      ok: true,
      workshopId: idStr,
      values,
      saved,
      source,
      explicitReset: Boolean(entry.resetAt),
      resetKeys: Array.isArray(entry.resetKeys) ? entry.resetKeys : [],
      hasWeNativeOverrides,
      weNativeOverrides: weNative.hasOverrides ? weNative.overrides : null,
      weNativeMonitor,
      updatedAt: entry.updatedAt || 0,
      migrated: false,
      importedFromWe: false,
      storePath: storeRes.storePath,
      quarantinedPath: storeRes.quarantinedPath,
    };
  }

  // 1) 幂等只读迁移旧 we-scene-props/<id>.json（绝不删除旧档）
  const legacy = readLegacyScenePropsSync(idStr, opts);
  if (legacy.found) {
    const normalized = schemaReady ? normalizePropertyValues(parsedSchema, legacy.values) : { ...legacy.values };
    const now = Date.now();
    storeRes.items[idStr] = { values: normalized, source: 'prism', updatedAt: now };
    writeWePropsStoreSync(storeRes, opts);
    return {
      ok: true,
      workshopId: idStr,
      values: normalized,
      saved: normalized,
      source: 'prism',
      explicitReset: false,
      resetKeys: [],
      hasWeNativeOverrides,
      weNativeOverrides: weNative.hasOverrides ? weNative.overrides : null,
      weNativeMonitor,
      updatedAt: now,
      migrated: true,
      migratedFrom: legacy.filePath,
      importedFromWe: false,
      storePath: storeRes.storePath,
      quarantinedPath: storeRes.quarantinedPath,
    };
  }

  // 2) 若仍无记录且正版 WE 存在本机覆盖项 -> 只读借用并持久化为 we-imported
  if (hasWeNativeOverrides) {
    const normalized = schemaReady ? normalizePropertyValues(parsedSchema, weNative.overrides) : { ...weNative.overrides };
    const now = Date.now();
    if (opts.persistImport !== false) {
      storeRes.items[idStr] = { values: normalized, source: 'we-imported', updatedAt: now };
      writeWePropsStoreSync(storeRes, opts);
    }
    return {
      ok: true,
      workshopId: idStr,
      values: normalized,
      saved: normalized,
      source: 'we-imported',
      explicitReset: false,
      resetKeys: [],
      hasWeNativeOverrides: true,
      weNativeOverrides: weNative.overrides || null,
      weNativeMonitor,
      updatedAt: now,
      migrated: false,
      importedFromWe: true,
      storePath: storeRes.storePath,
      quarantinedPath: storeRes.quarantinedPath,
    };
  }

  // 3) 回退 project.json 出厂默认
  const defaults = schemaReady ? normalizePropertyValues(parsedSchema, parsedSchema.defaults || {}) : {};
  return {
    ok: true,
    workshopId: idStr,
    values: defaults,
    saved: {},
    source: 'default',
    explicitReset: false,
    hasWeNativeOverrides: false,
    weNativeMonitor,
    updatedAt: 0,
    migrated: false,
    importedFromWe: false,
    storePath: storeRes.storePath,
    quarantinedPath: storeRes.quarantinedPath,
  };
}

export function saveScenePropsEntry(workshopId, rawValues = {}, opts = {}) {
  const idStr = assertWorkshopId(workshopId);
  const parsedSchema = opts.parsedSchema || null;
  const schemaReady = hasSchemaProps(parsedSchema);
  const source = VALID_SOURCES.has(opts.source) ? opts.source : 'prism';
  const clean = sanitizeValuesMap(rawValues);
  const normalized = schemaReady ? normalizePropertyValues(parsedSchema, clean) : clean;
  const storeRes = readWePropsStoreSync(opts);
  const now = Date.now();
  storeRes.items[idStr] = { values: normalized, source, updatedAt: now };
  const writeRes = writeWePropsStoreSync(storeRes, opts);
  if (!writeRes.ok) return writeRes;
  const weNative = (opts.weExe || opts.weConfigPath)
    ? readWeNativeOverrides(opts.weExe, idStr, opts.projectMeta, { ...opts, parsedSchema })
    : { hasOverrides: false, overrides: null, monitorKey: null };
  return {
    ok: true,
    workshopId: idStr,
    values: normalized,
    saved: normalized,
    source,
    explicitReset: false,
    resetKeys: [],
    hasWeNativeOverrides: Boolean(weNative.hasOverrides),
    weNativeOverrides: weNative.hasOverrides ? weNative.overrides : null,
    weNativeMonitor: weNative.monitorKey || null,
    updatedAt: now,
    storePath: storeRes.storePath,
  };
}

export function syncFromWeNative(workshopId, opts = {}) {
  const idStr = assertWorkshopId(workshopId);
  const parsedSchema = opts.parsedSchema || null;
  const schemaReady = hasSchemaProps(parsedSchema);
  const weNative = readWeNativeOverrides(opts.weExe, idStr, opts.projectMeta, { ...opts, parsedSchema });
  if (!weNative.hasOverrides) {
    return {
      ok: false,
      code: 'we-native-overrides-not-found',
      error: 'No native Wallpaper Engine overrides found for this wallpaper',
      workshopId: idStr,
      hasWeNativeOverrides: false,
      weNativeMonitor: weNative.monitorKey || null,
    };
  }
  const normalized = schemaReady ? normalizePropertyValues(parsedSchema, weNative.overrides) : { ...weNative.overrides };
  const storeRes = readWePropsStoreSync(opts);
  const now = Date.now();
  storeRes.items[idStr] = { values: normalized, source: 'we-imported', updatedAt: now };
  const writeRes = writeWePropsStoreSync(storeRes, opts);
  if (!writeRes.ok) return writeRes;
  return {
    ok: true,
    workshopId: idStr,
    values: normalized,
    saved: normalized,
    source: 'we-imported',
    explicitReset: false,
    resetKeys: [],
    hasWeNativeOverrides: true,
    weNativeOverrides: weNative.overrides || null,
    weNativeMonitor: weNative.monitorKey || null,
    matchedKey: weNative.matchedKey,
    updatedAt: now,
    storePath: storeRes.storePath,
  };
}

export function resetScenePropsEntry(workshopId, opts = {}) {
  const idStr = assertWorkshopId(workshopId);
  const parsedSchema = opts.parsedSchema || null;
  const schemaReady = hasSchemaProps(parsedSchema);
  const defaults = schemaReady ? normalizePropertyValues(parsedSchema, parsedSchema.defaults || {}) : {};
  const storeRes = readWePropsStoreSync(opts);
  const prevEntry = hasOwn(storeRes.items, idStr) ? storeRes.items[idStr] : null;
  const weNative = (opts.weExe || opts.weConfigPath)
    ? readWeNativeOverrides(opts.weExe, idStr, opts.projectMeta, { ...opts, parsedSchema })
    : { hasOverrides: false, overrides: null, monitorKey: null };
  const resetKeySet = new Set();
  for (const srcObj of [prevEntry?.values, prevEntry?.resetKeys, weNative.overrides]) {
    if (Array.isArray(srcObj)) {
      for (const k of srcObj) if (typeof k === 'string' && k && !FORBIDDEN_KEYS.has(k)) resetKeySet.add(k);
    } else if (isPlainObject(srcObj)) {
      for (const k of Object.keys(srcObj)) if (k && !FORBIDDEN_KEYS.has(k)) resetKeySet.add(k);
    }
  }
  const resetKeys = [...resetKeySet];
  const now = Date.now();
  storeRes.items[idStr] = { values: {}, source: 'default', updatedAt: now, resetAt: now, resetKeys };
  const writeRes = writeWePropsStoreSync(storeRes, opts);
  if (!writeRes.ok) return writeRes;
  return {
    ok: true,
    workshopId: idStr,
    values: defaults,
    saved: {},
    source: 'default',
    explicitReset: true,
    resetKeys,
    hasWeNativeOverrides: Boolean(weNative.hasOverrides),
    weNativeOverrides: weNative.hasOverrides ? weNative.overrides : null,
    weNativeMonitor: weNative.monitorKey || null,
    updatedAt: now,
    storePath: storeRes.storePath,
  };
}

export function createWePropsStore(baseOpts = {}) {
  const merge = (extra = {}) => ({ ...baseOpts, ...extra });
  return {
    resolvePath: (extra) => resolveWePropsStorePath(merge(extra)),
    readStore: (extra) => readWePropsStoreSync(merge(extra)),
    writeStore: (storeObj, extra) => writeWePropsStoreSync(storeObj, merge(extra)),
    readLegacy: (workshopId, extra) => readLegacyScenePropsSync(workshopId, merge(extra)),
    readWeNativeOverrides: (weExe, workshopId, projectMeta, extra) =>
      readWeNativeOverrides(weExe, workshopId, projectMeta, merge(extra)),
    load: (workshopId, extra) => loadScenePropsEntry(workshopId, merge(extra)),
    save: (workshopId, rawValues, extra) => saveScenePropsEntry(workshopId, rawValues, merge(extra)),
    syncFromWeNative: (workshopId, extra) => syncFromWeNative(workshopId, merge(extra)),
    reset: (workshopId, extra) => resetScenePropsEntry(workshopId, merge(extra)),
  };
}
