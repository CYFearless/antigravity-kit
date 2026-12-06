// Ch25 输入框草稿磁盘存储（原子读-合并-写、符号链接拒绝、原型污染过滤、容量淘汰）
// 仅依赖 node:* 与 ../utils/fs-safe.cjs（零外部依赖、零环依赖）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const fsSafe = require('../utils/fs-safe.cjs');

export const DRAFTS_STORE_FILENAME = 'obsidian-prism-drafts.json';
export const DRAFTS_MAX_CHARS = 32768;
export const DRAFTS_MAX_ENTRIES = 80;
export const DRAFTS_MAX_FILE_BYTES = 1048576;
export const DRAFTS_SCHEMA_VERSION = 1;
export const DRAFTS_FORBIDDEN_KEYS = Object.freeze([
  '__proto__', 'constructor', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);
const FORBIDDEN_SET = new Set(DRAFTS_FORBIDDEN_KEYS);
const SCOPE_RE = /^[A-Za-z0-9._:@+%\/-]{1,256}$/;

export function resolveComposerDraftsStorePath() {
  return path.join(os.homedir(), '.gemini', 'config', DRAFTS_STORE_FILENAME);
}

export function normalizeScopeKey(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > 256 || /[\u0000\r\n]/.test(s) || !SCOPE_RE.test(s)) return '';
  return s;
}

export function normalizeDraftText(raw) {
  return String(raw == null ? '' : raw).replace(/\u0000/g, '').slice(0, DRAFTS_MAX_CHARS);
}

function emptyRecord() {
  return Object.create(null);
}

function safeEntries(obj) {
  const out = emptyRecord();
  if (!obj || typeof obj !== 'object') return out;
  for (const [key, value] of Object.entries(obj)) {
    if (FORBIDDEN_SET.has(key)) continue;
    const sk = normalizeScopeKey(key);
    if (!sk || !value || typeof value !== 'object') continue;
    const text = normalizeDraftText(value.text);
    if (!text) continue;
    const updatedAt = Number.isFinite(value.updatedAt) ? Number(value.updatedAt) : Date.now();
    out[sk] = { text, updatedAt };
  }
  return out;
}

function rejectUnsafeDir(dir) {
  let st;
  try {
    st = fs.lstatSync(dir);
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`Refusing symbolic link or non-directory drafts parent: ${dir}`);
  }
  return true;
}

function serializeEntries(entries) {
  const ordered = {};
  for (const key of Object.keys(entries).sort()) {
    ordered[key] = { text: entries[key].text, updatedAt: entries[key].updatedAt };
  }
  return JSON.stringify({ version: DRAFTS_SCHEMA_VERSION, entries: ordered });
}

function assertSafeExistingRegularNoSizeCap(filePath) {
  let st;
  try {
    st = fs.lstatSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Refusing symbolic link or non-regular drafts file: ${filePath}`);
  }
  fsSafe.assertSafeRegularFileSync(filePath, Number.MAX_SAFE_INTEGER);
  return true;
}

export function purgeComposerDraftsFileSync(options = {}) {
  const custom = options.filePath || options.storePath;
  const target = typeof custom === 'string' && custom.trim()
    ? path.resolve(custom.trim())
    : resolveComposerDraftsStorePath();
  const dir = path.dirname(target);
  let st;
  try {
    st = fs.lstatSync(target);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      rejectUnsafeDir(dir);
      return { ok: true, existed: false, deleted: false };
    }
    throw err;
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(`Refusing symbolic link or non-regular drafts file: ${target}`);
  }
  rejectUnsafeDir(dir);
  fs.unlinkSync(target);
  return { ok: true, existed: true, deleted: true };
}

export class ComposerDraftsStore {
  constructor(options = {}) {
    const custom = options.filePath || options.storePath;
    this.filePath = typeof custom === 'string' && custom.trim()
      ? path.resolve(custom.trim())
      : resolveComposerDraftsStorePath();
    this.entries = emptyRecord();
  }

  _readDisk() {
    const dir = path.dirname(this.filePath);
    let st;
    try {
      st = fs.lstatSync(this.filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        rejectUnsafeDir(dir);
        return { version: DRAFTS_SCHEMA_VERSION, entries: emptyRecord() };
      }
      throw err;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Refusing symbolic link or non-regular drafts file: ${this.filePath}`);
    }
    rejectUnsafeDir(dir);
    if (st.size > DRAFTS_MAX_FILE_BYTES) {
      return { version: DRAFTS_SCHEMA_VERSION, entries: emptyRecord() };
    }
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      return { version: DRAFTS_SCHEMA_VERSION, entries: emptyRecord() };
    }
    return { version: DRAFTS_SCHEMA_VERSION, entries: safeEntries(parsed && parsed.entries) };
  }

  _enforceLimits(entries, keepKey) {
    const keys = Object.keys(entries);
    let ordered = keys
      .filter((k) => k !== keepKey)
      .sort((a, b) => (entries[a].updatedAt || 0) - (entries[b].updatedAt || 0) || (a < b ? -1 : 1));
    if (keepKey && Object.prototype.hasOwnProperty.call(entries, keepKey)) ordered.push(keepKey);
    while (ordered.length > DRAFTS_MAX_ENTRIES) {
      const oldest = ordered.shift();
      delete entries[oldest];
    }
    let json = serializeEntries(entries);
    while (Buffer.byteLength(json, 'utf8') > DRAFTS_MAX_FILE_BYTES && ordered.length > 1) {
      const oldest = ordered.shift();
      delete entries[oldest];
      json = serializeEntries(entries);
    }
    return json;
  }

  _commit(entries, keepKey) {
    const json = this._enforceLimits(entries, keepKey);
    rejectUnsafeDir(path.dirname(this.filePath));
    assertSafeExistingRegularNoSizeCap(this.filePath);
    fsSafe.writeFileAtomicNoSymlinkSync(this.filePath, json, {
      mkdir: true,
      mode: 0o600,
      maxBytes: DRAFTS_MAX_FILE_BYTES,
      checkExistingRegular: false,
    });
    this.entries = entries;
    return { version: DRAFTS_SCHEMA_VERSION, entries, json };
  }

  load(scopeKey) {
    const sk = normalizeScopeKey(scopeKey);
    if (!sk) return { ok: false, error: 'invalid_scope_key', text: '', found: false };
    const disk = this._readDisk();
    this.entries = disk.entries;
    const hit = Object.prototype.hasOwnProperty.call(disk.entries, sk) ? disk.entries[sk] : null;
    return { ok: true, scopeKey: sk, text: hit ? hit.text : '', updatedAt: hit ? hit.updatedAt : 0, found: Boolean(hit) };
  }

  upsert(scopeKey, text, updatedAt) {
    const sk = normalizeScopeKey(scopeKey);
    if (!sk) return { ok: false, error: 'invalid_scope_key' };
    const disk = this._readDisk();
    const entries = disk.entries;
    const clean = normalizeDraftText(text);
    if (!clean) {
      if (Object.prototype.hasOwnProperty.call(entries, sk)) delete entries[sk];
      const committed = this._commit(entries, sk);
      return { ok: true, scopeKey: sk, deleted: true, count: Object.keys(committed.entries).length };
    }
    const ts = Number.isFinite(updatedAt) ? Number(updatedAt) : Date.now();
    entries[sk] = { text: clean, updatedAt: ts };
    const committed = this._commit(entries, sk);
    return { ok: true, scopeKey: sk, deleted: false, updatedAt: ts, count: Object.keys(committed.entries).length };
  }

  delete(scopeKey) {
    const sk = normalizeScopeKey(scopeKey);
    if (!sk) return { ok: false, error: 'invalid_scope_key' };
    const disk = this._readDisk();
    const existed = Object.prototype.hasOwnProperty.call(disk.entries, sk);
    if (existed) delete disk.entries[sk];
    if (existed) this._commit(disk.entries, '');
    else this.entries = disk.entries;
    return { ok: true, scopeKey: sk, deleted: existed };
  }

  clear() {
    this._readDisk();
    const committed = this._commit(emptyRecord(), '');
    return { ok: true, count: Object.keys(committed.entries).length };
  }

  purgeDraftsSync() {
    const res = purgeComposerDraftsFileSync({ filePath: this.filePath });
    this.entries = emptyRecord();
    return res;
  }

  getStats() {
    const keys = Object.keys(this.entries);
    return { filePath: this.filePath, count: keys.length, scopeKeys: keys };
  }
}

export function createComposerDraftsStore(options = {}) {
  return new ComposerDraftsStore(options);
}
