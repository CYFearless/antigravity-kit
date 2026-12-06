// Obsidian Prism — WGC 采集桥双轨控制状态机（desired/confirmed 分离 + 多观看者仲裁 + 暂停原因解耦）
import { clampInt, isPlainObject, trimStr } from './wgc-scene-sizing.mjs';

export function createBridgeControlState(bridge = {}) {
  const baseFps = clampInt(bridge.fps, 1, 60, 30);
  return {
    epoch: Number(bridge.epoch) || 0,
    baseFps,
    desired: {
      viewers: new Map(),
      hostHidden: false,
      hostReason: 'host_minimized',
      standby: false,
      standbyReason: null,
      standbyHostAuto: false,
    },
    confirmed: {
      paused: false,
      manualPaused: false,
      hostAutoPaused: false,
      zeroFpsThrottled: false,
      standby: false,
      standbyHostAuto: false,
      standbyReason: null,
      fps: baseFps,
      throttledFps: null,
    },
    reconcilePromise: null,
    dirty: false,
  };
}

export function resetBridgeControlAfterHotSwitch(ctrl, bridge = {}) {
  if (!ctrl) return createBridgeControlState(bridge);
  const baseFps = clampInt(bridge.fps, 1, 60, ctrl.baseFps || 30);
  ctrl.baseFps = baseFps;
  ctrl.desired.viewers.clear();
  ctrl.desired.hostHidden = false;
  ctrl.desired.standby = false;
  ctrl.desired.standbyReason = null;
  ctrl.desired.standbyHostAuto = false;
  ctrl.confirmed.paused = false;
  ctrl.confirmed.manualPaused = false;
  ctrl.confirmed.hostAutoPaused = false;
  ctrl.confirmed.zeroFpsThrottled = false;
  ctrl.confirmed.standby = false;
  ctrl.confirmed.standbyHostAuto = false;
  ctrl.confirmed.standbyReason = null;
  ctrl.confirmed.fps = baseFps;
  ctrl.confirmed.throttledFps = null;
  ctrl.dirty = false;
  return ctrl;
}

export function computeDesiredAggregate(ctrl) {
  const baseFps = ctrl.baseFps || 30;
  const viewers = ctrl.desired.viewers;
  let manualPaused = false;
  let zeroFpsThrottled = false;
  let targetFps = baseFps;
  let throttledFps = null;

  if (viewers.size > 0) {
    const list = Array.from(viewers.values());
    manualPaused = list.every((v) => v.paused === true);
    if (!manualPaused) {
      const unpaused = list.filter((v) => !v.paused);
      const active = unpaused.filter((v) => !v.zeroFpsThrottled);
      if (active.length === 0) {
        zeroFpsThrottled = true;
        targetFps = 0;
        throttledFps = 0;
      } else {
        const maxReq = Math.max(...active.map((v) => (v.requestedFps != null && v.requestedFps > 0 ? v.requestedFps : baseFps)));
        targetFps = clampInt(maxReq, 1, 60, baseFps);
        throttledFps = targetFps < baseFps ? targetFps : null;
      }
    } else {
      const pausedPositive = list.filter((v) => !v.zeroFpsThrottled && v.requestedFps != null && v.requestedFps > 0);
      const allZero = list.every((v) => v.zeroFpsThrottled === true);
      if (allZero) {
        zeroFpsThrottled = true;
        targetFps = 0;
        throttledFps = 0;
      } else if (pausedPositive.length > 0) {
        const maxReq = Math.max(...pausedPositive.map((v) => v.requestedFps));
        targetFps = clampInt(maxReq, 1, 60, baseFps);
        throttledFps = targetFps < baseFps ? targetFps : null;
      }
    }
  }

  return {
    manualPaused,
    hostHidden: ctrl.desired.hostHidden === true,
    hostReason: ctrl.desired.hostReason || 'host_minimized',
    standby: ctrl.desired.standby === true,
    standbyReason: ctrl.desired.standbyReason,
    standbyHostAuto: ctrl.desired.standbyHostAuto === true,
    zeroFpsThrottled,
    targetFps,
    throttledFps,
    effectivePaused: Boolean(manualPaused || ctrl.desired.hostHidden || zeroFpsThrottled || ctrl.desired.standby),
  };
}

export function applyPauseViewerIntent(ctrl, paused, optsArg = {}) {
  const viewerId = trimStr(optsArg.viewerId) || 'default';
  if (viewerId !== 'default' && optsArg.release !== true) {
    ctrl.desired.viewers.delete('default');
  }
  if (optsArg.release === true) {
    ctrl.desired.viewers.delete(viewerId);
  } else {
    const prev = ctrl.desired.viewers.get(viewerId) || { paused: false, requestedFps: null, throttled: false, zeroFpsThrottled: false };
    ctrl.desired.viewers.set(viewerId, { ...prev, paused: Boolean(paused) });
  }
  const agg = computeDesiredAggregate(ctrl);
  if (!agg.manualPaused && !paused && optsArg.standby !== true) {
    if (ctrl.desired.standby && ctrl.desired.standbyHostAuto) ctrl.desired.hostHidden = false;
    ctrl.desired.standby = false;
    ctrl.desired.standbyReason = null;
    ctrl.desired.standbyHostAuto = false;
  }
  ctrl.dirty = true;
}

export function applyThrottleViewerIntent(ctrl, { isZeroPause, isEmptyRestore, targetFps, nextThrottledFps, optsArg = {} }) {
  const viewerId = trimStr(optsArg.viewerId) || 'default';
  if (viewerId !== 'default') {
    ctrl.desired.viewers.delete('default');
  }
  const prev = ctrl.desired.viewers.get(viewerId) || { paused: false, requestedFps: null, throttled: false, zeroFpsThrottled: false };
  if (isZeroPause) {
    ctrl.desired.viewers.set(viewerId, { ...prev, requestedFps: 0, throttled: true, zeroFpsThrottled: true });
  } else {
    ctrl.desired.viewers.set(viewerId, {
      ...prev,
      requestedFps: isEmptyRestore ? null : targetFps,
      throttled: nextThrottledFps !== null,
      zeroFpsThrottled: false,
    });
  }
  ctrl.dirty = true;
}

export function computeNextWirePayload(ctrl, bridge = {}) {
  const d = computeDesiredAggregate(ctrl);
  const c = ctrl.confirmed;
  const seqField = Number(bridge.switchSeq) > 0 ? { switchSeq: Number(bridge.switchSeq) } : {};

  if (d.standby && !c.standby) {
    return {
      kind: 'standby',
      payload: {
        type: 'standby',
        pause: true,
        reason: d.standbyReason || 'switch-away',
        ...seqField,
        ...(d.standbyHostAuto ? { hostAuto: true } : {}),
      },
    };
  }
  if (!d.standby && !d.manualPaused && !d.hostHidden && (c.standby || c.manualPaused || c.hostAutoPaused)) {
    const hostAutoOnly = (c.hostAutoPaused || (c.standby && c.standbyHostAuto)) && !c.manualPaused;
    return {
      kind: 'resume',
      payload: {
        type: 'resume',
        ...seqField,
        ...(hostAutoOnly ? { hostAuto: true, reason: 'host_restored' } : {}),
      },
    };
  }
  if (!d.standby && d.manualPaused && !c.manualPaused) {
    return {
      kind: 'pause_manual',
      payload: { type: 'pause', ...seqField },
    };
  }
  if (!d.standby && !d.manualPaused && d.hostHidden && !c.hostAutoPaused) {
    return {
      kind: 'pause_host',
      payload: {
        type: 'pause',
        hostAuto: true,
        reason: (!d.hostReason || d.hostReason === 'host-minimized') ? 'host_minimized' : d.hostReason,
        ...seqField,
      },
    };
  }
  if (!d.standby && d.zeroFpsThrottled && !c.zeroFpsThrottled) {
    return {
      kind: 'throttle_zero',
      payload: { type: 'throttle', fps: 0, ...seqField },
    };
  }
  if (!d.standby && !d.zeroFpsThrottled && (c.zeroFpsThrottled || c.fps !== d.targetFps || c.throttledFps !== d.throttledFps)) {
    return {
      kind: 'throttle',
      payload: { type: 'throttle', fps: d.targetFps, ...seqField },
      targetFps: d.targetFps,
      throttledFps: d.throttledFps,
    };
  }
  return null;
}

export function applyConfirmedStep(ctrl, step) {
  const c = ctrl.confirmed;
  if (!step) return;
  if (step.kind === 'standby') {
    c.standby = true;
    c.paused = true;
    c.standbyReason = step.payload.reason || 'switch-away';
    c.standbyHostAuto = Boolean(step.payload.hostAuto);
    if (c.standbyHostAuto) c.hostAutoPaused = true;
    return;
  }
  if (step.kind === 'resume') {
    c.manualPaused = false;
    c.hostAutoPaused = false;
    c.standby = false;
    c.standbyReason = null;
    c.standbyHostAuto = false;
    c.paused = Boolean(c.zeroFpsThrottled);
    return;
  }
  if (step.kind === 'pause_manual') {
    c.manualPaused = true;
    c.hostAutoPaused = false;
    c.paused = true;
    return;
  }
  if (step.kind === 'pause_host') {
    c.hostAutoPaused = true;
    c.paused = true;
    return;
  }
  if (step.kind === 'throttle_zero') {
    c.zeroFpsThrottled = true;
    c.fps = 0;
    c.throttledFps = 0;
    c.paused = true;
    return;
  }
  if (step.kind === 'throttle') {
    c.zeroFpsThrottled = false;
    c.fps = step.targetFps;
    c.throttledFps = step.throttledFps;
    c.paused = Boolean(c.manualPaused || c.hostAutoPaused || c.standby);
  }
}

export function cloneRecoveryStartParams(params = {}, extra = {}) {
  const cloned = { ...params };
  if (extra.workshopId) cloned.workshopId = String(extra.workshopId);
  if (extra.previewUrl) cloned.previewUrl = extra.previewUrl;
  if (extra.projectDir) cloned.projectDir = extra.projectDir;
  if (Number.isFinite(Number(extra.width)) && Number(extra.width) > 0) cloned.width = Number(extra.width);
  if (Number.isFinite(Number(extra.height)) && Number(extra.height) > 0) cloned.height = Number(extra.height);
  if (Number.isFinite(Number(extra.fps)) && Number(extra.fps) > 0) cloned.fps = Number(extra.fps);
  return cloned;
}

export function createWgcControlCoordinator(deps) {
  const {
    STATES,
    defaultStandbyMs = 45000,
    getStateCtx,
    setControlFields,
    bumpControlSeq,
    setStandbyDeadline,
    setStandbyTimer,
    clearStandbyTimer,
    clearPropRetryTimers,
    withLifecycle,
    drainBridgeControl,
    sendBridgeControl,
    stopUnlocked,
    startLiveBridgeUnlocked,
    setOcclusionRecoveryMeta,
    getOcclusionRecoveryMeta,
    cancelBakeOnStandby,
    onBridgeRecovered,
  } = deps;

  const notRunningRes = () => ({ ok: false, reason: 'wgc_not_running', state: getStateCtx().runnerState });

  const checkTargetMatch = (optsArg, expectedWid, expectedSeq) => {
    const { runnerState } = getStateCtx();
    const reqWid = trimStr(optsArg?.workshopId);
    if (reqWid && expectedWid && reqWid !== String(expectedWid)) {
      return { ok: false, stale: true, code: 'stale_scene_control', reason: 'workshop_id_mismatch', activeWorkshopId: expectedWid, state: runnerState };
    }
    const rawSeq = optsArg?.switchSeq;
    if (rawSeq !== undefined && rawSeq !== null && rawSeq !== '') {
      const reqSeq = Number(rawSeq);
      if (!Number.isSafeInteger(reqSeq) || reqSeq <= 0) {
        return { ok: false, code: 'invalid_params', reason: 'invalid_switch_seq', state: runnerState };
      }
      if (Number(expectedSeq) > 0 && reqSeq !== Number(expectedSeq)) {
        return {
          ok: false, stale: true, code: 'stale_scene_control',
          reason: reqSeq < Number(expectedSeq) ? 'switch_seq_stale' : 'switch_seq_mismatch',
          activeSwitchSeq: Number(expectedSeq), state: runnerState,
        };
      }
    }
    return null;
  };

  const checkControlTarget = (optsArg = {}) => {
    const { disposed, activeBridge } = getStateCtx();
    if (disposed || !activeBridge || activeBridge.exited) return notRunningRes();
    return checkTargetMatch(optsArg, activeBridge.workshopId, activeBridge.switchSeq);
  };

  const syncRunnerControlFields = (bridge) => {
    if (!bridge?.ctrl) return;
    const c = bridge.ctrl.confirmed;
    bridge.currentThrottleFps = c.fps;
    const standbyReason = c.standby ? (c.standbyReason || getStateCtx().standbyReason || 'switch-away') : null;
    const runnerState = c.standby
      ? STATES.WARM_STANDBY
      : ((c.paused || c.throttledFps !== null) ? STATES.PAUSED_THROTTLED : STATES.ACTIVE_STREAMING);
    setControlFields({
      isPaused: Boolean(c.paused),
      hostAutoPaused: Boolean(c.hostAutoPaused),
      throttledFps: c.throttledFps,
      standbyReason,
      runnerState,
    });
  };

  function ensureBridgeControlLoop(bridge) {
    const ctrl = bridge.ctrl;
    if (ctrl.reconcilePromise) return ctrl.reconcilePromise;
    const expectedEpoch = getStateCtx().sessionEpoch;
    const expectedSeq = bridge.switchSeq;
    const loop = (async () => {
      let lastError = null;
      let stepsSent = 0;
      while (true) {
        const ctx = getStateCtx();
        if (ctx.disposed || ctx.sessionEpoch !== expectedEpoch || ctx.activeBridge !== bridge || bridge.exited || bridge.switchSeq !== expectedSeq) break;
        ctrl.dirty = false;
        const step = computeNextWirePayload(ctrl, bridge);
        if (!step) break;
        const ok = await sendBridgeControl(bridge, step.payload);
        if (ok && !bridge.exited) {
          applyConfirmedStep(ctrl, step);
          syncRunnerControlFields(bridge);
          stepsSent += 1;
        }
        const post = getStateCtx();
        if (post.disposed || post.sessionEpoch !== expectedEpoch || post.activeBridge !== bridge || bridge.exited || bridge.switchSeq !== expectedSeq) {
          return { ok: false, stale: true, code: 'stale_scene_control', reason: 'bridge_changed_during_control', state: post.runnerState };
        }
        if (!ok) {
          lastError = {
            ok: false, code: 'wgc_control_send_failed', error: 'Failed to send bridge control command',
            sent: false, paused: ctrl.confirmed.paused, zeroFpsThrottled: ctrl.confirmed.zeroFpsThrottled,
            fps: ctrl.confirmed.fps, throttled: ctrl.confirmed.throttledFps !== null, state: post.runnerState,
          };
          break;
        }
      }
      const fin = getStateCtx();
      if (lastError) return lastError;
      return {
        ok: true, sent: stepsSent > 0, stepsSent,
        paused: ctrl.confirmed.paused, zeroFpsThrottled: ctrl.confirmed.zeroFpsThrottled,
        fps: ctrl.confirmed.fps, throttled: ctrl.confirmed.throttledFps !== null, state: fin.runnerState,
      };
    })().finally(() => {
      if (ctrl.reconcilePromise === loop) ctrl.reconcilePromise = null;
    });
    ctrl.reconcilePromise = loop;
    return loop;
  }

  async function convergeBridgeControl(bridge, onDeduped) {
    const hadInFlight = Boolean(bridge.ctrl.reconcilePromise);
    const nextStep = computeNextWirePayload(bridge.ctrl, bridge);
    if (!hadInFlight && !nextStep) {
      syncRunnerControlFields(bridge);
      return onDeduped(true);
    }
    const res = await ensureBridgeControlLoop(bridge);
    const ctx = getStateCtx();
    if (!res.ok && !res.stale && bridge === ctx.activeBridge && !bridge.exited && !ctx.disposed) {
      if (!computeNextWirePayload(bridge.ctrl, bridge)) return onDeduped(false);
      if (hadInFlight) return ensureBridgeControlLoop(bridge);
    }
    return res;
  }

  async function recoverFromOcclusionUnlocked(viewerId = '') {
    const rec = getOcclusionRecoveryMeta();
    if (!rec || getStateCtx().disposed) return null;
    setOcclusionRecoveryMeta(null);
    const res = await startLiveBridgeUnlocked(rec.startParams);
    const ctx = getStateCtx();
    if (res?.ok && ctx.activeBridge?.ctrl) {
      if (viewerId) applyPauseViewerIntent(ctx.activeBridge.ctrl, false, { viewerId });
      try { onBridgeRecovered?.(res); } catch {}
      return { ...res, recovered: true, paused: false, standby: false, state: ctx.runnerState };
    }
    if (!res?.ok) setOcclusionRecoveryMeta(rec);
    return res;
  }

  async function enterWarmStandbyUnlocked({ standbyMs = defaultStandbyMs, reason = 'switch-away', hostAuto = false } = {}) {
    const ctx = getStateCtx();
    if (ctx.disposed || !ctx.activeBridge || ctx.activeBridge.exited) return { ok: true, standby: false, state: ctx.runnerState };
    const bridge = ctx.activeBridge;
    await drainBridgeControl(bridge);
    const cur = getStateCtx();
    if (cur.disposed || cur.activeBridge !== bridge || bridge.exited) return { ok: true, standby: false, state: cur.runnerState };
    const expectedEpoch = cur.sessionEpoch, expectedBridgeEpoch = bridge.epoch, expectedSeq = bridge.switchSeq;
    clearStandbyTimer(); clearPropRetryTimers();
    const resolvedReason = String(reason || 'switch-away');
    const isHostOcclusion = hostAuto === true || /^host[-_]/i.test(resolvedReason);
    bridge.ctrl.desired.standby = true;
    bridge.ctrl.desired.standbyReason = resolvedReason;
    bridge.ctrl.desired.standbyHostAuto = isHostOcclusion;
    setControlFields({ standbyReason: resolvedReason, isPaused: true, runnerState: STATES.WARM_STANDBY });
    const syncRes = await ensureBridgeControlLoop(bridge);
    const post = getStateCtx();
    if (syncRes.stale || post.disposed || post.sessionEpoch !== expectedEpoch || post.activeBridge !== bridge || bridge.exited || bridge.switchSeq !== expectedSeq) {
      return { ok: false, stale: true, code: 'stale_scene_control', reason: 'bridge_changed_during_control', state: post.runnerState };
    }

    const captureMeta = () => (isHostOcclusion ? {
      startParams: bridge.startParams, workshopId: bridge.workshopId, switchSeq: bridge.switchSeq, reason: resolvedReason, standbyAt: Date.now(),
    } : null);

    const safeStandbyMs = clampInt(standbyMs, 0, 3600000, defaultStandbyMs);
    if (safeStandbyMs === 0) {
      setOcclusionRecoveryMeta(captureMeta());
      const stopRes = await stopUnlocked({ closeWeWindow: true, preserveOcclusionRecovery: isHostOcclusion });
      return !stopRes.ok ? { ...stopRes, standby: false, recycled: false } : { ok: true, standby: false, recycled: true, state: getStateCtx().runnerState };
    }
    setStandbyDeadline(Date.now() + safeStandbyMs);
    const timer = setTimeout(() => {
      setStandbyTimer(null); setStandbyDeadline(0);
      void withLifecycle(async () => {
        const s = getStateCtx();
        if (s.disposed || s.activeBridge !== bridge || bridge.exited || s.runnerState !== STATES.WARM_STANDBY) return;
        if (s.sessionEpoch !== expectedEpoch || bridge.epoch !== expectedBridgeEpoch || bridge.switchSeq !== expectedSeq) return;
        setOcclusionRecoveryMeta(captureMeta());
        await stopUnlocked({ closeWeWindow: true, preserveOcclusionRecovery: isHostOcclusion });
      });
    }, safeStandbyMs);
    timer.unref?.();
    setStandbyTimer(timer);
    return { ok: true, standby: true, standbyMs: safeStandbyMs, reason: getStateCtx().standbyReason, state: getStateCtx().runnerState };
  }

  function enterWarmStandby(optsArg = {}) {
    bumpControlSeq('pause');
    cancelBakeOnStandby();
    return withLifecycle(() => enterWarmStandbyUnlocked(optsArg));
  }

  function setPaused(paused, optsArg = {}) {
    const optsSafe = isPlainObject(optsArg) ? optsArg : {};
    bumpControlSeq('pause');
    const wantPaused = Boolean(paused);
    const ctx = getStateCtx();
    const shouldRecover = !wantPaused && optsSafe.standby !== true && ctx.lifecycleQueueDepth === 0
      && (!ctx.activeBridge || ctx.activeBridge.exited) && Boolean(getOcclusionRecoveryMeta());

    const runPauseOnBridge = (bridge) => {
      applyPauseViewerIntent(bridge.ctrl, wantPaused, optsSafe);
      if (!wantPaused && !computeDesiredAggregate(bridge.ctrl).manualPaused && !bridge.ctrl.desired.standby) clearStandbyTimer();
      return convergeBridgeControl(bridge, (deduped = true) => ({
        ok: true, paused: bridge.ctrl.confirmed.paused, ...(deduped ? { deduped: true } : {}),
        zeroFpsThrottled: bridge.ctrl.confirmed.zeroFpsThrottled, fps: bridge.ctrl.confirmed.fps,
        throttled: bridge.ctrl.confirmed.throttledFps !== null, state: getStateCtx().runnerState,
      }));
    };

    if (ctx.lifecycleQueueDepth === 0 && !shouldRecover && !(wantPaused && optsSafe.standby === true) && ctx.activeBridge && !ctx.activeBridge.exited) {
      const targetErr = checkControlTarget(optsSafe);
      if (targetErr) return Promise.resolve(targetErr);
      return runPauseOnBridge(ctx.activeBridge);
    }
    return withLifecycle(async () => {
      const cur = getStateCtx();
      const rec = getOcclusionRecoveryMeta();
      if (!wantPaused && optsSafe.standby !== true && (!cur.activeBridge || cur.activeBridge.exited) && rec) {
        const recErr = checkTargetMatch(optsSafe, rec.workshopId, rec.switchSeq);
        return recErr || recoverFromOcclusionUnlocked(trimStr(optsSafe.viewerId));
      }
      const targetErr = checkControlTarget(optsSafe);
      if (targetErr) return targetErr;
      if (wantPaused && optsSafe.standby === true) {
        return enterWarmStandbyUnlocked({ standbyMs: optsSafe.standbyMs ?? defaultStandbyMs, reason: optsSafe.reason || 'rpc-standby', hostAuto: false });
      }
      return runPauseOnBridge(getStateCtx().activeBridge);
    });
  }

  function syncHostVisibility({ minimized = false, hidden = false, standbyOnMinimize = false, standbyMs = defaultStandbyMs, reason = 'host-minimized' } = {}) {
    bumpControlSeq('hostVis');
    const isHidden = Boolean(minimized || hidden);
    const applyVis = (bridge) => {
      bridge.ctrl.desired.hostHidden = isHidden;
      bridge.ctrl.desired.hostReason = isHidden ? (reason || 'host_minimized') : 'host_restored';
      if (!isHidden && bridge.ctrl.desired.standbyHostAuto) {
        bridge.ctrl.desired.standby = false;
        bridge.ctrl.desired.standbyReason = null;
        bridge.ctrl.desired.standbyHostAuto = false;
        clearStandbyTimer();
      }
      return convergeBridgeControl(bridge, () => ({
        ok: true, paused: bridge.ctrl.confirmed.paused, standby: bridge.ctrl.confirmed.standby, state: getStateCtx().runnerState,
      }));
    };
    const ctx = getStateCtx();
    if (ctx.lifecycleQueueDepth === 0 && ctx.activeBridge && !ctx.activeBridge.exited && !(isHidden && standbyOnMinimize === true)) {
      return applyVis(ctx.activeBridge);
    }
    return withLifecycle(async () => {
      const cur = getStateCtx();
      if (cur.disposed) return { ok: true, paused: false, standby: false, state: cur.runnerState };
      if (!isHidden && (!cur.activeBridge || cur.activeBridge.exited) && getOcclusionRecoveryMeta()) {
        return (await recoverFromOcclusionUnlocked()) || { ok: true, paused: false, standby: false, state: getStateCtx().runnerState };
      }
      if (!cur.activeBridge || cur.activeBridge.exited) return { ok: true, paused: false, standby: false, state: cur.runnerState };
      if (isHidden && standbyOnMinimize === true) {
        cur.activeBridge.ctrl.desired.hostHidden = true;
        cur.activeBridge.ctrl.desired.hostReason = reason || 'host_minimized';
        return enterWarmStandbyUnlocked({ standbyMs, reason, hostAuto: true });
      }
      return applyVis(cur.activeBridge);
    });
  }

  function setThrottle(arg, extraOpts = {}) {
    const isObj = isPlainObject(arg);
    const optsArg = isObj ? arg : (isPlainObject(extraOpts) ? extraOpts : {});
    const rawFps = isObj ? arg.fps : arg;
    const explicitThrottled = optsArg.throttled;
    const isZeroPause = (isObj || explicitThrottled === true)
      && rawFps !== null && rawFps !== undefined && rawFps !== false && rawFps !== ''
      && Number(rawFps) === 0 && explicitThrottled !== false;
    bumpControlSeq(isZeroPause ? 'pause' : 'throttle');

    const applyAndConverge = (bridge) => {
      const baseFps = bridge.fps || 30;
      const isEmptyRestore = !isZeroPause && (rawFps === null || rawFps === undefined || rawFps === false || rawFps === '' || Number(rawFps) <= 0);
      const targetFps = isZeroPause ? 0 : (isEmptyRestore ? baseFps : clampInt(rawFps, 1, 60, baseFps));
      const shouldRestore = !isZeroPause && (explicitThrottled === false || isEmptyRestore || targetFps >= baseFps);
      const nextThrottledFps = (!isZeroPause && !shouldRestore && targetFps < baseFps) ? targetFps : null;
      applyThrottleViewerIntent(bridge.ctrl, { isZeroPause, isEmptyRestore, targetFps, nextThrottledFps, optsArg });
      return convergeBridgeControl(bridge, (deduped = true) => ({
        ok: true, fps: bridge.ctrl.confirmed.fps, throttled: bridge.ctrl.confirmed.throttledFps !== null,
        paused: bridge.ctrl.confirmed.paused, zeroFpsThrottled: bridge.ctrl.confirmed.zeroFpsThrottled,
        ...(deduped ? { deduped: true } : {}), state: getStateCtx().runnerState,
      }));
    };

    const ctx = getStateCtx();
    if (ctx.lifecycleQueueDepth === 0 && ctx.activeBridge && !ctx.activeBridge.exited) {
      const targetErr = checkControlTarget(optsArg);
      return targetErr ? Promise.resolve(targetErr) : applyAndConverge(ctx.activeBridge);
    }
    return withLifecycle(() => {
      const targetErr = checkControlTarget(optsArg);
      return targetErr || applyAndConverge(getStateCtx().activeBridge);
    });
  }

  return { enterWarmStandby, setPaused, syncHostVisibility, setThrottle };
}
