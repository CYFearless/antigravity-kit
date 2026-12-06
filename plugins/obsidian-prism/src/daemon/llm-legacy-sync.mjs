import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { assertNoSymlink, atomicWriteFileExclusiveSync, withCrossProcessConfigLock } from '../security/net-guard.mjs';

export { withCrossProcessConfigLock };

function pathExistsOrSymlink(targetPath) {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch (err) {
    return err?.code !== 'ENOENT';
  }
}

export const LEGACY_THOUGHT_FILENAME = 'obsidian-prism-thought.json';
export const LEGACY_SUGGESTER_FILENAME = 'obsidian-prism-suggester.json';
const FILES = { thought: LEGACY_THOUGHT_FILENAME, suggester: LEGACY_SUGGESTER_FILENAME };
const LEGACY_ORIGINS = ['thought', 'suggester'];
const ALL_BINDINGS = ['thought', 'suggester', 'promptEnhancer'];
const PAUSED_NEEDS_PROFILE = 'PAUSED_NEEDS_PROFILE';
const MAX_PROFILES = 32;
const MODES = new Set(['off', 'machine', 'llm']);
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const obj = (value) => value && typeof value === 'object' && !Array.isArray(value);
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const idOf = (value) => clean(value).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
const runtimeId = (id) => id.length <= 36 ? id : id.slice(0, 23) + '_' + createHash('sha256').update(id).digest('hex').slice(0, 12);

export function fileStamp(file) {
  // Include ctime and file identity for same-mtime replacements by an atomic writer.
  const { mtimeMs, ctimeMs, ino, size } = fs.statSync(assertNoSymlink(file));
  return { mtimeMs, revision: [file, mtimeMs, ctimeMs, ino, size].join('|') };
}

/** 捕获配置文件的磁盘字节快照与修订标识，供事务提交与逆序 CAS 回滚使用。 */
export function captureFileSnapshot(file) {
  const resolved = assertNoSymlink(file);
  try {
    const stamp = fileStamp(resolved);
    const text = fs.readFileSync(resolved, 'utf8');
    return { file: resolved, existed: true, text, revision: stamp.revision, mtimeMs: stamp.mtimeMs };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { file: resolved, existed: false, text: '', revision: null, mtimeMs: 0 };
    }
    throw error;
  }
}

/** 校验磁盘文件当前修订及内容是否与预期快照一致，防同毫秒定长覆盖漏检。 */
export function matchesDiskSnapshot(file, expectedRevision, expectedText) {
  const resolved = assertNoSymlink(file);
  let stamp;
  try {
    stamp = fileStamp(resolved);
  } catch (error) {
    if (error?.code === 'ENOENT') return expectedRevision === null;
    throw error;
  }
  if (stamp.revision !== expectedRevision) return false;
  if (typeof expectedText === 'string') {
    return fs.readFileSync(resolved, 'utf8') === expectedText;
  }
  return true;
}

/** 按逆序执行 CAS 校对回滚：仅还原仍属于本事务修订的文件，外部并发新修订保持不动并上报冲突。 */
export function rollbackWrittenFiles(writtenEntries) {
  const conflicts = [];
  const failures = [];
  const restored = new Map();
  for (const entry of [...writtenEntries].reverse()) {
    const { file, snapshot, writtenRevision, writtenText } = entry;
    try {
      if (!matchesDiskSnapshot(file, writtenRevision, writtenText)) {
        conflicts.push({
          file: path.basename(file),
          expectedRevision: writtenRevision,
          reason: 'concurrent_modification',
        });
        continue;
      }
      if (snapshot.existed) {
        atomicWriteFileExclusiveSync(file, snapshot.text, 0o600);
        const stamp = fileStamp(file);
        restored.set(file, { revision: stamp.revision, text: snapshot.text });
      } else {
        try {
          fs.unlinkSync(assertNoSymlink(file));
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err;
        }
        restored.set(file, { revision: null, text: '' });
      }
    } catch (rollbackError) {
      failures.push(rollbackError);
    }
  }
  return { conflicts, failures, restored };
}

function readSource(dir, filename, previousRevision) {
  const file = path.join(dir, filename);
  try {
    const stamp = fileStamp(file);
    if (stamp.revision === previousRevision) return { file, ...stamp };
    const text = fs.readFileSync(file, 'utf8');
    const raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!obj(raw)) throw new Error('Invalid legacy configuration');
    return { file, ...stamp, text, raw };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    return {};
  }
}

function readLegacySnapshot(dir, filename) {
  const snap = captureFileSnapshot(path.join(dir, filename));
  if (!snap.existed) return { ...snap, raw: null };
  try {
    const raw = JSON.parse(snap.text.replace(/^\uFEFF/, ''));
    if (!obj(raw)) throw new Error('Invalid legacy configuration');
    return { ...snap, raw };
  } catch {
    throw Object.assign(new Error('Cannot read legacy configuration'), { code: 'config_write_failed' });
  }
}

function credentialRows(raw) {
  if (Array.isArray(raw.profiles) && raw.profiles.length) return raw.profiles;
  return clean(raw.baseUrl || raw.apiUrl) ? [{ ...raw, id: raw.id || raw.profileId || raw.activeProfileId || 'default' }] : [];
}

function resolvePrevSyncedMap(state) {
  const map = {};
  for (const key of LEGACY_ORIGINS) {
    map[key] = Array.isArray(state.legacySyncedIds?.[key])
      ? [...state.legacySyncedIds[key]]
      : state.profiles.filter((profile) => profile.legacyOrigin === key).map((profile) => profile.id);
  }
  return map;
}

function rankFallback(a, b) {
  return (b.lastUsedAt || 0) - (a.lastUsedAt || 0) || (b.updatedAt || 0) - (a.updatedAt || 0);
}

function sameEndpointOrigin(aUrl, bUrl) {
  try {
    const originOf = (raw) => {
      let s = clean(raw);
      if (!s) return null;
      if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s)) {
        s = (/^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(s) ? 'http://' : 'https://') + s;
      }
      return new URL(s).origin;
    };
    const oa = originOf(aUrl);
    const ob = originOf(bUrl);
    return Boolean(oa && ob && oa === ob);
  } catch {
    return false;
  }
}

function importProfiles(state, raw, origin, normalizeProfile) {
  const profiles = [...state.profiles];
  const ids = new Map();
  const ownedIds = new Set();
  for (const [index, item] of credentialRows(raw).slice(0, MAX_PROFILES).entries()) {
    if (!obj(item)) continue;
    const baseUrl = clean(item.baseUrl || item.apiUrl);
    const model = clean(item.model ?? item.defaultModel);
    if (!baseUrl || !model) continue;
    const legacyId = idOf(item.id) || 'prof_' + (index + 1);
    if (RESERVED_IDS.has(legacyId) || ids.has(legacyId)) continue;
    let existing = profiles.find((profile) => profile.legacyOrigin === origin && profile.legacyProfileId === legacyId)
      || profiles.find((profile) => runtimeId(profile.id) === legacyId);
    // The suggester also mirrors credentials from the translator's profile list.
    if (origin === 'suggester' && existing && existing.legacyOrigin !== 'suggester') {
      if (existing.baseUrl === baseUrl && (typeof item.apiKey !== 'string' || clean(item.apiKey) === existing.apiKey)) {
        ids.set(legacyId, existing.id);
        continue;
      }
      existing = null;
    }
    let id = existing?.id || legacyId;
    if (!existing && profiles.some((profile) => profile.id === id)) id = 'legacy_' + origin + '_' + runtimeId(legacyId);
    if (!existing && (profiles.length >= MAX_PROFILES || profiles.some((profile) => profile.id === id))) continue;
    const thought = state.bindings.thought;
    const isThoughtOverride = origin === 'thought' && thought.profileId === id && thought.modelOverride === model;
    const rawItemKey = typeof item.apiKey === 'string' ? clean(item.apiKey) : '';
    const isMaskedKey = rawItemKey.includes('••••') || rawItemKey.includes('****');
    const originChanged = Boolean(existing && !sameEndpointOrigin(baseUrl, existing.baseUrl));
    const nextApiKey = originChanged
      ? (rawItemKey && !isMaskedKey ? rawItemKey : '')
      : (typeof item.apiKey === 'string' ? (isMaskedKey ? (existing?.apiKey || '') : rawItemKey) : existing?.apiKey);
    const built = {
      ...existing, id, baseUrl,
      name: clean(item.name) || existing?.name || (origin === 'thought' ? 'Thought ' : 'Suggester ') + (index + 1),
      apiKey: nextApiKey,
      protocol: item.protocol || item.provider || (baseUrl === existing?.baseUrl ? existing.protocol : undefined),
      defaultModel: isThoughtOverride && existing ? existing.defaultModel : model,
      timeoutMs: item.timeoutMs ?? existing?.timeoutMs,
      useProxy: typeof item.useProxy === 'boolean' ? item.useProxy
        : typeof raw.proxyMode === 'string' ? raw.proxyMode !== 'direct' : existing?.useProxy,
      allowInsecureHttp: typeof item.allowInsecureHttp === 'boolean' ? item.allowInsecureHttp
        : existing ? Boolean(existing.allowInsecureHttp)
        : (typeof raw.allowInsecureHttp === 'boolean' ? raw.allowInsecureHttp : false),
      enabled: existing?.enabled !== false && item.enabled !== false,
      legacyOrigin: existing?.legacyOrigin || origin,
      legacyProfileId: existing?.legacyProfileId || legacyId,
      updatedAt: Date.now(),
    };
    let profile;
    try { profile = normalizeProfile(built, index); } catch { continue; }
    if (!existing) profiles.push(profile);
    else {
      const changed = Object.keys(profile).some((key) => key !== 'updatedAt' && profile[key] !== existing[key]);
      if (changed) profiles[profiles.indexOf(existing)] = profile;
    }
    ids.set(legacyId, id);
    if (profile.legacyOrigin === origin) ownedIds.add(id);
  }
  return { profiles, ids, ownedIds };
}

function reconcileRemovedBindings(bindings, prevBindings, removedSet, profiles, selected, origin, raw, thoughtMode) {
  const fallback = selected || profiles.filter((profile) => profile.enabled !== false).sort(rankFallback)[0] || null;
  for (const key of ALL_BINDINGS) {
    const prevBinding = prevBindings[key];
    const curBinding = bindings[key];
    if (!prevBinding?.profileId || !removedSet.has(prevBinding.profileId)) continue;
    const curValid = curBinding?.profileId && !removedSet.has(curBinding.profileId)
      && profiles.some((profile) => profile.id === curBinding.profileId && profile.enabled !== false);
    if (curValid) continue;
    if (key === 'thought') {
      const requestedMode = origin === 'thought' ? (thoughtMode || raw.mode || prevBinding.mode) : prevBinding.mode;
      if (requestedMode === 'off') {
        bindings.thought = { mode: 'off', profileId: '', modelOverride: '' };
      } else if (fallback) {
        bindings.thought = {
          mode: requestedMode === 'machine' ? 'machine' : 'llm',
          profileId: fallback.id,
          modelOverride: '',
        };
      } else {
        const isOff = origin === 'thought' ? (thoughtMode === 'off' || raw.mode === 'off') : prevBinding.mode === 'off';
        bindings.thought = { mode: isOff ? 'off' : 'machine', profileId: '', modelOverride: '' };
      }
    } else if (fallback) {
      const nextBinding = { ...prevBinding, profileId: fallback.id, modelOverride: '' };
      delete nextBinding.status;
      bindings[key] = nextBinding;
    } else {
      bindings[key] = { enabled: false, profileId: '', modelOverride: '', status: PAUSED_NEEDS_PROFILE };
    }
  }
}

function importSource(state, source, origin, normalizeProfile, thoughtMode) {
  const { raw } = source;
  const { profiles: importedProfiles, ids, ownedIds } = importProfiles(state, raw, origin, normalizeProfile);
  const prevSyncedMap = resolvePrevSyncedMap(state);
  const otherOrigin = origin === 'thought' ? 'suggester' : 'thought';
  const prevOwned = prevSyncedMap[origin];
  const otherOwned = new Set(prevSyncedMap[otherOrigin]);
  const mappedIds = ownedIds;
  const removedIds = prevOwned.filter((id) => !mappedIds.has(id) && !otherOwned.has(id));
  const removedSet = new Set(removedIds);
  const profiles = removedSet.size
    ? importedProfiles.filter((profile) => !removedSet.has(profile.id))
    : importedProfiles;
  const bindings = { ...state.bindings };
  const current = bindings[origin];
  const legacyId = idOf(raw.activeProfileId || raw.profileId);
  const selectedId = ids.get(legacyId) || (legacyId && profiles.find((profile) => runtimeId(profile.id) === legacyId)?.id)
    || ids.values().next().value || (origin === 'suggester' ? bindings.thought.profileId : '');
  const selected = profiles.find((profile) => profile.id === selectedId && profile.enabled !== false);
  const profileId = selected?.id || '';
  if (origin === 'thought') {
    const requestedMode = thoughtMode || raw.mode;
    const mode = MODES.has(requestedMode) ? requestedMode : current.profileId ? current.mode : selected ? 'llm' : current.mode;
    const override = clean(raw.modelOverride);
    const currentOverride = current.profileId === profileId && current.modelOverride &&
      credentialRows(raw).some((item) => obj(item) && idOf(item.id) === runtimeId(profileId) && clean(item.model) === current.modelOverride)
      ? current.modelOverride : '';
    bindings.thought = { mode: mode === 'llm' && !profileId ? 'off' : mode, profileId, modelOverride: profileId ? (override || currentOverride).slice(0, 140) : '' };
  } else if (typeof raw.enabled === 'boolean' && !(current.status === PAUSED_NEEDS_PROFILE && !raw.enabled && !profileId)) {
    const override = clean(obj(raw.modelsByProfile) ? raw.modelsByProfile[legacyId || runtimeId(profileId)] : '') || clean(raw.modelOverride);
    const modelOverride = profileId && (current.modelOverride || override !== selected.defaultModel) ? override.slice(0, 140) : '';
    bindings.suggester = { enabled: raw.enabled && Boolean(profileId), profileId, modelOverride };
  }
  if (removedSet.size) {
    reconcileRemovedBindings(bindings, state.bindings, removedSet, profiles, selected, origin, raw, thoughtMode);
  }
  const legacySyncedIds = { ...prevSyncedMap, [origin]: [...mappedIds] };
  return { ...state, profiles, bindings, legacySyncedIds };
}

export function syncFromLegacyFiles({
  legacyConfigDir, state, resolveState = null, saveState, normalizeProfile = (record) => record,
  thoughtMode, onPrimaryRevisions, lockFilePath = null, lockTimeoutMs, staleTtlMs,
}) {
  const dirs = [legacyConfigDir].flat().filter(Boolean);
  const runSync = () => {
    const baseState = typeof resolveState === 'function' ? resolveState() : state;
    const revisions = { ...baseState.legacyRevisions };
    const primaryRevisions = {};
    let next = baseState;
    for (const [origin, filename] of Object.entries(FILES)) {
      let source = null;
      let primarySource = null;
      for (const [idx, dir] of dirs.entries()) {
        const read = readSource(dir, filename, revisions[origin]);
        if (idx === 0) primarySource = read;
        if (read) {
          source = read;
          break;
        }
      }
      if (dirs[0]) {
        primaryRevisions[origin] = primarySource === null
          ? null
          : (primarySource ? primarySource.revision : revisions[origin]);
      }
      if (!source?.raw) {
        if (primarySource === null && source === null && Object.hasOwn(revisions, origin)) {
          delete revisions[origin];
          next = { ...next, legacyRevisions: revisions };
        }
        continue;
      }
      next = importSource(next, source, origin, normalizeProfile, thoughtMode);
      revisions[origin] = source.revision;
      next.lastLegacySyncAt = Math.max(next.lastLegacySyncAt || 0, source.mtimeMs);
    }
    onPrimaryRevisions?.(primaryRevisions);
    if (MODES.has(thoughtMode) && thoughtMode !== next.bindings.thought.mode) {
      const thought = next.bindings.thought;
      if (thoughtMode !== 'llm' || thought.profileId) {
        next = { ...next, bindings: { ...next.bindings, thought: { ...thought, mode: thoughtMode } } };
      }
    }
    if (next !== baseState) {
      next.legacyRevisions = revisions;
      saveState?.(next, baseState);
    }
    return next;
  };
  const shouldLock = Boolean(lockFilePath) && (
    pathExistsOrSymlink(path.dirname(path.resolve(lockFilePath)))
    || dirs.some((d) => pathExistsOrSymlink(path.join(d, LEGACY_THOUGHT_FILENAME)) || pathExistsOrSymlink(path.join(d, LEGACY_SUGGESTER_FILENAME)))
    || Object.keys(state?.legacyRevisions || {}).length > 0
  );
  return shouldLock ? withCrossProcessConfigLock(lockFilePath, runSync, { lockTimeoutMs, staleTtlMs }) : runSync();
}

function legacyCredentials(profile, model) {
  return {
    baseUrl: profile.baseUrl, apiKey: profile.apiKey, model, defaultModel: profile.defaultModel,
    protocol: profile.protocol, timeoutMs: profile.timeoutMs, useProxy: profile.useProxy,
    ...(typeof profile.allowInsecureHttp === 'boolean' ? { allowInsecureHttp: profile.allowInsecureHttp } : {}),
  };
}

function mergeThought(raw, state, previous, thought, suggester) {
  const oldRows = Array.isArray(raw.profiles) ? raw.profiles : [];
  const previousIds = new Set(previous.profiles.map((profile) => runtimeId(profile.id)));
  const currentIds = new Set(state.profiles.filter((profile) => profile.enabled !== false).map((profile) => runtimeId(profile.id)));
  const required = new Map([thought, suggester].filter(Boolean).map((profile) => [runtimeId(profile.id), profile]));
  const activeId = thought ? runtimeId(thought.id) : '';
  const thoughtBinding = state.bindings.thought;
  const rows = [];
  for (const [id, profile] of required) {
    const old = oldRows.find((row) => row?.id === id) || {};
    rows.push({ ...old, id, name: profile.name, enabled: true,
      ...legacyCredentials(profile, (id === activeId && thoughtBinding.modelOverride) || profile.defaultModel) });
  }
  for (const row of oldRows) {
    if (required.has(row?.id) || (previousIds.has(row?.id) && !currentIds.has(row.id))) continue;
    const current = state.profiles.find((profile) => runtimeId(profile.id) === row?.id);
    rows.push(current ? { ...row, ...legacyCredentials(current, current.defaultModel), name: current.name } : row);
  }
  const proxyMode = raw.proxyMode === 'auto' || raw.proxyMode === 'custom' || raw.proxyMode === 'direct' ? raw.proxyMode : 'auto';
  return {
    ...raw,
    ...legacyCredentials(thought || { baseUrl: '', apiKey: '', defaultModel: '' }, thoughtBinding.modelOverride || thought?.defaultModel || ''),
    ...(Object.hasOwn(raw, 'apiUrl') ? { apiUrl: thought?.baseUrl || '' } : {}),
    mode: thoughtBinding.mode,
    modelOverride: thoughtBinding.modelOverride,
    activeProfileId: activeId || rows[0]?.id || '',
    proxyMode,
    profiles: rows,
  };
}

function mergeSuggester(raw, state, previous, profile, thought) {
  const binding = state.bindings.suggester;
  const id = profile ? runtimeId(profile.id) : '';
  const models = { ...raw.modelsByProfile };
  const legacyRows = Array.isArray(raw.profiles) ? raw.profiles.flatMap((row) => {
    const old = previous.profiles.find((item) => item.legacyOrigin === 'suggester' && item.legacyProfileId === row?.id)
      || previous.profiles.find((item) => runtimeId(item.id) === row?.id);
    if (!old) return [row];
    const current = state.profiles.find((item) => item.id === old.id && item.enabled !== false);
    return current ? [{ ...row, ...legacyCredentials(current, current.defaultModel) }] : [];
  }) : null;
  const override = binding.modelOverride || (profile && profile === thought && state.bindings.thought.modelOverride ? profile.defaultModel : '');
  if (id && override) models[id] = override;
  else if (id) delete models[id];
  return {
    ...raw,
    ...legacyCredentials(profile || { baseUrl: '', apiKey: '', defaultModel: '' }, binding.modelOverride || profile?.defaultModel || ''),
    ...(Object.hasOwn(raw, 'apiUrl') ? { apiUrl: profile?.baseUrl || '' } : {}),
    enabled: Boolean(binding.enabled && binding.status !== 'PAUSED_NEEDS_PROFILE' && profile),
    activeProfileId: id,
    profileId: id,
    modelOverride: binding.modelOverride,
    modelsByProfile: models,
    ...(legacyRows ? { profiles: legacyRows } : {}),
  };
}

function collectMirroredSyncedIds(merged, profiles, origin, claimedByOther) {
  const out = [];
  const seen = new Set();
  for (const item of credentialRows(merged)) {
    if (!obj(item)) continue;
    const legacyId = idOf(item.id);
    if (!legacyId) continue;
    const match = profiles.find((profile) => profile.legacyOrigin === origin && profile.legacyProfileId === legacyId)
      || profiles.find((profile) => runtimeId(profile.id) === legacyId);
    if (!match || seen.has(match.id)) continue;
    if (match.legacyOrigin && match.legacyOrigin !== origin) continue;
    if (!match.legacyOrigin && claimedByOther?.has(match.id)) continue;
    seen.add(match.id);
    out.push(match.id);
  }
  return out;
}

export function mirrorToLegacyFiles({
  legacyConfigDir, state, previous = state, saveState, journal = null,
  expectedRevisions = null, lockFilePath = null, lockTimeoutMs, staleTtlMs,
}) {
  const bindingProfile = (key) => state.profiles.find((profile) =>
    profile.id === state.bindings[key].profileId && profile.enabled !== false);
  const thought = bindingProfile('thought');
  const suggester = bindingProfile('suggester');
  const revisions = { ...state.legacyRevisions };
  const existingIds = new Set(state.profiles.map((profile) => profile.id));
  const syncedIds = {
    thought: (Array.isArray(state.legacySyncedIds?.thought) ? state.legacySyncedIds.thought : []).filter((id) => existingIds.has(id)),
    suggester: (Array.isArray(state.legacySyncedIds?.suggester) ? state.legacySyncedIds.suggester : []).filter((id) => existingIds.has(id)),
  };
  const written = journal || [];
  const next = { ...state, legacyRevisions: revisions, legacySyncedIds: syncedIds };

  const execute = () => {
    const snapshots = {};
    for (const [origin, filename] of Object.entries(FILES)) {
      const snap = readLegacySnapshot(legacyConfigDir, filename);
      const expectedRev = expectedRevisions && Object.hasOwn(expectedRevisions, origin)
        ? expectedRevisions[origin]
        : (typeof state.legacyRevisions?.[origin] === 'string' ? state.legacyRevisions[origin] : undefined);
      if (expectedRev !== undefined && snap.revision !== expectedRev) {
        throw Object.assign(new Error(`Legacy configuration conflict: ${filename}`), { code: 'config_write_conflict' });
      }
      snapshots[origin] = snap;
    }

    const claimedByThought = new Set();
    for (const [origin, filename] of Object.entries(FILES)) {
      const source = snapshots[origin];
      if (!source.existed && !(origin === 'thought' ? thought || suggester : suggester)) {
        delete revisions[origin];
        syncedIds[origin] = [];
        continue;
      }
      const raw = source.raw || {};
      const merged = origin === 'thought' ? mergeThought(raw, state, previous, thought, suggester)
        : mergeSuggester(raw, state, previous, suggester, thought);
      const file = source.file;
      if (JSON.stringify(raw) !== JSON.stringify(merged)) {
        if (!matchesDiskSnapshot(file, source.revision, source.existed ? source.text : undefined)) {
          throw Object.assign(new Error(`Legacy configuration conflict before write: ${filename}`), { code: 'config_write_conflict' });
        }
        const nextText = JSON.stringify(merged, null, 2) + '\n';
        atomicWriteFileExclusiveSync(file, nextText, 0o600);
        const writtenStamp = fileStamp(file);
        written.push({
          file,
          snapshot: source,
          writtenRevision: writtenStamp.revision,
          writtenText: nextText,
        });
        revisions[origin] = writtenStamp.revision;
        next.lastLegacySyncAt = Math.max(next.lastLegacySyncAt || 0, writtenStamp.mtimeMs);
      } else {
        revisions[origin] = source.revision;
        next.lastLegacySyncAt = Math.max(next.lastLegacySyncAt || 0, source.mtimeMs);
      }
      const owned = collectMirroredSyncedIds(merged, state.profiles, origin, origin === 'suggester' ? claimedByThought : null);
      syncedIds[origin] = owned;
      if (origin === 'thought') {
        for (const id of owned) claimedByThought.add(id);
      }
    }
    saveState?.(next);
  };

  if (journal) {
    execute();
    return next;
  }
  const runTopLevel = () => {
    try {
      execute();
    } catch (error) {
      const { conflicts, failures } = rollbackWrittenFiles(written);
      if (conflicts.length) {
        error.rollbackConflicts = conflicts;
        if (!error.code) error.code = 'config_write_conflict';
      }
      if (failures.length) throw new AggregateError([error, ...failures], 'Legacy configuration rollback failed');
      throw error;
    }
    return next;
  };
  const lockTarget = lockFilePath || (legacyConfigDir ? path.join(legacyConfigDir, 'llm-profiles.json') : null);
  return lockTarget ? withCrossProcessConfigLock(lockTarget, runTopLevel, { lockTimeoutMs, staleTtlMs }) : runTopLevel();
}

/** 统一事务提交：落盘前捕获 store + 双旧文件字节快照，校对 CAS 后串联 writeStore 与 afterPersistFn，失败时逆序还原。 */
export function runLegacyPersistTransaction({
  filePath, legacyConfigDir, state, previous, prevStoreRev, prevStoreText,
  prevExpectedLegacy, writeStore, afterPersistFn, logError, lockTimeoutMs, staleTtlMs,
}) {
  return withCrossProcessConfigLock(filePath, () => {
    const storeSnap = captureFileSnapshot(filePath);
    if (
      prevStoreRev !== undefined
      && (storeSnap.revision !== prevStoreRev || (prevStoreRev !== null && prevStoreText !== undefined && storeSnap.text !== prevStoreText))
    ) {
      throw Object.assign(new Error('Profile store changed concurrently'), { code: 'config_write_conflict' });
    }
    const journal = [];
    let nextState = null;
    try {
      nextState = mirrorToLegacyFiles({
        legacyConfigDir, state, previous, journal, expectedRevisions: prevExpectedLegacy,
        saveState: (next) => {
          if (!matchesDiskSnapshot(filePath, storeSnap.revision, storeSnap.existed ? storeSnap.text : undefined)) {
            throw Object.assign(new Error('Profile store changed before write'), { code: 'config_write_conflict' });
          }
          const written = writeStore(next);
          journal.push({
            file: storeSnap.file,
            snapshot: storeSnap,
            writtenRevision: written.revision,
            writtenText: written.text,
          });
        },
      });
      if (typeof afterPersistFn === 'function') afterPersistFn(nextState);
    } catch (error) {
      const { conflicts, failures, restored } = rollbackWrittenFiles(journal);
      const storeRestored = restored.get(storeSnap.file);
      let nextExpectedLegacy = null;
      if (prevExpectedLegacy) {
        nextExpectedLegacy = { ...prevExpectedLegacy };
        for (const [origin, filename] of Object.entries(FILES)) {
          const legRestored = restored.get(path.resolve(legacyConfigDir, filename));
          if (legRestored) nextExpectedLegacy[origin] = legRestored.revision;
        }
      }
      error._rollbackMeta = {
        storeRevision: storeRestored ? storeRestored.revision : storeSnap.revision,
        storeText: storeRestored ? storeRestored.text : storeSnap.text,
        expectedLegacyRevisions: nextExpectedLegacy,
      };
      if (conflicts.length) {
        logError?.('rollback-conflict', `Concurrent modification skipped rollback for: ${conflicts.map((c) => c.file).join(', ')}`);
        error.rollbackConflicts = conflicts;
        if (!error.code) error.code = 'config_write_conflict';
      }
      if (failures.length) {
        logError?.('rollback-failed', failures.map((f) => f?.message || String(f)).join('; '));
        throw new AggregateError([error, ...failures], 'Profile transaction rollback failed');
      }
      throw error;
    }
    return {
      nextState,
      expectedLegacyRevisions: nextState?.legacyRevisions ? {
        thought: nextState.legacyRevisions.thought ?? null,
        suggester: nextState.legacyRevisions.suggester ?? null,
      } : prevExpectedLegacy,
    };
  }, { lockTimeoutMs, staleTtlMs });
}
