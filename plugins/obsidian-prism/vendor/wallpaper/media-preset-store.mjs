// Obsidian Prism — Channel 7 每张壁纸独立记忆账本 (mediaPresets LRU 64) 与智能默认参数
import {
  CONTROL_CHAR_RE,
  FORBIDDEN_OBJECT_KEYS,
  clampNumber,
  hasOwn,
  isPlainObject,
} from './media-security.mjs';

export const MAX_MEDIA_PRESETS = 64;

const MEDIA_PRESET_KEY_RE = /^(?:steam:\d{1,16}|local:[a-zA-Z0-9_-]{4,64}|builtin:[a-z0-9-]{2,48}|path:.{1,240})$/;
const ALLOWED_STAGES = new Set(['melt', 'island', 'aperture']);
const ALLOWED_MOODS = new Set(['auto', 'editorial', 'focus', 'immersive']);

export const SMART_DEFAULT_PRESETS = Object.freeze({
  dark: Object.freeze({ opacity: 0.36, exposure: 0.36, blurPx: 0, scale: 1, sat: 1, dimOverlay: 0.45, convOverlay: 0.52, mood: 'auto', stage: 'melt', fit: 'cover', focalX: 0.5, focalY: 0.42 }),
  light: Object.freeze({ opacity: 0.3, exposure: 0.3, blurPx: 0, scale: 1, sat: 1, dimOverlay: 0.45, convOverlay: 0.66, mood: 'auto', stage: 'melt', fit: 'cover', focalX: 0.5, focalY: 0.42 }),
});

export function getSmartDefaultPreset(slotKey = 'dark') {
  const base = slotKey === 'light' ? SMART_DEFAULT_PRESETS.light : SMART_DEFAULT_PRESETS.dark;
  return { ...base };
}

export function isValidMediaPresetKey(rawKey) {
  if (typeof rawKey !== 'string' || !rawKey || FORBIDDEN_OBJECT_KEYS.has(rawKey) || CONTROL_CHAR_RE.test(rawKey)) {
    return false;
  }
  return rawKey.trim() === rawKey && MEDIA_PRESET_KEY_RE.test(rawKey);
}

function pickStr(raw, allowed, fallback) {
  if (typeof raw !== 'string') return fallback;
  const v = raw.trim().toLowerCase();
  return allowed.has(v) ? v : fallback;
}

function normalizePresetConvOverlay(val, fallback) {
  if (val === null || val === '') return null;
  if (val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? clampNumber(n, 0, 1, fallback, 2) : fallback;
}

export function sanitizeMediaPresetEntry(raw, fallback = null, slotKey = 'dark') {
  const src = isPlainObject(raw) ? raw : {};
  const def = getSmartDefaultPreset(slotKey);
  const base = isPlainObject(fallback) ? { ...def, ...fallback } : def;

  const hasExp = hasOwn(src, 'exposure');
  const hasOp = hasOwn(src, 'opacity');
  const exposure = clampNumber(
    hasExp ? src.exposure : (hasOp ? src.opacity : base.exposure),
    0.05, 0.95, base.exposure, 2
  );
  const opacity = clampNumber(
    hasOp ? src.opacity : (hasExp ? exposure : base.opacity),
    0.05, 0.95, exposure, 2
  );
  const blurPx = clampNumber(hasOwn(src, 'blurPx') ? src.blurPx : base.blurPx, 0, 24, base.blurPx, 0);
  const scale = clampNumber(hasOwn(src, 'scale') ? src.scale : base.scale, 0.5, 2.5, base.scale, 2);
  const sat = clampNumber(hasOwn(src, 'sat') ? src.sat : base.sat, 0, 2, base.sat, 2);
  const dimOverlay = clampNumber(hasOwn(src, 'dimOverlay') ? src.dimOverlay : base.dimOverlay, 0, 0.85, base.dimOverlay, 2);
  const convOverlay = hasOwn(src, 'convOverlay')
    ? normalizePresetConvOverlay(src.convOverlay, base.convOverlay)
    : base.convOverlay;
  const rawMood = hasOwn(src, 'mood') ? src.mood : (hasOwn(src, 'directorMood') ? src.directorMood : '');
  const mood = pickStr(rawMood, ALLOWED_MOODS, pickStr(base.mood, ALLOWED_MOODS, 'auto'));
  const stage = pickStr(hasOwn(src, 'stage') ? src.stage : '', ALLOWED_STAGES, pickStr(base.stage, ALLOWED_STAGES, 'melt'));
  const fit = hasOwn(src, 'fit')
    ? (src.fit === 'contain' ? 'contain' : src.fit === 'cover' ? 'cover' : base.fit)
    : (base.fit === 'contain' ? 'contain' : 'cover');
  const focalX = clampNumber(hasOwn(src, 'focalX') ? src.focalX : base.focalX, 0, 1, base.focalX, 3);
  const focalY = clampNumber(hasOwn(src, 'focalY') ? src.focalY : base.focalY, 0, 1, base.focalY, 3);
  const rawTs = hasOwn(src, 'updatedAt') ? Number(src.updatedAt) : NaN;
  const updatedAt = Number.isFinite(rawTs) && rawTs > 0
    ? Math.floor(rawTs)
    : (Number.isFinite(Number(base.updatedAt)) && Number(base.updatedAt) > 0 ? Math.floor(Number(base.updatedAt)) : Date.now());

  return { opacity, exposure, blurPx, scale, sat, dimOverlay, convOverlay, mood, stage, fit, focalX, focalY, updatedAt };
}

export function enforceMediaPresetsLru(entries) {
  const slice = entries.length <= MAX_MEDIA_PRESETS
    ? entries
    : entries.slice().sort((a, b) => a[1].updatedAt - b[1].updatedAt).slice(-MAX_MEDIA_PRESETS);
  const out = {};
  for (const [k, v] of slice) {
    if (isValidMediaPresetKey(k)) out[k] = v;
  }
  return out;
}

export function sanitizeMediaPresets(rawPresets) {
  if (!isPlainObject(rawPresets)) return {};
  const entries = [];
  for (const key of Object.keys(rawPresets)) {
    if (!hasOwn(rawPresets, key) || !isValidMediaPresetKey(key)) continue;
    if (isPlainObject(rawPresets[key])) {
      entries.push([key, sanitizeMediaPresetEntry(rawPresets[key])]);
    }
  }
  return enforceMediaPresetsLru(entries);
}

export function cloneMediaPresetsMap(presets) {
  const out = {};
  if (!isPlainObject(presets)) return out;
  for (const key of Object.keys(presets)) {
    if (hasOwn(presets, key) && isValidMediaPresetKey(key) && isPlainObject(presets[key])) {
      out[key] = { ...presets[key] };
    }
  }
  return out;
}

export function mergeMediaPresetsPatch(existingPresets, patchPresets) {
  const working = new Map();
  if (isPlainObject(existingPresets)) {
    for (const k of Object.keys(existingPresets)) {
      if (hasOwn(existingPresets, k) && isValidMediaPresetKey(k) && isPlainObject(existingPresets[k])) {
        working.set(k, { ...existingPresets[k] });
      }
    }
  }
  if (isPlainObject(patchPresets)) {
    for (const rawKey of Object.keys(patchPresets)) {
      if (!hasOwn(patchPresets, rawKey) || !isValidMediaPresetKey(rawKey)) continue;
      const rawVal = patchPresets[rawKey];
      if (rawVal === null) {
        working.delete(rawKey);
      } else if (isPlainObject(rawVal)) {
        const existing = working.get(rawKey) || null;
        working.delete(rawKey);
        const withTs = hasOwn(rawVal, 'updatedAt') ? rawVal : { ...rawVal, updatedAt: Date.now() };
        working.set(rawKey, sanitizeMediaPresetEntry(withTs, existing));
      }
    }
  }
  return enforceMediaPresetsLru([...working.entries()]);
}

export function resolveMediaPresetByKeys(presets, candidateKeys) {
  if (!isPlainObject(presets) || !Array.isArray(candidateKeys)) return null;
  for (const key of candidateKeys) {
    if (isValidMediaPresetKey(key) && hasOwn(presets, key) && isPlainObject(presets[key])) {
      return { key, preset: presets[key] };
    }
  }
  return null;
}

export function upsertMediaPreset(presets, mediaKey, entryPatch, slotKey = 'dark') {
  if (!isValidMediaPresetKey(mediaKey)) return sanitizeMediaPresets(presets);
  const existing = isPlainObject(presets) && hasOwn(presets, mediaKey) && isPlainObject(presets[mediaKey])
    ? presets[mediaKey]
    : null;
  const nextEntry = sanitizeMediaPresetEntry(
    { ...(isPlainObject(entryPatch) ? entryPatch : {}), updatedAt: Date.now() },
    existing,
    slotKey
  );
  return mergeMediaPresetsPatch(presets, { [mediaKey]: nextEntry });
}

export function deleteMediaPreset(presets, candidateKeys) {
  const keysToRemove = Array.isArray(candidateKeys) ? candidateKeys : [candidateKeys];
  const lowerSet = new Set();
  for (const k of keysToRemove) {
    if (typeof k === 'string' && k.trim() && !FORBIDDEN_OBJECT_KEYS.has(k.trim())) {
      lowerSet.add(k.trim());
      if (k.trim().startsWith('path:')) lowerSet.add(k.trim().toLowerCase());
    }
  }
  const out = {};
  let removed = false;
  if (isPlainObject(presets)) {
    for (const k of Object.keys(presets)) {
      if (!hasOwn(presets, k) || !isValidMediaPresetKey(k)) continue;
      if (lowerSet.has(k) || (k.startsWith('path:') && lowerSet.has(k.toLowerCase()))) {
        removed = true;
        continue;
      }
      if (isPlainObject(presets[k])) out[k] = { ...presets[k] };
    }
  }
  return { mediaPresets: out, removed };
}

export function buildPresetFromSlotAndConfig(slotCfg, cfg, slotKey = 'dark', existingPreset = null) {
  const def = getSmartDefaultPreset(slotKey);
  const slot = isPlainObject(slotCfg) ? slotCfg : {};
  const exp = hasOwn(slot, 'exposure') ? slot.exposure : def.exposure;
  return sanitizeMediaPresetEntry({
    opacity: exp,
    exposure: exp,
    blurPx: hasOwn(slot, 'blurPx') ? slot.blurPx : def.blurPx,
    scale: hasOwn(slot, 'scale') ? slot.scale : (existingPreset?.scale ?? def.scale),
    sat: hasOwn(slot, 'sat') ? slot.sat : (existingPreset?.sat ?? def.sat),
    dimOverlay: hasOwn(cfg, 'dimOverlay') ? cfg.dimOverlay : (existingPreset?.dimOverlay ?? def.dimOverlay),
    convOverlay: cfg?.convOverlay !== null && cfg?.convOverlay !== undefined
      ? cfg.convOverlay
      : (existingPreset?.convOverlay ?? def.convOverlay),
    mood: hasOwn(slot, 'directorMood') ? slot.directorMood : def.mood,
    stage: hasOwn(slot, 'stage') ? slot.stage : def.stage,
    fit: hasOwn(slot, 'fit') ? slot.fit : def.fit,
    focalX: hasOwn(slot, 'focalX') ? slot.focalX : (existingPreset?.focalX ?? def.focalX),
    focalY: hasOwn(slot, 'focalY') ? slot.focalY : (existingPreset?.focalY ?? def.focalY),
    updatedAt: Date.now(),
  }, existingPreset, slotKey);
}

export function applyPresetToSlotAndConfig(slotCfg, cfg, preset, slotKey, explicit = {}, applyTopLevel = false) {
  const src = sanitizeMediaPresetEntry(preset, null, slotKey);
  if (!explicit.exposure) slotCfg.exposure = src.exposure;
  if (!explicit.blurPx) slotCfg.blurPx = src.blurPx;
  if (!explicit.scale) slotCfg.scale = src.scale;
  if (!explicit.sat) slotCfg.sat = src.sat;
  if (!explicit.stage) slotCfg.stage = src.stage;
  if (!explicit.directorMood) slotCfg.directorMood = src.mood;
  if (!explicit.fit) slotCfg.fit = src.fit;
  if (!explicit.focalX) slotCfg.focalX = src.focalX;
  if (!explicit.focalY) slotCfg.focalY = src.focalY;
  if (applyTopLevel && isPlainObject(cfg)) {
    if (!explicit.dimOverlay) cfg.dimOverlay = src.dimOverlay;
    if (!explicit.convOverlay) cfg.convOverlay = src.convOverlay;
  }
}
