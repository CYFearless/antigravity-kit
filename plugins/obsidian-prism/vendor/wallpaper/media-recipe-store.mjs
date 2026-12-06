// Obsidian Prism — Channel 7 每图配方账本 (mediaRecipes LRU 64) 与切源重置逻辑（从 recipe-store.mjs 拆分）
import crypto from 'node:crypto';
import {
  CONTROL_CHAR_RE, FORBIDDEN_OBJECT_KEYS, RECENT_ID_RE, clampNumber, hasOwn, isPlainObject, normalizeCmpPath,
} from './media-security.mjs';
import { deleteMediaPreset } from './media-preset-store.mjs';

export const MAX_MEDIA_RECIPES = 64;
export const DEFAULT_DARK_BUILTIN_ID = 'obsidian-caustics';
export const DEFAULT_LIGHT_BUILTIN_ID = 'daylight-blinds';
export const ALLOWED_STAGES = new Set(['melt', 'island', 'aperture']);
export const ALLOWED_DIRECTOR_MOODS = new Set(['auto', 'editorial', 'focus', 'immersive']);
export const ALLOWED_DEPTH_SANDWICH = new Set(['auto', 'off']);
export const ALLOWED_FOCAL_MODES = new Set(['auto', 'left', 'center', 'right']);
export const SCENE_ID_RE = /^\d{1,20}$/;

const MEDIA_RECIPE_KEY_RE = /^(?:steam-scene:\d{1,20}|steam:\d{1,16}|local:[a-zA-Z0-9_-]{4,64}|builtin:[a-z0-9-]{2,48}|path:.{1,240})$/;

export const pickSceneId = (v, fb = '') => (typeof v === 'string' && SCENE_ID_RE.test(v.trim()) ? v.trim() : fb);

export function pickAllowedStr(raw, allowed, fallback) {
  if (typeof raw !== 'string') return fallback;
  const v = raw.trim().toLowerCase();
  return allowed.has(v) ? v : fallback;
}

export function normalizeDepthSandwich(raw, fallback = 'auto') {
  if (typeof raw === 'boolean') return raw ? 'auto' : 'off';
  return pickAllowedStr(raw, ALLOWED_DEPTH_SANDWICH, fallback);
}

export function makeRecentId(realPath) {
  const hash = crypto.createHash('sha256').update(normalizeCmpPath(realPath)).digest('hex').slice(0, 16);
  return `loc_${hash}`;
}

export function isValidMediaRecipeKey(rawKey) {
  if (typeof rawKey !== 'string' || !rawKey || FORBIDDEN_OBJECT_KEYS.has(rawKey) || CONTROL_CHAR_RE.test(rawKey)) return false;
  return rawKey.trim() === rawKey && MEDIA_RECIPE_KEY_RE.test(rawKey);
}

export function sanitizeMediaRecipeEntry(raw, fallback = null) {
  const src = isPlainObject(raw) ? raw : {}, base = isPlainObject(fallback) ? fallback : null;
  const stage = pickAllowedStr(hasOwn(src, 'stage') ? src.stage : '', ALLOWED_STAGES, base && ALLOWED_STAGES.has(base.stage) ? base.stage : 'melt');
  const directorMood = pickAllowedStr(hasOwn(src, 'directorMood') ? src.directorMood : '', ALLOWED_DIRECTOR_MOODS, base && ALLOWED_DIRECTOR_MOODS.has(base.directorMood) ? base.directorMood : 'auto');
  const exposure = clampNumber(hasOwn(src, 'exposure') ? src.exposure : (base ? base.exposure : 0.36), 0.05, 0.95, base ? base.exposure : 0.36, 2);
  const blurPx = clampNumber(hasOwn(src, 'blurPx') ? src.blurPx : (base ? base.blurPx : 0), 0, 24, base ? base.blurPx : 0, 0);
  const focalMode = pickAllowedStr(hasOwn(src, 'focalMode') ? src.focalMode : '', ALLOWED_FOCAL_MODES, base && ALLOWED_FOCAL_MODES.has(base.focalMode) ? base.focalMode : 'auto');
  const depthSandwich = normalizeDepthSandwich(hasOwn(src, 'depthSandwich') ? src.depthSandwich : undefined, base ? normalizeDepthSandwich(base.depthSandwich, 'auto') : 'auto');
  const selectedSwatchIndex = clampNumber(hasOwn(src, 'selectedSwatchIndex') ? src.selectedSwatchIndex : (base ? base.selectedSwatchIndex : 0), 0, 3, base ? base.selectedSwatchIndex : 0, 0);
  const customized = hasOwn(src, 'customized') ? Boolean(src.customized) : (base ? Boolean(base.customized) : false);
  const rawTs = hasOwn(src, 'updatedAt') ? Number(src.updatedAt) : NaN;
  const updatedAt = Number.isFinite(rawTs) && rawTs > 0 ? Math.floor(rawTs) : (base && Number.isFinite(base.updatedAt) && base.updatedAt > 0 ? Math.floor(base.updatedAt) : Date.now());
  return { stage, directorMood, exposure, blurPx, focalMode, depthSandwich, selectedSwatchIndex, customized, updatedAt };
}

export function enforceMediaRecipesLru(entries) {
  const slice = entries.length <= MAX_MEDIA_RECIPES ? entries : entries.slice().sort((a, b) => a[1].updatedAt - b[1].updatedAt).slice(-MAX_MEDIA_RECIPES);
  const out = {};
  for (const [k, v] of slice) out[k] = v;
  return out;
}

export function sanitizeMediaRecipes(rawRecipes) {
  if (!isPlainObject(rawRecipes)) return {};
  const entries = [];
  for (const key of Object.keys(rawRecipes)) {
    if (hasOwn(rawRecipes, key) && isValidMediaRecipeKey(key) && isPlainObject(rawRecipes[key])) {
      entries.push([key, sanitizeMediaRecipeEntry(rawRecipes[key])]);
    }
  }
  return enforceMediaRecipesLru(entries);
}

export function isSameSlotSource(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'builtin') return (a.builtinId || '') === (b.builtinId || '');
  if (a.kind === 'steam') return (a.steamId || '') === (b.steamId || '') && (a.mediaType || '') === (b.mediaType || '');
  return a.kind === 'local' && ((!a.path && !b.path) || (Boolean(a.path && b.path) && normalizeCmpPath(a.path) === normalizeCmpPath(b.path)));
}

export function getSlotMediaRecipeKeys(slotCfg, cfg, slotKey) {
  const out = [], s = slotCfg?.source;
  if (!s) return out;
  if (s.kind === 'steam' && s.steamId) {
    if (s.mediaType === 'scene') out.push(`steam-scene:${pickSceneId(s.sceneId, s.steamId)}`);
    out.push(`steam:${s.steamId}`);
  } else if (s.kind === 'builtin') {
    out.push(`builtin:${s.builtinId || (slotKey === 'light' ? DEFAULT_LIGHT_BUILTIN_ID : DEFAULT_DARK_BUILTIN_ID)}`);
  } else if (s.kind === 'local' && s.path) {
    const cmp = normalizeCmpPath(s.path);
    const m = (cfg.library?.recent || []).find((r) => r && r.path && normalizeCmpPath(r.path) === cmp && RECENT_ID_RE.test(r.id || ''));
    if (m) out.push(`local:${m.id}`);
    const dId = makeRecentId(s.path);
    if (dId) out.push(`local:${dId}`);
    const pk = `path:${String(s.path).toLowerCase()}`;
    if (isValidMediaRecipeKey(pk)) out.push(pk);
  }
  return out;
}

export function resolveSlotRecipe(slotCfg, cfg, slotKey) {
  const recipes = cfg?.mediaRecipes;
  if (!isPlainObject(recipes) || !slotCfg?.source) return null;
  for (const k of getSlotMediaRecipeKeys(slotCfg, cfg, slotKey)) if (hasOwn(recipes, k) && isPlainObject(recipes[k])) return recipes[k];
  return null;
}

function getExplicitSlotPatchFlags(src, slotKey, targetSlot) {
  const hasSlots = isPlainObject(src.slots);
  const sp = hasSlots && isPlainObject(src.slots[slotKey]) ? src.slots[slotKey] : null;
  const dp = hasOwn(src, 'slot') && targetSlot === slotKey ? (isPlainObject(src.patch) ? src.patch : src) : null;
  const sa = sp && isPlainObject(sp.advanced) ? sp.advanced : null, da = dp && isPlainObject(dp.advanced) ? dp.advanced : null;
  const top = !hasSlots && !hasOwn(src, 'slot') && targetSlot === slotKey;
  const hasSD = (k) => Boolean((sp && hasOwn(sp, k)) || (dp && hasOwn(dp, k)));
  const hasAdv = (k) => Boolean((sa && hasOwn(sa, k)) || (da && hasOwn(da, k)));
  return {
    stage: hasSD('stage') || (top && hasOwn(src, 'stage')),
    directorMood: hasSD('directorMood') || (top && hasOwn(src, 'directorMood')),
    exposure: hasSD('exposure') || (!hasSlots && targetSlot === slotKey && hasOwn(src, 'opacity')),
    blurPx: hasSD('blurPx') || (!hasSlots && targetSlot === slotKey && hasOwn(src, 'blurPx')),
    focalMode: hasAdv('focalMode'), depthSandwich: hasAdv('depthSandwich'), selectedSwatchIndex: hasAdv('selectedSwatchIndex'),
  };
}

export function mergeRecipesPatch(nextCfg, src) {
  if (isPlainObject(src.mediaRecipes)) {
    const working = new Map();
    for (const k of Object.keys(nextCfg.mediaRecipes || {})) {
      if (hasOwn(nextCfg.mediaRecipes, k) && isValidMediaRecipeKey(k)) working.set(k, { ...nextCfg.mediaRecipes[k] });
    }
    for (const rawKey of Object.keys(src.mediaRecipes)) {
      if (!hasOwn(src.mediaRecipes, rawKey) || !isValidMediaRecipeKey(rawKey)) continue;
      const rawVal = src.mediaRecipes[rawKey];
      if (rawVal === null) {
        working.delete(rawKey);
      } else if (isPlainObject(rawVal)) {
        const existing = working.get(rawKey) || null;
        working.delete(rawKey);
        working.set(rawKey, sanitizeMediaRecipeEntry(hasOwn(rawVal, 'updatedAt') ? rawVal : { ...rawVal, updatedAt: Date.now() }, existing));
      }
    }
    nextCfg.mediaRecipes = enforceMediaRecipesLru([...working.entries()]);
  }
  if (hasOwn(src, 'resetRecipeKey') && typeof src.resetRecipeKey === 'string') {
    const resetKey = src.resetRecipeKey.trim();
    if (isValidMediaRecipeKey(resetKey) && hasOwn(nextCfg.mediaRecipes, resetKey)) delete nextCfg.mediaRecipes[resetKey];
    if (resetKey) nextCfg.mediaPresets = deleteMediaPreset(nextCfg.mediaPresets, [resetKey]).mediaPresets;
  }
}

export function applySourceSwitchRecipesAndReset(nextCfg, src, prevSlotSources, targetSlot) {
  for (const key of ['dark', 'light']) {
    if (isSameSlotSource(prevSlotSources[key], nextCfg.slots[key].source)) continue;
    const ex = getExplicitSlotPatchFlags(src, key, targetSlot);
    const matched = resolveSlotRecipe(nextCfg.slots[key], nextCfg, key);
    const sl = nextCfg.slots[key];
    if (matched && matched.customized === true) {
      if (!ex.stage) sl.stage = matched.stage;
      if (!ex.directorMood) sl.directorMood = matched.directorMood;
      if (!ex.exposure) sl.exposure = matched.exposure;
      if (!ex.blurPx) sl.blurPx = matched.blurPx;
      if (!ex.focalMode) sl.advanced.focalMode = matched.focalMode;
      if (!ex.depthSandwich) sl.advanced.depthSandwich = matched.depthSandwich;
      if (!ex.selectedSwatchIndex) sl.advanced.selectedSwatchIndex = matched.selectedSwatchIndex;
    } else if (!ex.blurPx) sl.blurPx = 0;
  }
  if (!hasOwn(src, 'resetRecipeKey') || typeof src.resetRecipeKey !== 'string') return;
  const resetKey = src.resetRecipeKey.trim();
  if (!isValidMediaRecipeKey(resetKey)) return;
  const rv = isPlainObject(src.resetSlotValues) ? src.resetSlotValues : null;
  const ra = rv && isPlainObject(rv.advanced) ? rv.advanced : null;
  const pickRv = (k) => (rv && hasOwn(rv, k) ? rv[k] : (ra && hasOwn(ra, k) ? ra[k] : undefined));
  for (const key of ['dark', 'light']) {
    const slotForMatch = key === 'light' && nextCfg.syncLightDarkSlot ? nextCfg.slots.dark : nextCfg.slots[key];
    if (!getSlotMediaRecipeKeys(slotForMatch, nextCfg, key).some((k) => k === resetKey || (k.startsWith('path:') && resetKey.startsWith('path:') && k.toLowerCase() === resetKey.toLowerCase()))) continue;
    const ex = getExplicitSlotPatchFlags(src, key, targetSlot), sl = nextCfg.slots[key];
    if (!ex.stage && rv && hasOwn(rv, 'stage')) sl.stage = pickAllowedStr(rv.stage, ALLOWED_STAGES, sl.stage);
    if (!ex.directorMood) sl.directorMood = pickAllowedStr(rv && hasOwn(rv, 'directorMood') ? rv.directorMood : '', ALLOWED_DIRECTOR_MOODS, 'auto');
    if (!ex.exposure && rv && hasOwn(rv, 'exposure')) sl.exposure = clampNumber(rv.exposure, 0.05, 0.95, sl.exposure, 2);
    if (!ex.blurPx) sl.blurPx = rv && hasOwn(rv, 'blurPx') ? clampNumber(rv.blurPx, 0, 24, 0, 0) : 0;
    if (!ex.focalMode) sl.advanced.focalMode = pickAllowedStr(pickRv('focalMode') ?? '', ALLOWED_FOCAL_MODES, 'auto');
    if (!ex.depthSandwich) sl.advanced.depthSandwich = normalizeDepthSandwich(pickRv('depthSandwich'), 'auto');
    if (!ex.selectedSwatchIndex) sl.advanced.selectedSwatchIndex = clampNumber(pickRv('selectedSwatchIndex') ?? 0, 0, 3, 0, 0);
  }
}
