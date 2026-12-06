// Obsidian Prism — Wave L live-scene 自愈协调器（并发合并 + 切槽/主题/开关重校）
import { WORKSHOP_ID_RE } from '../../vendor/wallpaper/media-security.mjs';

/** 构建可合并并发目标的 live-scene 自愈协调器。 */
export function createWeSceneReconciler(deps) {
  const {
    isDisposed,
    isTestEnv,
    hasLiveReconcileMocks,
    allowMockWgcReady,
    getConfig,
    getActiveTheme,
    normalizeSlotName,
    getLiveSceneState,
    setLiveSlotState,
    toPublicLiveScene,
    getSlotMediaUrl,
    wgcRunner,
    weBridge,
    isSceneDlcInstalled,
    resolveSteamSceneItem,
    prepareSceneProps,
    buildProjectMeta,
    buildLiveSceneDescriptor,
    stopLiveBridgeClean,
  } = deps;

  let reconcileInFlight = null;
  let reconcileSeq = 0;
  let reconcileDesired = null;

  return function reconcileActiveLiveScene(reason = 'reconcile', optsArg = {}) {
    if (isDisposed()) return Promise.resolve({ ok: false, code: 'service-disposed' });
    if (isTestEnv && !hasLiveReconcileMocks) return Promise.resolve({ ok: false, skipped: true, reason: 'test_env_guard' });
    reconcileSeq += 1;
    reconcileDesired = { seq: reconcileSeq, reason, optsArg };
    if (reconcileInFlight) {
      return reconcileInFlight.then(() => reconcileActiveLiveScene(reconcileDesired.reason, reconcileDesired.optsArg));
    }
    const run = (async () => {
      let lastRes = { ok: true, action: 'noop' };
      while (reconcileDesired) {
        const goal = reconcileDesired;
        const mySeq = goal.seq;
        const cfg = getConfig();
        const effSlot = 'dark';
        const sc = cfg?.slots?.dark;
        const wid = sc?.source?.kind === 'steam' ? String(sc?.source?.steamId || '').trim() : '';
        const curLive = typeof getLiveSceneState === 'function' ? getLiveSceneState() : null;
        const activeBr = wgcRunner?.getActiveBridge?.() || null;
        const stopCurrentLive = async (reasonStr, slotStr = effSlot) => {
          if (curLive || activeBr || wgcRunner?.getState?.()?.starting) {
            await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: reasonStr });
            return { ok: true, action: 'stopped', slot: slotStr };
          }
          return { ok: true, action: 'noop', slot: slotStr };
        };
        if (!cfg?.enabled || sc?.mediaType !== 'live-scene' || !WORKSHOP_ID_RE.test(wid)) {
          lastRes = await stopCurrentLive(goal.reason, effSlot);
          if (reconcileDesired?.seq === mySeq) break;
          continue;
        }
        if (curLive?.workshopId === wid && activeBr?.workshopId === wid && activeBr?.state !== 'WARM_STANDBY') {
          curLive.slot = effSlot;
          lastRes = { ok: true, action: 'kept', slot: effSlot, liveScene: toPublicLiveScene ? toPublicLiveScene(curLive) : curLive };
          if (reconcileDesired?.seq === mySeq) break;
          continue;
        }
        if (!isSceneDlcInstalled()) {
          await stopCurrentLive('scene-dlc-required', effSlot);
          lastRes = { ok: false, code: 'scene-dlc-required', slot: effSlot };
          if (reconcileDesired?.seq === mySeq) break;
          continue;
        }
        const item = resolveSteamSceneItem(wid);
        if (!item.ok) { await stopCurrentLive(item.code, effSlot); lastRes = { ok: false, code: item.code, slot: effSlot }; if (reconcileDesired?.seq === mySeq) break; continue; }
        if (item.info.type !== 'scene') { await stopCurrentLive('steam-item-not-scene', effSlot); lastRes = { ok: false, code: 'steam-item-not-scene', slot: effSlot }; if (reconcileDesired?.seq === mySeq) break; continue; }
        if (!wgcRunner || typeof wgcRunner.startLiveBridge !== 'function') {
          await stopCurrentLive('wgc_runner_unavailable', effSlot);
          lastRes = { ok: false, code: 'wgc_runner_unavailable', slot: effSlot };
          if (reconcileDesired?.seq === mySeq) break;
          continue;
        }
        const envInfo = await weBridge.detectEnvironment(false).catch(() => null);
        if (isDisposed()) return { ok: false, code: 'service-disposed' };
        if (reconcileDesired?.seq !== mySeq) continue;
        const wgcReady = Boolean((envInfo?.supported !== false && (envInfo?.wgcAvailable || wgcRunner.isWgcBridgeReady?.())) || (allowMockWgcReady && wgcRunner.isWgcBridgeReady?.()));
        if (!wgcReady) { await stopCurrentLive('wgc_bridge_missing', effSlot); lastRes = { ok: false, code: 'wgc_bridge_missing', slot: effSlot }; if (reconcileDesired?.seq === mySeq) break; continue; }
        const { diffApplyProps } = prepareSceneProps(wid, item.info.projectJsonPath, {
          lang: goal.optsArg?.lang || 'zh-CN', weExe: envInfo?.weExe || '', projectMeta: buildProjectMeta(item.info.projectJsonPath, item.itemRealDir),
        });
        const previewUrl = typeof getSlotMediaUrl === 'function' ? (getSlotMediaUrl(effSlot) || '') : '';
        const startRes = await wgcRunner.startLiveBridge({
          workshopId: wid, projectJsonPath: item.info.projectJsonPath, projectDir: item.itemRealDir || '',
          weExe: envInfo?.weExe, ffmpegExe: envInfo?.ffmpegExe, preferredEncoder: envInfo?.preferredEncoder || 'libx264',
          width: goal.optsArg?.width || activeBr?.width || 1280, height: goal.optsArg?.height || activeBr?.height || 720, fps: goal.optsArg?.fps || 30,
          x: goal.optsArg?.x ?? -32000, y: goal.optsArg?.y ?? -32000,
          savedProps: diffApplyProps, ...(Object.keys(diffApplyProps).length > 0 ? { wePayload: diffApplyProps } : {}), previewUrl,
        }).catch((err) => ({ ok: false, code: 'wgc_start_exception', error: String(err?.message || err) }));
        if (isDisposed()) {
          await stopLiveBridgeClean({ closeWeWindow: true, standby: false });
          return { ok: false, code: 'service-disposed' };
        }
        const cfgNow = getConfig();
        const slotNow = 'dark';
        const scNow = cfgNow?.slots?.dark;
        const widNow = scNow?.source?.kind === 'steam' ? String(scNow?.source?.steamId || '').trim() : '';
        if (reconcileDesired?.seq !== mySeq || !cfgNow?.enabled || scNow?.mediaType !== 'live-scene' || widNow !== wid) {
          if (reconcileDesired?.seq !== mySeq) continue;
          await stopLiveBridgeClean({ closeWeWindow: true, standby: false, reason: 'superseded' });
          lastRes = { ok: true, action: 'stopped', slot: slotNow };
          break;
        }
        if (!startRes?.ok) {
          await stopLiveBridgeClean({ closeWeWindow: true, forceCloseWeWindow: true, weExe: envInfo?.weExe || '', standby: false, reason: startRes?.code || 'wgc_start_failed' });
          lastRes = { ok: false, code: startRes?.code || 'wgc_start_failed', error: startRes?.error || 'Failed to start WGC live bridge', slot: effSlot };
          break;
        }
        const liveScene = buildLiveSceneDescriptor(startRes, wid);
        setLiveSlotState?.(effSlot, liveScene);
        lastRes = { ok: true, action: 'started', slot: effSlot, liveScene: toPublicLiveScene ? toPublicLiveScene(getLiveSceneState?.() || liveScene) : liveScene };
        if (reconcileDesired?.seq === mySeq) break;
      }
      return lastRes;
    })().finally(() => { if (reconcileInFlight === run) reconcileInFlight = null; });
    reconcileInFlight = run;
    return run;
  };
}
