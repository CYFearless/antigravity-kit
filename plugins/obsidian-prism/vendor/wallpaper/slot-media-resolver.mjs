import path from 'node:path';
import {
  MAX_BLOB_FALLBACK_BYTES,
  MAX_COMPANION_DEPTH_BYTES,
  WORKSHOP_ID_RE,
  findCompanionDepthAssets,
  hasOwn,
  isStrictlyWithinDir,
  realpathNativeCleanSync,
  validateWallpaperMediaPath,
} from './media-security.mjs';
import { validateBakedSceneVideoPath, readBlobFileAsync } from './media-stream.mjs';
import { resolveAuthorizedSteamItem, validateSteamRootPath } from './steam-connector.mjs';

export function createSlotMediaResolver(deps = {}) {
  const {
    validateOpts, renderedCacheDir, getConfig, getSteamCache, isPathUnderRenderedCache,
    slotMedia, setActiveMedia, setMediaError, streamCtrl, fsPromisesImpl, isDisposed,
    disposedError, fail,
  } = deps;

  function withCompanions(media, options = validateOpts) {
    if (!media?.realPath) return media;
    const companions = findCompanionDepthAssets(media.realPath, options);
    return {
      ...media,
      companionFg: companions.fg ? { ...companions.fg, maxBytes: MAX_COMPANION_DEPTH_BYTES } : null,
      companionDepth: companions.depth ? { ...companions.depth, maxBytes: MAX_COMPANION_DEPTH_BYTES } : null,
    };
  }

  function validateSlotSource(slotCfg) {
    const source = slotCfg?.source;
    if (!source || source.kind === 'builtin') return { ok: true, media: null };
    if (source.kind === 'local') {
      if (!source.path) return { ok: true, media: null };
      const checked = validateWallpaperMediaPath(source.path, validateOpts);
      return checked.ok ? { ok: true, media: withCompanions(checked) } : fail(checked.code, checked.error);
    }
    if (source.kind !== 'steam') return { ok: true, media: null };
    if ((source.bakedScene === true || isPathUnderRenderedCache(source.path)) && source.path) {
      const checked = validateBakedSceneVideoPath(source.path, renderedCacheDir, validateOpts);
      return checked.ok
        ? { ok: true, media: { ...checked, companionFg: null, companionDepth: null } }
        : fail(checked.code, checked.error);
    }
    const authorizedRoot = getConfig().steam?.authorizedRoot || '';
    if (!authorizedRoot || !WORKSHOP_ID_RE.test(source.steamId || '')) {
      return fail('steam-not-authorized', 'Steam workshop root is not authorized');
    }
    const rootCheck = validateSteamRootPath(authorizedRoot, validateOpts);
    if (!rootCheck.ok) return fail(rootCheck.code, rootCheck.error);
    let itemDir;
    try { itemDir = realpathNativeCleanSync(path.join(rootCheck.realPath, source.steamId)); }
    catch { return fail('file-not-found', 'Steam workshop item directory not found'); }
    if (!isStrictlyWithinDir(itemDir, rootCheck.realPath)) {
      return fail('path-outside-root', 'Steam workshop item escapes authorized root');
    }
    const itemOptions = { ...validateOpts, expectedRootDir: itemDir };
    if (source.mediaType === 'scene' || slotCfg?.mediaType === 'live-scene') {
      let preview = null;
      if (source.path) {
        const checked = validateWallpaperMediaPath(source.path, itemOptions);
        if (checked.ok && checked.mediaType === 'image') preview = checked;
      }
      if (!preview) {
        const item = resolveAuthorizedSteamItem(getSteamCache(), authorizedRoot, source.steamId, validateOpts);
        if (item.ok && item.internal?.preview?.realPath) preview = item.internal.preview;
      }
      if (slotCfg?.mediaType === 'live-scene') {
        return preview
          ? { ok: true, media: withCompanions({ ...preview, expectedRootDir: itemDir, sceneId: source.steamId, liveScene: true }, itemOptions) }
          : { ok: true, media: null };
      }
      return preview
        ? { ok: true, media: withCompanions({ ...preview, expectedRootDir: itemDir, sceneId: source.steamId, scenePendingBake: true }, itemOptions) }
        : fail('scene-preview-missing', 'Steam scene preview image not found');
    }
    if (!source.path) return fail('file-not-found', 'Steam workshop media path missing');
    const checked = validateWallpaperMediaPath(source.path, itemOptions);
    return checked.ok
      ? { ok: true, media: withCompanions({ ...checked, expectedRootDir: itemDir }, itemOptions) }
      : fail(checked.code, checked.error);
  }

  function refreshSlotMedia(targetConfig = getConfig()) {
    let firstError = '';
    const slotConfig = targetConfig.slots?.dark;
    const checked = validateSlotSource(slotConfig);
    slotMedia.light = null;
    if (checked.ok) {
      slotMedia.dark = checked.media;
      if (checked.media && slotConfig.source.path !== checked.media.realPath) slotConfig.source.path = checked.media.realPath;
      if (checked.media?.isBakedSceneVideo && slotConfig.source?.kind === 'steam') {
        slotConfig.source.bakedScene = true;
        delete slotConfig.source.scenePendingBake;
      }
    } else {
      slotMedia.dark = null;
      firstError = checked.code || 'invalid-media';
    }
    const activeMedia = slotMedia.dark || null;
    setActiveMedia(activeMedia);
    setMediaError(firstError);
    if (activeMedia) {
      targetConfig.mediaPath = activeMedia.realPath;
      targetConfig.path = activeMedia.realPath;
      targetConfig.mediaType = activeMedia.mediaType;
    } else if (targetConfig.slots?.dark?.source?.kind === 'builtin') {
      targetConfig.mediaPath = '';
      targetConfig.path = '';
      targetConfig.mediaType = '';
    }
  }

  async function getMediaBlob(payload = {}) {
    if (isDisposed()) return disposedError();
    const config = getConfig();
    const slotTarget = (hasOwn(payload, 'slot') ? (config.slots?.dark?.source?.path || '') : config.mediaPath)
      || config.slots?.dark?.source?.path || '';
    if (typeof payload?.mediaPath === 'string' && payload.mediaPath.trim() && slotTarget) {
      const requestedPath = path.resolve(payload.mediaPath.trim());
      const activePath = path.resolve(slotTarget);
      if (requestedPath !== activePath) {
        let samePath = false;
        try { samePath = realpathNativeCleanSync(requestedPath) === realpathNativeCleanSync(activePath); } catch {}
        if (!samePath) return fail('media-path-mismatch', 'Requested blob path does not match active wallpaper');
      }
    }
    if (!slotTarget) return fail('no-media-configured', 'No wallpaper media configured');
    const checked = validateWallpaperMediaPath(slotTarget, validateOpts);
    if (!checked.ok) return fail(checked.code, checked.error);
    if (checked.mediaType !== 'image') return fail('blob-image-only', 'Blob fallback only supports static images <= 8 MB; use local HTTP stream for video');
    if (checked.size > MAX_BLOB_FALLBACK_BYTES) {
      return fail('blob-size-limit-exceeded', `Image exceeds ${MAX_BLOB_FALLBACK_BYTES} bytes Blob fallback limit`, {
        maxBytes: MAX_BLOB_FALLBACK_BYTES, size: checked.size,
      });
    }
    const requestRev = streamCtrl.getRev();
    const requestKey = `${requestRev}:${checked.realPath}`;
    const active = deps.getBlobInFlight();
    if (active?.key === requestKey) return active.promise;
    const previous = active ? active.promise : null;
    const entry = { key: requestKey, rev: requestRev, promise: null };
    entry.promise = (async () => {
      if (previous) { try { await previous; } catch {} }
      return isDisposed() ? disposedError() : readBlobFileAsync(checked, requestRev, fsPromisesImpl, validateOpts);
    })().finally(() => { if (deps.getBlobInFlight() === entry) deps.setBlobInFlight(null); });
    deps.setBlobInFlight(entry);
    return entry.promise;
  }

  return { validateSlotSource, refreshSlotMedia, getMediaBlob };
}
