// Obsidian Prism WE 场景离线烘焙、模式切换（live-wgc / baked-loop）与烘焙状态 RPC 处理模块
import fs from 'node:fs';
import path from 'node:path';
import { assertNotSymlinkSync } from './fs-atomic.mjs';
import { validateBakedSceneVideoPath } from '../../vendor/wallpaper/media-stream.mjs';

const WORKSHOP_ID_RE = /^\d{1,20}$/;
const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** 创建 WE 场景烘焙与模式切换 RPC 处理器。 */
export function createWeSceneBakeHandler(deps) {
  const {
    renderedCacheDir, validateOpts, wgcRunner, weBridge, normalizeSlotName, getConfig, getConfigSync,
    isDisposed, getSceneSessionEpoch, invalidatePendingSceneOps, onRenderEnter, onRenderLeave,
    isSceneDlcInstalled, dlcErr, notSceneErr, resolveSteamSceneItem,
    buildProjectMeta, detectWeExeSafe, prepareSceneProps, inspectScenePropsAndCache, resolveSceneSize,
    buildLiveSceneDescriptor, setLiveSlotState, stopLiveBridgeClean, savePatch, pendingApplyByJobId,
  } = deps;

  const staleSessionErr = (slotKey, steamId = '', extra = {}) => (
    !isSceneDlcInstalled()
      ? dlcErr(slotKey)
      : {
          ok: false,
          code: 'scene_session_superseded',
          cancelled: true,
          error: 'Scene render superseded',
          ...(steamId ? { steamId } : {}),
          slot: slotKey,
          config: getConfigSync(slotKey),
          ...extra,
        }
  );

  function applyBakedSceneToSlot({
    workshopId = '', bakedPath = '', slot, activeTheme = 'dark', autoEnable = true,
    expectedEpoch = getSceneSessionEpoch(), keepLiveScene = false,
  } = {}) {
    const idStr = String(workshopId || '').trim(), cfg = getConfig();
    const slotKey = 'dark';
    if (isDisposed() || expectedEpoch !== getSceneSessionEpoch() || !isSceneDlcInstalled()) {
      return Promise.resolve(staleSessionErr(slotKey, WORKSHOP_ID_RE.test(idStr) ? idStr : ''));
    }
    const checked = validateBakedSceneVideoPath(bakedPath, renderedCacheDir, validateOpts);
    if (!checked.ok) return Promise.resolve({ ok: false, code: checked.code, error: checked.error, config: getConfigSync(slotKey) });
    const inferredId = WORKSHOP_ID_RE.test(idStr)
      ? idStr
      : ((/^(\d{1,20})_[a-f0-9]{12}\.mp4$/i.exec(path.basename(checked.realPath)) || [])[1] || '');
    return savePatch({
      enabled: autoEnable ? true : cfg.enabled,
      slots: {
        [slotKey]: {
          mediaType: 'video',
          source: { kind: 'steam', steamId: inferredId, path: checked.realPath, bakedScene: true, scenePendingBake: false },
        },
      },
    }, { rotateOnPathChange: true, activeTheme: 'dark', keepLiveScene, fromSceneRpc: true, expectedSceneEpoch: expectedEpoch }).then((saved) => {
      if (isDisposed() || expectedEpoch !== getSceneSessionEpoch() || !isSceneDlcInstalled()) {
        return staleSessionErr(slotKey, inferredId);
      }
      return { ...saved, steamId: inferredId, slot: slotKey, bakedScene: true, bakedPath: checked.realPath };
    });
  }

  async function handleBakeAction(act, input, ctx) {
    const { cfg, hookTheme, hostTheme, resolveTargetSlot, isActiveSlot, notifyBroadcast } = ctx;

    if (act === 'we-scene-render') {
      const capturedEpoch = getSceneSessionEpoch();
      onRenderEnter?.();
      try {
        const isStale = () => isDisposed() || capturedEpoch !== getSceneSessionEpoch() || !isSceneDlcInstalled();
        const slotKey = resolveTargetSlot();
        if (!isSceneDlcInstalled()) return dlcErr(slotKey);
        if (isStale()) return staleSessionErr(slotKey);
        const idStr = String(input.workshopId || input.steamId || input.id || '').trim();
        const item = resolveSteamSceneItem(idStr);
        if (!item.ok) return { ok: false, code: item.code, error: item.error, config: getConfigSync(slotKey) };
        if (item.info.type !== 'scene') return notSceneErr(slotKey);
        const incoming = isPlainObject(input.properties) ? input.properties : (isPlainObject(input.values) ? input.values : null);
        const weExe = await detectWeExeSafe();
        if (isStale()) return staleSessionErr(slotKey, item.id);
        const meta = buildProjectMeta(item.info.projectJsonPath, item.itemRealDir);
        const { wePayload, diffApplyProps, propsHash } = prepareSceneProps(item.id, item.info.projectJsonPath, {
          lang: input.lang || 'zh-CN', incoming, save: Boolean(incoming), weExe, projectMeta: meta,
        });
        const stopLiveAfterBake = input.stopLiveAfterBake !== false;

        if (!input.force) {
          const cachedCheck = validateBakedSceneVideoPath(path.join(renderedCacheDir, `${item.id}_${propsHash}.mp4`), renderedCacheDir, validateOpts);
          if (cachedCheck.ok) {
            const applied = await applyBakedSceneToSlot({
              workshopId: item.id, bakedPath: cachedCheck.realPath, slot: slotKey,
              activeTheme: hostTheme || slotKey, autoEnable: input.autoEnable !== false,
              expectedEpoch: capturedEpoch, keepLiveScene: !stopLiveAfterBake,
            });
            if (isStale()) return staleSessionErr(slotKey, item.id);
            if (applied.ok && stopLiveAfterBake && isActiveSlot(slotKey)) {
              await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'bake-cached' });
              if (isStale()) return staleSessionErr(slotKey, item.id);
            }
            if (applied.ok && applied.config) await notifyBroadcast(applied.config);
            return {
              ...applied, ok: Boolean(applied.ok), cached: true, status: 'completed', progress: 100,
              applied: Boolean(applied.ok), steamId: item.id, slot: slotKey,
              outputPath: cachedCheck.realPath, bakedPath: cachedCheck.realPath, propsHash, config: applied.config || getConfigSync(slotKey),
            };
          }
        }

        if (wgcRunner && typeof wgcRunner.requestBakeViaWgc === 'function') {
          let activeWgc = wgcRunner.getActiveBridge?.() || null;
          if (!activeWgc || activeWgc.workshopId !== item.id || activeWgc.state !== 'ACTIVE_STREAMING' || incoming) {
            const envInfo = await weBridge.detectEnvironment(false);
            if (isStale()) {
              if (wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-bake-session' });
              return staleSessionErr(slotKey, item.id);
            }
            const wgcReady = envInfo?.supported !== false && Boolean(envInfo?.wgcAvailable || wgcRunner.isWgcBridgeReady?.());
            if (wgcReady && envInfo?.weExe && envInfo?.ffmpegExe) {
              const sz = resolveSceneSize(input);
              const started = await wgcRunner.startLiveBridge({
                workshopId: item.id, projectJsonPath: item.info.projectJsonPath, weExe: envInfo.weExe, ffmpegExe: envInfo.ffmpegExe,
                preferredEncoder: envInfo.preferredEncoder || 'libx264', width: sz.width, height: sz.height, fps: input.fps || 60,
                x: input.x ?? -32000, y: input.y ?? -32000,
                savedProps: diffApplyProps, ...(Object.keys(diffApplyProps).length > 0 ? { wePayload: diffApplyProps } : {}), windowTitle: input.windowTitle,
              });
              if (isStale()) {
                if (started?.ok || wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-bake-session' });
                return staleSessionErr(slotKey, item.id);
              }
              if (started?.ok) activeWgc = wgcRunner.getActiveBridge?.() || { workshopId: item.id, switchSeq: started.switchSeq };
            }
          }
          if (activeWgc && activeWgc.workshopId === item.id) {
            try { fs.mkdirSync(renderedCacheDir, { recursive: true, mode: 0o700 }); assertNotSymlinkSync(renderedCacheDir, 'render cache dir'); } catch {}
            const wgcOutPath = path.join(renderedCacheDir, `${item.id}_${propsHash}.mp4`);
            const preBakeSeq = activeWgc.switchSeq;
            const wgcBake = await wgcRunner.requestBakeViaWgc({
              outputPath: wgcOutPath, durationSec: input.durationSec || 15,
              onProgress: typeof input.onProgress === 'function' ? input.onProgress : undefined,
            });
            const postWgc = wgcRunner.getActiveBridge?.();
            const sameBakeSession = !isStale() && postWgc?.workshopId === item.id && postWgc?.switchSeq === preBakeSeq;
            if (isStale() || !sameBakeSession) {
              if (wgcBake?.ok || wgcBake?.outputPath) {
                try { fs.rmSync(wgcBake.outputPath || wgcOutPath, { force: true }); } catch {}
              }
              if (wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-bake-session' });
              return staleSessionErr(slotKey, item.id);
            }
            if (wgcBake?.ok) {
              const finalPath = wgcBake.outputPath || wgcOutPath;
              if (stopLiveAfterBake && isActiveSlot(slotKey)) {
                await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'bake-done' });
                if (isStale()) {
                  try { fs.rmSync(finalPath, { force: true }); } catch {}
                  return staleSessionErr(slotKey, item.id);
                }
              }
              const applied = await applyBakedSceneToSlot({
                workshopId: item.id, bakedPath: finalPath, slot: slotKey,
                activeTheme: hostTheme || slotKey, autoEnable: input.autoEnable !== false,
                expectedEpoch: capturedEpoch, keepLiveScene: !stopLiveAfterBake || !isActiveSlot(slotKey),
              });
              if (isStale()) {
                if (wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-bake-session' });
                return staleSessionErr(slotKey, item.id);
              }
              if (applied.ok) {
                const latestCfg = applied.config || getConfigSync(slotKey);
                await notifyBroadcast(latestCfg);
                return {
                  ...applied, ok: true, via: 'wgc', cached: false, status: 'completed', progress: 100,
                  applied: true, steamId: item.id, slot: slotKey, outputPath: finalPath, bakedPath: finalPath,
                  propsHash, bytes: wgcBake.bytes || 0, config: latestCfg,
                };
              }
            }
            if (wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false });
            if (isStale()) return staleSessionErr(slotKey, item.id);
          }
        }

        const renderRes = await weBridge.startSceneRender({
          workshopId: item.id, projectJsonPath: item.info.projectJsonPath, properties: wePayload,
          width: input.width, height: input.height, fps: input.fps, durationSec: input.durationSec,
          captureMode: input.captureMode, force: Boolean(input.force), windowTitle: input.windowTitle,
        });
        if (isStale()) {
          try { await weBridge.cancelRender?.(); } catch {}
          if (wgcRunner?.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-bake-session' });
          return staleSessionErr(slotKey, item.id);
        }
        if (!renderRes || !renderRes.ok) {
          return { ...(renderRes || { ok: false, error: 'scene-render-failed' }), steamId: item.id, slot: slotKey, config: getConfigSync(slotKey) };
        }
        if (renderRes.cached && renderRes.status === 'completed' && renderRes.outputPath) {
          const applied = await applyBakedSceneToSlot({
            workshopId: item.id, bakedPath: renderRes.outputPath, slot: slotKey,
            activeTheme: hostTheme || slotKey, autoEnable: input.autoEnable !== false,
            expectedEpoch: capturedEpoch, keepLiveScene: !stopLiveAfterBake,
          });
          if (isStale()) return staleSessionErr(slotKey, item.id);
          if (applied.ok && stopLiveAfterBake && isActiveSlot(slotKey)) {
            await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'bake-cached' });
            if (isStale()) return staleSessionErr(slotKey, item.id);
          }
          if (applied.ok && applied.config) await notifyBroadcast(applied.config);
          return {
            ...renderRes, ...applied, ok: Boolean(applied.ok), applied: Boolean(applied.ok),
            steamId: item.id, slot: slotKey, bakedPath: renderRes.outputPath, propsHash: renderRes.propsHash,
            config: applied.config || getConfigSync(slotKey),
          };
        }
        if (renderRes.jobId) {
          const applyPromise = weBridge.waitForRender(renderRes.jobId).then(async (done) => {
            if (isStale() || !done || done.status !== 'completed' || !done.outputPath) return null;
            const applied = await applyBakedSceneToSlot({
              workshopId: item.id, bakedPath: done.outputPath, slot: slotKey,
              activeTheme: hostTheme || slotKey, autoEnable: input.autoEnable !== false,
              expectedEpoch: capturedEpoch, keepLiveScene: !stopLiveAfterBake,
            });
            if (isStale()) return null;
            if (applied?.ok && stopLiveAfterBake && isActiveSlot(slotKey)) {
              await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'bake-done' });
              if (isStale()) return null;
            }
            if (applied?.ok && applied.config) await notifyBroadcast(applied.config);
            return applied;
          }).catch(() => null).finally(() => {
            if (pendingApplyByJobId.get(renderRes.jobId) === applyPromise) pendingApplyByJobId.delete(renderRes.jobId);
          });
          pendingApplyByJobId.set(renderRes.jobId, applyPromise);
        }
        return { ...renderRes, steamId: item.id, slot: slotKey, applied: false, config: getConfigSync(slotKey) };
      } finally {
        onRenderLeave?.();
      }
    }

    if (act === 'we-scene-switch-mode') {
      const capturedEpoch = typeof invalidatePendingSceneOps === 'function'
        ? invalidatePendingSceneOps()
        : getSceneSessionEpoch();
      const isStale = () => isDisposed() || capturedEpoch !== getSceneSessionEpoch() || !isSceneDlcInstalled();
      const slotKey = resolveTargetSlot();
      if (!isSceneDlcInstalled()) return dlcErr(slotKey);
      if (isStale()) return staleSessionErr(slotKey);
      const mode = String(input.mode || input.engineMode || '').trim().toLowerCase();
      if (mode !== 'live-wgc' && mode !== 'baked-loop') {
        return { ok: false, code: 'invalid-scene-mode', error: 'Scene mode must be live-wgc or baked-loop', config: getConfigSync(slotKey) };
      }
      const fallbackId = cfg?.slots?.[slotKey]?.source?.kind === 'steam'
        ? (cfg.slots[slotKey].source.steamId || '')
        : (wgcRunner?.getActiveBridge?.()?.workshopId || '');
      const idStr = String(input.workshopId || input.steamId || input.id || fallbackId || '').trim();
      const item = resolveSteamSceneItem(idStr);
      if (!item.ok) return { ok: false, code: item.code, error: item.error, config: getConfigSync(slotKey) };
      if (item.info.type !== 'scene') return notSceneErr(slotKey);
      const incoming = isPlainObject(input.properties) ? input.properties : (isPlainObject(input.values) ? input.values : null);
      const meta = buildProjectMeta(item.info.projectJsonPath, item.itemRealDir);

      if (mode === 'live-wgc') {
        const activeEffSlot = 'dark';
        const isSlotActive = (input.autoEnable !== false ? true : Boolean(cfg.enabled)) && slotKey === activeEffSlot;
        if (!isSlotActive) {
          const saved = await savePatch({
            enabled: input.autoEnable !== false ? true : cfg.enabled,
            slots: {
              [slotKey]: { mediaType: 'live-scene', source: { kind: 'steam', steamId: item.id, path: item.info.preview?.realPath || '', mediaType: 'scene', sceneId: item.id, bakedScene: false, scenePendingBake: false } },
            },
          }, { rotateOnPathChange: true, activeTheme: 'dark', keepLiveScene: false, fromSceneRpc: true, expectedSceneEpoch: capturedEpoch });
          if (isStale()) return staleSessionErr(slotKey, item.id, { mode });
          const latestCfg = saved?.config || getConfigSync(hookTheme || slotKey);
          if (saved?.ok) await notifyBroadcast(latestCfg);
          return { ...saved, mode: 'live-wgc', engineMode: 'live-wgc', steamId: item.id, slot: slotKey, deferredUntilSlotActive: true, previewPath: item.info.preview?.realPath || '', config: latestCfg };
        }
        if (!wgcRunner || typeof wgcRunner.startLiveBridge !== 'function') {
          return { ok: false, code: 'wgc_runner_unavailable', error: 'WGC runner is unavailable', config: getConfigSync(slotKey) };
        }
        const envInfo = await weBridge.detectEnvironment(false);
        if (isStale()) return staleSessionErr(slotKey, item.id, { mode });
        const wgcReady = envInfo?.supported !== false && Boolean(envInfo?.wgcAvailable || wgcRunner.isWgcBridgeReady?.());
        if (!wgcReady) {
          return { ok: false, code: 'wgc_bridge_missing', error: 'WGC bridge executable is not available', config: getConfigSync(slotKey) };
        }
        const { diffApplyProps } = prepareSceneProps(item.id, item.info.projectJsonPath, {
          lang: input.lang || 'zh-CN', incoming, save: Boolean(incoming), weExe: envInfo?.weExe || '', projectMeta: meta,
        });
        const sz = resolveSceneSize(input);
        const startRes = await wgcRunner.startLiveBridge({
          workshopId: item.id, projectJsonPath: item.info.projectJsonPath, projectDir: item.itemRealDir || '',
          weExe: envInfo?.weExe, ffmpegExe: envInfo?.ffmpegExe, preferredEncoder: envInfo?.preferredEncoder || 'libx264',
          width: sz.width, height: sz.height, fps: input.fps || 30, savedProps: diffApplyProps,
          x: input.x ?? -32000, y: input.y ?? -32000,
          ...(Object.keys(diffApplyProps).length > 0 ? { wePayload: diffApplyProps } : {}), windowTitle: input.windowTitle,
        });
        if (isStale()) {
          if (startRes?.ok || wgcRunner.getActiveBridge?.()) await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-switch-session' });
          return staleSessionErr(slotKey, item.id, { mode });
        }
        if (!startRes?.ok) {
          return { ...(startRes || { ok: false, code: 'wgc_start_failed', error: 'Failed to start WGC live bridge' }), mode: 'live-wgc', steamId: item.id, slot: slotKey, config: getConfigSync(slotKey) };
        }
        const liveScene = buildLiveSceneDescriptor(startRes, item.id);
        setLiveSlotState?.(slotKey, liveScene);
        const saved = await savePatch({
          enabled: input.autoEnable !== false ? true : cfg.enabled,
          slots: {
            [slotKey]: {
              mediaType: 'live-scene',
              source: { kind: 'steam', steamId: item.id, path: item.info.preview?.realPath || '', mediaType: 'scene', sceneId: item.id, bakedScene: false, scenePendingBake: false },
            },
          },
        }, { rotateOnPathChange: true, activeTheme: 'dark', keepLiveScene: true, fromSceneRpc: true, expectedSceneEpoch: capturedEpoch });
        if (isStale()) {
          await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'stale-switch-session' });
          return staleSessionErr(slotKey, item.id, { mode });
        }
        if (!saved?.ok) {
          await stopLiveBridgeClean({ closeWeWindow: true, standby: false });
          return { ...saved, mode: 'live-wgc', steamId: item.id, slot: slotKey };
        }
        const latestCfg = saved.config || getConfigSync(slotKey);
        await notifyBroadcast(latestCfg);
        return {
          ...saved, ok: true, mode: 'live-wgc', engineMode: 'live-wgc', steamId: item.id, slot: slotKey,
          liveScene, previewPath: item.info.preview?.realPath || '', config: latestCfg,
        };
      }

      const weExe = await detectWeExeSafe();
      if (isStale()) return staleSessionErr(slotKey, item.id, { mode });
      const { propsHash, cacheHit } = prepareSceneProps(item.id, item.info.projectJsonPath, {
        lang: input.lang || 'zh-CN', incoming, save: Boolean(incoming), weExe, projectMeta: meta,
      });
      if (cacheHit && !input.force) {
        const applied = await applyBakedSceneToSlot({
          workshopId: item.id, bakedPath: cacheHit.realPath, slot: slotKey,
          activeTheme: hostTheme || slotKey, autoEnable: input.autoEnable !== false, expectedEpoch: capturedEpoch,
        });
        if (isStale()) return staleSessionErr(slotKey, item.id, { mode });
        if (applied.ok && isActiveSlot(slotKey)) {
          await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'switch-baked' });
          if (isStale()) return staleSessionErr(slotKey, item.id, { mode });
        }
        const latestCfg = applied.config || getConfigSync(slotKey);
        if (applied.ok) await notifyBroadcast(latestCfg);
        return {
          ...applied, ok: Boolean(applied.ok), mode: 'baked-loop', engineMode: 'baked-loop', cached: true,
          applied: Boolean(applied.ok), steamId: item.id, slot: slotKey, bakedPath: cacheHit.realPath, propsHash, config: latestCfg,
        };
      }
      const rendered = await handleBakeAction('we-scene-render', {
        ...input, workshopId: item.id, slot: slotKey, stopLiveAfterBake: true,
      }, ctx);
      return { ...rendered, mode: 'baked-loop', engineMode: 'baked-loop' };
    }

    if (act === 'we-scene-render-status') {
      const st = weBridge.getRenderStatus(input.jobId);
      if (st?.jobId && st.status === 'completed' && pendingApplyByJobId.has(st.jobId)) {
        await pendingApplyByJobId.get(st.jobId).catch(() => null);
      }
      return { ...st, config: getConfigSync(hookTheme || 'dark') };
    }

    if (act === 'we-scene-apply-baked') {
      const capturedEpoch = getSceneSessionEpoch();
      const isStale = () => isDisposed() || capturedEpoch !== getSceneSessionEpoch() || !isSceneDlcInstalled();
      const idStr = String(input.workshopId || input.steamId || input.id || '').trim();
      const slotKey = resolveTargetSlot();
      let bakedPath = String(input.bakedPath || input.outputPath || input.path || '').trim();
      if (!bakedPath && WORKSHOP_ID_RE.test(idStr)) {
        const hashStr = typeof input.propsHash === 'string' && /^[a-f0-9]{12}$/i.test(input.propsHash.trim()) ? input.propsHash.trim() : '';
        if (hashStr) bakedPath = path.join(renderedCacheDir, `${idStr}_${hashStr}.mp4`);
        else {
          const item = resolveSteamSceneItem(idStr);
          const inspected = inspectScenePropsAndCache(idStr, item.ok ? item.info.projectJsonPath : '', input.lang || 'zh-CN');
          if (inspected.cacheHit) bakedPath = inspected.cacheHit.realPath;
        }
      }
      const applied = await applyBakedSceneToSlot({
        workshopId: idStr, bakedPath, slot: slotKey, activeTheme: hostTheme || slotKey,
        autoEnable: input.autoEnable !== false, expectedEpoch: capturedEpoch, keepLiveScene: input.stopLiveAfterBake === false,
      });
      if (isStale()) return staleSessionErr(slotKey, idStr);
      if (applied.ok && input.stopLiveAfterBake !== false && isActiveSlot(slotKey)) {
        await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'apply-baked' });
        if (isStale()) return staleSessionErr(slotKey, idStr);
      }
      if (applied.ok && applied.config) await notifyBroadcast(applied.config);
      return applied;
    }

    return null;
  }

  return { applyBakedSceneToSlot, handleBakeAction };
}
