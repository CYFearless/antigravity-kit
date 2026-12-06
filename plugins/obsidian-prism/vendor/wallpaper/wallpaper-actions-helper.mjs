// Obsidian Prism Channel 7 原生选图、Steam 授权扫描与媒体库操作助手（从 wallpaper-service.mjs 拆分）
import { randomUUID } from 'node:crypto';
import { decodeBase64Utf8Path, resolveWindowsWatcherExePath } from '../../src/security/win-picker.mjs';
import {
  CONTROL_CHAR_RE, RECENT_ID_RE, clampNumber, execFilePromise, hasOwn, isPlainObject, validateWallpaperMediaPath,
} from './media-security.mjs';
import { DEFAULT_WALLPAPER_CONFIG_V2, MAX_FAVORITE_ITEMS, MAX_RECENT_ITEMS, getSlotMediaRecipeKeys, sanitizeSlotConfig, sanitizeStoredConfig } from './recipe-store.mjs';
import {
  applyPresetToSlotAndConfig, deleteMediaPreset, getSmartDefaultPreset, isValidMediaPresetKey,
} from './media-preset-store.mjs';
import { createEmptySteamCache, scanSteamWorkshopDir, validateSteamRootPath } from './steam-connector.mjs';
import { keyMatches } from './media-preset-lifecycle.mjs';

const WIN_FILTER = 'Wallpapers (*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif;*.mp4;*.webm)|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif;*.mp4;*.webm|Images (*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif)|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.avif|Videos (*.mp4;*.webm)|*.mp4;*.webm';
const MAC_SCRIPT = 'POSIX path of (choose file with prompt "Select Wallpaper" of type {"public.jpeg", "public.png", "public.webp", "com.compuserve.gif", "public.avif", "public.mpeg-4", "org.webmproject.webm"})';
const SLOTS = ['dark', 'light'];
const SLOT_OPTICS = new Set(['directorMood', 'stage', 'fit', 'exposure', 'blurPx', 'scale', 'sat', 'focalX', 'focalY', 'dimOverlay', 'convOverlay']);
const GLOBAL_OPTICS = new Set(['adaptiveTint', 'pauseOnBlur']);

/** 创建本地壁纸与媒体库 RPC 动作处理器。 */
export function createWallpaperActionsHelper(deps) {
  const {
    opts, platform, execFileImpl, validateOpts, builtinSrc, targetSlotOf, resolveHostTheme,
    enqueueWrite, bumpSwitchEpoch, isDisposed, disposedErr, fail, failCfg, writeOrFail,
    getConfig, setConfig, getSteamCache, setSteamCache, getLiveSceneState, getSteamSummary,
    getConfigSync, slotFields, refreshSlotMedia, resetSlotMedia, stopLiveSceneIfActive,
    syncStream, hasExtMedia, streamCtrl, savePatchUnlocked, resolveCanonKey,
  } = deps;

  let pickInFlight = null;
  let activePicker = null;
  const recentUndo = new Map();

  function killPicker() {
    const ch = activePicker;
    activePicker = null;
    if (!ch) return;
    try { if (typeof ch.kill === 'function' && !ch.killed) ch.kill('SIGTERM'); }
    catch { try { if (typeof ch.kill === 'function') ch.kill(); } catch {} }
  }

  function finalizePickedPath(pickedRaw, payload = {}, hookTheme = '') {
    bumpSwitchEpoch();
    return enqueueWrite(async () => {
      if (isDisposed()) return disposedErr();
      const chk = validateWallpaperMediaPath(pickedRaw, validateOpts);
      if (!chk.ok) return failCfg(chk.code, chk.error);
      if (payload?.apply === false) {
        return { ok: true, canceled: false, path: chk.realPath, mediaType: chk.mediaType, mimeType: chk.mimeType, config: getConfigSync() };
      }
      const slotKey = targetSlotOf(payload), hostTheme = resolveHostTheme(payload, hookTheme), cfg = getConfig();
      const saved = await savePatchUnlocked(
        { slotKey, mediaPath: chk.realPath, enabled: payload?.autoEnable !== false ? true : cfg.enabled },
        { rotateOnPathChange: true, activeTheme: hostTheme || slotKey }
      );
      return { ...saved, canceled: false, path: chk.realPath, mediaType: chk.mediaType, mimeType: chk.mimeType };
    });
  }

  async function runPickMediaNative(payload = {}, hookTheme = '') {
    if (isDisposed()) return disposedErr();
    const manual = () => failCfg('manual-input-required', 'manual-input-required', undefined, { manualRequired: true });
    if (typeof opts.pickMediaImpl === 'function') {
      const c = await opts.pickMediaImpl(payload);
      if (isDisposed()) return disposedErr();
      if (!c || c.canceled) return { ok: true, canceled: true, config: getConfigSync() };
      return c.manualRequired ? manual() : finalizePickedPath(c.path, payload, hookTheme);
    }
    if (platform !== 'win32' && platform !== 'darwin') return manual();
    const track = (sp, fin) => {
      if (sp) { if (isDisposed()) { try { if (typeof sp.kill === 'function' && !sp.killed) sp.kill('SIGTERM'); } catch {} return; } activePicker = sp; }
      else if (fin && activePicker === fin) activePicker = null;
    };
    let picked = '';
    if (platform === 'win32') {
      const exe = resolveWindowsWatcherExePath(hasOwn(opts, 'watcherExePath') ? { watcherExePath: opts.watcherExePath } : { env: opts.env || process.env, rootDir: opts.rootDir });
      if (!exe) return manual();
      try {
        const { stdout } = await execFilePromise(exe, ['--pick-file', '--base64', '--title', 'Select Wallpaper (Image / Video)', '--filter', WIN_FILTER], { encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 }, execFileImpl, track);
        picked = decodeBase64Utf8Path(stdout);
      } catch (err) { return isDisposed() ? disposedErr() : failCfg('picker-failed', String(err?.message || 'File dialog failed')); }
    } else {
      try {
        const { stdout } = await execFilePromise('osascript', ['-e', MAC_SCRIPT], { encoding: 'utf8', timeout: 120000, maxBuffer: 1024 * 1024 }, execFileImpl, track);
        picked = stdout.trim();
      } catch (err) {
        if (isDisposed()) return disposedErr();
        if (/-128\b|user canceled/i.test(`${err?.stderr || ''} ${err?.message || ''}`)) return { ok: true, canceled: true, config: getConfigSync() };
        return failCfg('picker-failed', String(err?.message || 'File dialog failed'));
      }
    }
    return isDisposed() ? disposedErr() : (picked ? finalizePickedPath(picked, payload, hookTheme) : { ok: true, canceled: true, config: getConfigSync() });
  }

  function pickMediaNative(payload = {}, hookTheme = '') {
    if (isDisposed()) return Promise.resolve(disposedErr());
    if (pickInFlight) return pickInFlight;
    const p = runPickMediaNative(payload, hookTheme).finally(() => { if (pickInFlight === p) pickInFlight = null; });
    pickInFlight = p;
    return p;
  }

  function authorizeSteamRoot(rawPath) {
    bumpSwitchEpoch();
    return enqueueWrite(async () => {
      if (isDisposed()) return disposedErr();
      const trimmed = typeof rawPath === 'string' ? rawPath.trim() : '';
      const nextCfg = sanitizeStoredConfig(getConfig());
      if (!trimmed) {
        nextCfg.steam.authorizedRoot = '';
        for (const k of SLOTS) if (nextCfg.slots[k].source.kind === 'steam') { nextCfg.slots[k].source = builtinSrc(k); delete nextCfg.slots[k].mediaType; resetSlotMedia(k); }
        const wErr = writeOrFail(nextCfg); if (wErr) return wErr;
        setConfig(nextCfg); refreshSlotMedia(nextCfg); setSteamCache(createEmptySteamCache());
        await stopLiveSceneIfActive({ closeWeWindow: true });
        if (!nextCfg.enabled) await streamCtrl.stopServerSync();
        else if (!hasExtMedia()) streamCtrl.deactivateMedia();
        return { ok: true, authorizedRoot: '', config: getConfigSync(), steam: getSteamSummary(), serverRunning: streamCtrl.isRunning() };
      }
      const chk = validateSteamRootPath(trimmed, validateOpts);
      if (!chk.ok) return failCfg(chk.code, chk.error, undefined, { steam: getSteamSummary() });
      nextCfg.steam.authorizedRoot = chk.realPath;
      const wErr = writeOrFail(nextCfg); if (wErr) return wErr;
      setConfig(nextCfg);
      if (getSteamCache().root !== chk.realPath) setSteamCache(createEmptySteamCache());
      return { ok: true, authorizedRoot: chk.realPath, config: getConfigSync(), steam: getSteamSummary() };
    });
  }

  function scanSteamLibrary() {
    if (isDisposed()) return disposedErr();
    const authRoot = getConfig().steam?.authorizedRoot || '';
    if (!authRoot) return fail('steam-not-authorized', 'Steam workshop library is not authorized', { root: '', items: [], stats: { total: 0, video: 0, scene: 0, web: 0, filtered: 0 } });
    const sc = scanSteamWorkshopDir(authRoot, validateOpts);
    if (!sc.ok) return fail(sc.code, sc.error, { root: sc.root, items: [], stats: sc.stats });
    setSteamCache({ root: sc.root, items: sc.items, internalMap: sc.internalMap, stats: sc.stats, scannedAt: Date.now() });
    return { ok: true, root: sc.root, items: sc.items, stats: sc.stats };
  }

  function toggleFavorite(payload = {}) {
    return enqueueWrite(() => {
      const key = String(payload.key || payload.id || '').trim();
      if (!key || key.length > 128 || CONTROL_CHAR_RE.test(key)) return failCfg('invalid-favorite-key', 'Invalid favorite key');
      const nextCfg = sanitizeStoredConfig(getConfig()), list = [...(nextCfg.library?.favorites || [])], idx = list.indexOf(key), fav = idx < 0;
      if (fav) list.unshift(key); else list.splice(idx, 1);
      nextCfg.library.favorites = list.slice(0, MAX_FAVORITE_ITEMS);
      const wErr = writeOrFail(nextCfg); if (wErr) return wErr;
      setConfig(nextCfg);
      return { ok: true, key, favorited: fav, favorites: [...nextCfg.library.favorites], config: getConfigSync() };
    });
  }

  function removeRecent(payload = {}) {
    return enqueueWrite(() => {
      const id = String(payload.id || '').trim();
      if (!RECENT_ID_RE.test(id)) return failCfg('invalid-recent-id', 'Invalid recent media ID');
      const nextCfg = sanitizeStoredConfig(getConfig());
      const index = nextCfg.library.recent.findIndex((r) => r.id === id);
      const [entry] = index >= 0 ? nextCfg.library.recent.splice(index, 1) : [];
      const wErr = writeOrFail(nextCfg); if (wErr) return wErr;
      setConfig(nextCfg);
      let undoToken;
      if (entry) {
        undoToken = randomUUID();
        for (const [token, undo] of recentUndo) if (undo.expiresAt <= Date.now()) recentUndo.delete(token);
        if (recentUndo.size >= MAX_RECENT_ITEMS) recentUndo.delete(recentUndo.keys().next().value);
        recentUndo.set(undoToken, { entry, index, expiresAt: Date.now() + 20000 });
      }
      const config = getConfigSync();
      return { ok: true, id, removed: Boolean(entry), ...(undoToken ? { undoToken } : {}), recent: config.library.recent, config };
    });
  }

  function restoreRecent({ undoToken } = {}) {
    return enqueueWrite(() => {
      const undo = recentUndo.get(undoToken);
      if (!undo || undo.expiresAt <= Date.now()) {
        recentUndo.delete(undoToken);
        return failCfg('undo-expired', 'Recent wallpaper undo has expired');
      }
      const nextCfg = sanitizeStoredConfig(getConfig());
      if (!nextCfg.library.recent.some((item) => item.id === undo.entry.id)) {
        nextCfg.library.recent.splice(Math.min(undo.index, MAX_RECENT_ITEMS - 1), 0, undo.entry);
        nextCfg.library.recent.length = Math.min(nextCfg.library.recent.length, MAX_RECENT_ITEMS);
        const wErr = writeOrFail(nextCfg); if (wErr) return wErr;
        setConfig(nextCfg);
      }
      recentUndo.delete(undoToken);
      const config = getConfigSync();
      return { ok: true, restored: true, id: undo.entry.id, recent: config.library.recent, config };
    });
  }

  function resetOpticsField(payload = {}) {
    bumpSwitchEpoch();
    return enqueueWrite(() => {
      const slotKey = 'dark';
      const raw = typeof payload.field === 'string' ? payload.field.replace(/^wp\./, '') : '';
      const field = raw === 'opacity' ? 'exposure' : raw.replace(/^advanced\./, '');
      const defaults = sanitizeSlotConfig(DEFAULT_WALLPAPER_CONFIG_V2.slots.dark, slotKey);
      if (field === 'dimOverlay' || field === 'convOverlay') {
        return savePatchUnlocked({ slotKey, [field]: getSmartDefaultPreset(slotKey)[field] });
      }
      let patch;
      if (SLOT_OPTICS.has(field)) {
        patch = { [field]: defaults[field] ?? DEFAULT_WALLPAPER_CONFIG_V2[field] };
      } else if (hasOwn(defaults.advanced, field)) {
        patch = { advanced: { [field]: defaults.advanced[field] } };
      } else if (GLOBAL_OPTICS.has(field)) {
        return savePatchUnlocked({ slotKey, [field]: DEFAULT_WALLPAPER_CONFIG_V2[field] });
      } else {
        return failCfg('invalid-optics-field', 'Invalid wallpaper optics field', slotKey);
      }
      return savePatchUnlocked({ slotKey, patch });
    });
  }

  function clearMedia(input = {}) {
    bumpSwitchEpoch();
    return enqueueWrite(async () => {
      const nextCfg = sanitizeStoredConfig(getConfig());
      nextCfg.slots.dark.source = builtinSrc('dark');
      delete nextCfg.slots.dark.mediaType;
      if (!hasOwn(input, 'slot') || input.disable === true) nextCfg.enabled = false;
      if (!hasOwn(input, 'slot')) {
        nextCfg.mediaPath = ''; nextCfg.path = ''; nextCfg.mediaType = '';
        nextCfg.slots.light.source = builtinSrc('light');
        delete nextCfg.slots.light.mediaType;
      }
      refreshSlotMedia(nextCfg);
      const wErr = writeOrFail(nextCfg);
      if (wErr) { refreshSlotMedia(getConfig()); return wErr; }
      setConfig(nextCfg);
      await stopLiveSceneIfActive({ closeWeWindow: true, standby: false, reason: 'clear-media' });
      await syncStream(true);
      return { ok: true, config: getConfigSync(), steam: getSteamSummary(), serverRunning: streamCtrl.isRunning() };
    });
  }

  function resetMediaPreset(payload = {}) {
    bumpSwitchEpoch();
    return enqueueWrite(() => {
      const nextCfg = sanitizeStoredConfig(getConfig());
      const reqSlot = 'dark';
      const slot = nextCfg.slots.dark;
      const rawKey = typeof payload.mediaKey === 'string' ? payload.mediaKey.trim() : '';
      if (rawKey && !isValidMediaPresetKey(rawKey)) return failCfg('invalid-media-key', 'Invalid wallpaper mediaKey', reqSlot);
      const tKey = rawKey || resolveCanonKey(slot, nextCfg, reqSlot);
      const candidates = getSlotMediaRecipeKeys(slot, nextCfg, reqSlot);
      const matches = keyMatches(tKey, candidates);
      const purge = (matches ? [tKey, ...candidates] : [tKey]).filter(Boolean);
      const delP = deleteMediaPreset(nextCfg.mediaPresets, purge);
      nextCfg.mediaPresets = delP.mediaPresets;
      let delR = false;
      if (isPlainObject(nextCfg.mediaRecipes)) {
        for (const rk of Object.keys(nextCfg.mediaRecipes)) if (hasOwn(nextCfg.mediaRecipes, rk) && keyMatches(rk, purge)) { delete nextCfg.mediaRecipes[rk]; delR = true; }
      }
      if (matches) {
        const def = getSmartDefaultPreset(reqSlot);
        applyPresetToSlotAndConfig(slot, nextCfg, def, reqSlot, {}, true);
        Object.assign(slot.advanced, { focalMode: 'auto', depthSandwich: 'auto', selectedSwatchIndex: 0 });
        nextCfg.opacity = clampNumber(def.exposure, 0.05, 0.85, nextCfg.opacity, 2);
        nextCfg.blurPx = def.blurPx;
        nextCfg.fit = def.fit;
      }
      const wErr = writeOrFail(nextCfg, reqSlot); if (wErr) return wErr;
      setConfig(nextCfg);
      const snap = getConfigSync(reqSlot);
      return { ok: true, mediaKey: tKey, slot: reqSlot, removed: Boolean(delP.removed || delR), ...slotFields(snap), config: snap };
    });
  }

  return {
    pickMediaNative, killPicker, clearPickInFlight: () => { pickInFlight = null; },
    authorizeSteamRoot, scanSteamLibrary, toggleFavorite, removeRecent, restoreRecent, resetOpticsField, clearMedia, resetMediaPreset,
  };
}
