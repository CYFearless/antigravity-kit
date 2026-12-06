// Independent network proxy SSOT store (~/.gemini/config/obsidian-prism-proxy.json).
// One-time atomic migration from legacy obsidian-prism-thought.json; never writes back to thought config.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNotSymlinkSync, writeFileAtomicSync } from './fs-atomic.mjs';
import { withCrossProcessConfigLock } from './llm-legacy-sync.mjs';
import { maskDockProxyUrl, parseProxyUrl, validateProxyUrl } from '../../sidecars/daemon/proxy-fetch-transport.mjs';

export const NETWORK_PROXY_FILENAME = 'obsidian-prism-proxy.json';
export const LEGACY_THOUGHT_FILENAME = 'obsidian-prism-thought.json';
export const DEFAULT_NETWORK_PROXY = Object.freeze({ version: 1, proxyMode: 'auto', customProxyUrl: '' });

const MAX_PROXY_CONFIG_BYTES = 1024 * 1024;
const VALID_PROXY_MODES = new Set(['auto', 'custom', 'direct']);
const MASKED_CRED_SENTINEL = '\u2022\u2022\u2022\u2022';

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const nonEmptyPath = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

export function resolveNetworkProxyPaths({ configDir, legacyConfigDir, proxyConfigFile, thoughtConfigFile } = {}) {
  const defaultConfigDir = path.join(os.homedir(), '.gemini', 'config');
  const explicitProxy = nonEmptyPath(proxyConfigFile);
  const explicitThought = nonEmptyPath(thoughtConfigFile);
  let proxyFile;
  if (explicitProxy) {
    proxyFile = path.resolve(explicitProxy);
  } else if (explicitThought) {
    proxyFile = path.join(path.dirname(path.resolve(explicitThought)), NETWORK_PROXY_FILENAME);
  } else {
    const dir = path.resolve(nonEmptyPath(legacyConfigDir) || nonEmptyPath(configDir) || defaultConfigDir);
    proxyFile = path.join(dir, NETWORK_PROXY_FILENAME);
  }
  const thoughtFile = explicitThought
    ? path.resolve(explicitThought)
    : path.join(path.dirname(proxyFile), LEGACY_THOUGHT_FILENAME);
  return { proxyFile, thoughtFile };
}

function readJsonFileSync(filePath, label) {
  const st = assertNotSymlinkSync(filePath, label);
  if (!st) return { exists: false, ok: true, rawObj: null };
  if (!st.isFile() || st.size > MAX_PROXY_CONFIG_BYTES) return { exists: true, ok: false, rawObj: null };
  const rawText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  if (!rawText.trim()) return { exists: true, ok: true, rawObj: {} };
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { exists: true, ok: false, rawObj: null };
  }
  if (!isPlainObject(parsed)) return { exists: true, ok: false, rawObj: null };
  return { exists: true, ok: true, rawObj: parsed };
}

function normalizeProxyRecord(rawObj, { isLegacy = false } = {}) {
  const rawCustom = typeof rawObj.customProxyUrl === 'string' && rawObj.customProxyUrl.trim()
    ? rawObj.customProxyUrl.trim()
    : isLegacy && typeof rawObj.thoughtProxyUrl === 'string' && rawObj.thoughtProxyUrl.trim()
      ? rawObj.thoughtProxyUrl.trim()
      : '';
  let proxyMode;
  if (isLegacy && (rawObj.proxyMode === 'direct' || rawObj.thoughtProxyEnabled === false)) {
    proxyMode = 'direct';
  } else if (VALID_PROXY_MODES.has(rawObj.proxyMode)) {
    proxyMode = rawObj.proxyMode;
  } else if (isLegacy && rawCustom) {
    proxyMode = 'custom';
  } else {
    proxyMode = 'auto';
  }
  const parsedProxy = rawCustom ? parseProxyUrl(rawCustom) : null;
  const maskedProxyUrl = rawCustom ? maskDockProxyUrl(rawCustom) : '';
  const hasProxyCredentials = Boolean(parsedProxy && (parsedProxy.username || parsedProxy.password));
  return { proxyMode, customProxyUrl: rawCustom, maskedProxyUrl, hasProxyCredentials };
}

function hasLegacyProxySettings(rawObj) {
  if (!isPlainObject(rawObj)) return false;
  if (rawObj.proxyMode === 'custom' || rawObj.proxyMode === 'direct') return true;
  if (rawObj.thoughtProxyEnabled === false) return true;
  if (typeof rawObj.customProxyUrl === 'string' && rawObj.customProxyUrl.trim()) return true;
  if (typeof rawObj.thoughtProxyUrl === 'string' && rawObj.thoughtProxyUrl.trim()) return true;
  return false;
}

function migrateLegacyProxyToDiskSync(proxyFile, doc) {
  let migrated = false;
  try {
    const lockTarget = path.join(path.dirname(proxyFile), 'llm-profiles.json');
    withCrossProcessConfigLock(lockTarget, () => {
      if (fs.existsSync(proxyFile)) return;
      assertNotSymlinkSync(proxyFile, NETWORK_PROXY_FILENAME);
      fs.mkdirSync(path.dirname(proxyFile), { recursive: true, mode: 0o700 });
      writeFileAtomicSync(proxyFile, JSON.stringify(doc, null, 2) + '\n', { mode: 0o600 });
      migrated = true;
    });
  } catch {}
  return migrated;
}

export function readProxySnapshotSync(opts = {}) {
  const { proxyFile, thoughtFile } = resolveNetworkProxyPaths(opts);
  const primary = readJsonFileSync(proxyFile, NETWORK_PROXY_FILENAME);
  if (primary.exists) {
    if (!primary.ok) {
      return {
        ok: false,
        exists: true,
        source: 'proxy',
        proxyFile,
        thoughtFile,
        proxyMode: 'auto',
        customProxyUrl: '',
        maskedProxyUrl: '',
        hasProxyCredentials: false,
      };
    }
    const norm = normalizeProxyRecord(primary.rawObj, { isLegacy: false });
    return { ok: true, exists: true, source: 'proxy', proxyFile, thoughtFile, ...norm };
  }

  let legacy = { exists: false, ok: true, rawObj: null };
  try {
    legacy = readJsonFileSync(thoughtFile, LEGACY_THOUGHT_FILENAME);
  } catch {
    legacy = { exists: false, ok: false, rawObj: null };
  }

  if (legacy.exists && legacy.ok && hasLegacyProxySettings(legacy.rawObj)) {
    const norm = normalizeProxyRecord(legacy.rawObj, { isLegacy: true });
    let migrated = false;
    if (opts.migrate !== false) {
      migrated = migrateLegacyProxyToDiskSync(proxyFile, {
        version: 1,
        proxyMode: norm.proxyMode,
        customProxyUrl: norm.customProxyUrl,
      });
    }
    return {
      ok: true,
      exists: false,
      migrated,
      source: 'thought-legacy',
      proxyFile,
      thoughtFile,
      ...norm,
    };
  }

  return {
    ok: true,
    exists: false,
    migrated: false,
    source: 'default',
    proxyFile,
    thoughtFile,
    proxyMode: DEFAULT_NETWORK_PROXY.proxyMode,
    customProxyUrl: DEFAULT_NETWORK_PROXY.customProxyUrl,
    maskedProxyUrl: '',
    hasProxyCredentials: false,
  };
}

async function readSafeJsonFileAsync(filePath, readFileFn = null) {
  let existed = false;
  try {
    if (typeof readFileFn === 'function') {
      const raw = await readFileFn(filePath, 'utf8');
      if (!raw) return { exists: false, data: null };
      existed = true;
      const parsed = JSON.parse(String(raw).replace(/^\uFEFF/, ''));
      return { exists: true, data: isPlainObject(parsed) ? parsed : null };
    }
    let st;
    try {
      st = await fs.promises.lstat(filePath);
    } catch (err) {
      if (err?.code === 'ENOENT') return { exists: false, data: null };
      return { exists: true, data: null };
    }
    existed = true;
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size > MAX_PROXY_CONFIG_BYTES) {
      return { exists: true, data: null };
    }
    const raw = await fs.promises.readFile(filePath, 'utf8');
    if (!raw.trim()) return { exists: true, data: {} };
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return { exists: true, data: isPlainObject(parsed) ? parsed : null };
  } catch {
    return { exists: existed, data: null };
  }
}

export async function readNetworkProxyForFetchAsync({
  proxyConfigFile,
  thoughtConfigFile,
  resolvedProxyFile,
  resolvedThoughtFile,
  configDir,
  legacyConfigDir,
  readFileFn = null,
} = {}) {
  const paths = resolvedProxyFile && resolvedThoughtFile
    ? { proxyFile: resolvedProxyFile, thoughtFile: resolvedThoughtFile }
    : resolveNetworkProxyPaths({ configDir, legacyConfigDir, proxyConfigFile, thoughtConfigFile });

  const hasCustomReadFn = typeof readFileFn === 'function';
  const hasExplicitProxy = Boolean(nonEmptyPath(proxyConfigFile));
  const hasExplicitThought = Boolean(nonEmptyPath(thoughtConfigFile));

  if (hasCustomReadFn) {
    const targetFile = hasExplicitProxy && !hasExplicitThought ? paths.proxyFile : paths.thoughtFile;
    return (await readSafeJsonFileAsync(targetFile, readFileFn)).data;
  }

  const proxyRes = await readSafeJsonFileAsync(paths.proxyFile);
  if (proxyRes.exists) return proxyRes.data;

  const thoughtRes = await readSafeJsonFileAsync(paths.thoughtFile);
  if (!thoughtRes.data) return null;

  if (!hasExplicitThought && hasLegacyProxySettings(thoughtRes.data)) {
    const norm = normalizeProxyRecord(thoughtRes.data, { isLegacy: true });
    migrateLegacyProxyToDiskSync(paths.proxyFile, {
      version: 1,
      proxyMode: norm.proxyMode,
      customProxyUrl: norm.customProxyUrl,
    });
  }
  return thoughtRes.data;
}

export function saveNetworkProxySync(payload = {}, opts = {}) {
  const { proxyFile, thoughtFile } = resolveNetworkProxyPaths(opts);
  const lockTarget = path.join(path.dirname(proxyFile), 'llm-profiles.json');
  const primaryLock = nonEmptyPath(opts.configDir)
    ? path.join(path.resolve(opts.configDir), 'llm-profiles.json')
    : lockTarget;

  const saveLocked = () => {
    const cur = readProxySnapshotSync({
      ...opts,
      proxyConfigFile: proxyFile,
      thoughtConfigFile: thoughtFile,
      migrate: false,
    });
    if (!cur.ok) {
      return {
        ok: false,
        code: 'invalid_proxy_config',
        error: 'Existing obsidian-prism-proxy.json is malformed; proxy settings cannot be patched safely',
        proxyMode: 'auto',
        customProxyUrl: '',
        hasProxyCredentials: false,
        proxyFile,
      };
    }

    let nextCustomProxyUrl = cur.customProxyUrl;
    if (payload && payload.customProxyUrl !== undefined) {
      const rawInputProxy = typeof payload.customProxyUrl === 'string' ? payload.customProxyUrl : '';
      if (/[\r\n\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawInputProxy)) {
        return {
          ok: false,
          code: 'invalid_proxy_url',
          error: 'Invalid proxy URL (control characters or newlines are not allowed)',
          proxyMode: cur.proxyMode,
          customProxyUrl: cur.maskedProxyUrl,
          hasProxyCredentials: cur.hasProxyCredentials,
          proxyFile,
        };
      }
      const trimmed = rawInputProxy.trim();
      if (!trimmed) {
        nextCustomProxyUrl = '';
      } else if (trimmed.includes(MASKED_CRED_SENTINEL)) {
        if (cur.customProxyUrl && maskDockProxyUrl(cur.customProxyUrl) === trimmed) {
          nextCustomProxyUrl = cur.customProxyUrl;
        } else {
          return {
            ok: false,
            code: 'invalid_proxy_url',
            error: 'Invalid proxy URL',
            proxyMode: cur.proxyMode,
            customProxyUrl: cur.maskedProxyUrl,
            hasProxyCredentials: cur.hasProxyCredentials,
            proxyFile,
          };
        }
      } else {
        const checked = validateProxyUrl(rawInputProxy);
        if (!checked.ok) {
          return {
            ok: false,
            code: 'invalid_proxy_url',
            error: checked.error || 'Invalid proxy URL',
            proxyMode: cur.proxyMode,
            customProxyUrl: cur.maskedProxyUrl,
            hasProxyCredentials: cur.hasProxyCredentials,
            proxyFile,
          };
        }
        nextCustomProxyUrl = trimmed;
      }
    }

    const nextProxyMode = payload && payload.proxyMode !== undefined
      ? (VALID_PROXY_MODES.has(payload.proxyMode) ? payload.proxyMode : cur.proxyMode)
      : payload && payload.customProxyUrl !== undefined
        ? (nextCustomProxyUrl ? 'custom' : (cur.proxyMode === 'direct' ? 'direct' : 'auto'))
        : cur.proxyMode;

    const nextDoc = {
      version: 1,
      proxyMode: nextProxyMode,
      customProxyUrl: nextCustomProxyUrl,
    };
    assertNotSymlinkSync(proxyFile, NETWORK_PROXY_FILENAME);
    fs.mkdirSync(path.dirname(proxyFile), { recursive: true, mode: 0o700 });
    writeFileAtomicSync(proxyFile, JSON.stringify(nextDoc, null, 2) + '\n', { mode: 0o600 });

    const parsedNext = nextCustomProxyUrl ? parseProxyUrl(nextCustomProxyUrl) : null;
    return {
      ok: true,
      proxyMode: nextProxyMode,
      customProxyUrl: nextCustomProxyUrl ? maskDockProxyUrl(nextCustomProxyUrl) : '',
      rawCustomProxyUrl: nextCustomProxyUrl,
      hasProxyCredentials: Boolean(parsedNext && (parsedNext.username || parsedNext.password)),
      proxyFile,
    };
  };

  return path.resolve(primaryLock) === path.resolve(lockTarget)
    ? withCrossProcessConfigLock(primaryLock, saveLocked)
    : withCrossProcessConfigLock(primaryLock, () => withCrossProcessConfigLock(lockTarget, saveLocked));
}
