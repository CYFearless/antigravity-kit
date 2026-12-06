import { hasOwn, isPlainObject } from './media-security.mjs';
import { getSlotMediaRecipeKeys, isSameSlotSource } from './recipe-store.mjs';
import {
  applyPresetToSlotAndConfig,
  buildPresetFromSlotAndConfig,
  deleteMediaPreset,
  getSmartDefaultPreset,
  resolveMediaPresetByKeys,
  upsertMediaPreset,
} from './media-preset-store.mjs';

export function keyMatches(target, candidates) {
  if (!target || !Array.isArray(candidates)) return false;
  const lower = target.startsWith('path:') ? target.toLowerCase() : target;
  return candidates.some((candidate) => candidate === target
    || (candidate.startsWith('path:') && target.startsWith('path:') && candidate.toLowerCase() === lower));
}

export function applyMediaPresetsLifecycle(nextCfg, src, prevSources, targetSlot, mirrorKey, getExplicitTuningFlags, getCanonicalKey) {
  const slots = ['dark', 'light'];
  const resetKey = hasOwn(src, 'resetRecipeKey') && typeof src.resetRecipeKey === 'string' ? src.resetRecipeKey.trim() : '';
  if (resetKey) {
    const purge = [resetKey];
    for (const key of slots) {
      const candidates = getSlotMediaRecipeKeys(nextCfg.slots[key], nextCfg, key);
      if (keyMatches(resetKey, candidates)) purge.push(...candidates);
    }
    nextCfg.mediaPresets = deleteMediaPreset(nextCfg.mediaPresets, purge).mediaPresets;
  }
  for (const key of slots) {
    const slot = nextCfg.slots[key];
    const candidates = getSlotMediaRecipeKeys(slot, nextCfg, key);
    const canonicalKey = getCanonicalKey(slot, nextCfg, key);
    if (!canonicalKey) continue;
    const explicit = getExplicitTuningFlags(src, key, targetSlot);
    const isReset = Boolean(resetKey && keyMatches(resetKey, candidates));
    if (!isSameSlotSource(prevSources[key], slot.source)) {
      const hit = resolveMediaPresetByKeys(nextCfg.mediaPresets, candidates);
      if (hit && !isReset) {
        applyPresetToSlotAndConfig(slot, nextCfg, hit.preset, key, explicit, key === mirrorKey);
        nextCfg.mediaPresets = upsertMediaPreset(nextCfg.mediaPresets, explicit.any ? canonicalKey : hit.key,
          explicit.any ? buildPresetFromSlotAndConfig(slot, nextCfg, key, hit.preset) : { ...hit.preset }, key);
      } else {
        if (!candidates.some((candidate) => hasOwn(nextCfg.mediaRecipes, candidate) && nextCfg.mediaRecipes[candidate]?.customized === true)) {
          applyPresetToSlotAndConfig(slot, nextCfg, getSmartDefaultPreset(key), key, explicit, key === mirrorKey);
        }
        if (explicit.any && !isReset) {
        nextCfg.mediaPresets = upsertMediaPreset(nextCfg.mediaPresets, canonicalKey,
          buildPresetFromSlotAndConfig(slot, nextCfg, key, null), key);
        }
      }
    } else if (explicit.any && !isReset) {
      const hit = resolveMediaPresetByKeys(nextCfg.mediaPresets, candidates);
      nextCfg.mediaPresets = upsertMediaPreset(nextCfg.mediaPresets, hit ? hit.key : canonicalKey,
        buildPresetFromSlotAndConfig(slot, nextCfg, key, hit ? hit.preset : null), key);
    }
  }
}
