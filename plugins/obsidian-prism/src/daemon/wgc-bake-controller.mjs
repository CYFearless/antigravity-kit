import { randomUUID } from 'node:crypto';
import { sendWsMessage } from './wallpaper-wgc-ws.mjs';

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const isPlainObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const trimString = (value, fallback = '') => (typeof value === 'string' && value.trim() ? value.trim() : fallback);
const clampInt = (value, min, max, fallback) => (Number.isFinite(Number(value))
  ? Math.max(min, Math.min(max, Math.round(Number(value))))
  : fallback);

export function createWgcBakeController({
  runSerialized,
  getRuntime,
  getActiveBake,
  setActiveBake,
  connectWs,
  sendBridgeControl,
  defaultTimeoutMs,
} = {}) {
  const bakeFail = (error, extra) => ({ ok: false, fallbackToGdigrab: true, error, ...extra });

  async function requestBakeViaWgc({ outputPath, durationSec = 15, onProgress, timeoutMs } = {}) {
    const targetOut = typeof outputPath === 'string' ? outputPath.trim() : '';
    if (!targetOut || CONTROL_CHAR_RE.test(targetOut)) return bakeFail('invalid_output_path');

    const snapshot = await runSerialized(async () => {
      const runtime = getRuntime();
      const bridge = runtime.activeBridge;
      if (runtime.disposed || !bridge || bridge.exited) return { ok: false, reason: 'wgc_not_running' };
      if (runtime.runnerState === 'WARM_STANDBY' || runtime.isPaused) return { ok: false, reason: 'wgc_paused_or_standby' };
      if (getActiveBake()) return { ok: false, reason: 'bake_already_running' };
      return { ok: true, bridge, epoch: bridge.epoch, switchSeq: bridge.switchSeq, sessionEpoch: runtime.sessionEpoch };
    });
    if (!snapshot.ok) return bakeFail(snapshot.reason, { reason: snapshot.reason });

    const safeDuration = clampInt(durationSec, 1, 300, 15);
    const timeout = clampInt(timeoutMs ?? defaultTimeoutMs, 1000, 600000, Math.max(30000, (safeDuration + 30) * 1000));
    const bridge = snapshot.bridge;
    const requestId = randomUUID();
    return new Promise((resolve) => {
      let settled = false;
      let wsClient = null;
      let timer;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (getActiveBake() === bakeHandle) setActiveBake(null);
        try { wsClient?.close?.(1000); } catch {}
        resolve(result);
      };
      const bakeHandle = {
        bridge,
        requestId,
        cancel(reason = 'bake_cancelled') {
          if (settled) return;
          try { if (wsClient) sendWsMessage(wsClient, { type: 'cancel_bake', requestId }); } catch {}
          void sendBridgeControl(bridge, { type: 'cancel_bake', requestId }).catch(() => {});
          finish(bakeFail(String(reason || 'bake_cancelled'), { cancelled: true }));
        },
      };
      setActiveBake(bakeHandle);
      timer = setTimeout(() => bakeHandle.cancel('wgc_bake_timeout'), timeout);
      function handleJson(message) {
        if (!isPlainObject(message) || settled) return;
        const msgReqId = typeof message.requestId === 'string' ? message.requestId.trim() : '';
        if (msgReqId && msgReqId !== requestId) return;
        if (message.type === 'bake_progress') {
          try { onProgress?.({ pct: clampInt(message.pct, 0, 100, 0), ...message }); } catch {}
        } else if (message.type === 'bake_done') {
          const runtime = getRuntime();
          if (message.ok === true && !runtime.disposed && runtime.activeBridge === bridge
            && runtime.sessionEpoch === snapshot.sessionEpoch && bridge.switchSeq === snapshot.switchSeq) {
            finish({
              ok: true,
              via: 'wgc',
              requestId,
              outputPath: trimString(message.outputPath, targetOut),
              bytes: Number.isFinite(Number(message.bytes)) ? Number(message.bytes) : 0,
            });
          } else {
            finish(bakeFail(trimString(message.error, 'wgc_bake_failed')));
          }
        }
      }
      const handlers = {
        onMessage: (text) => { try { handleJson(JSON.parse(String(text || ''))); } catch {} },
        onJson: handleJson,
        onError: (error) => finish(bakeFail(String(error?.message || error || 'ws_error'))),
        onClose: () => finish(bakeFail('ws_closed_before_bake_done')),
      };
      connectWs(bridge, handlers, { connectTimeoutMs: Math.min(5000, timeout), control: true })
        .then((ws) => {
          wsClient = ws;
          if (settled) { try { ws?.close?.(1000); } catch {} return; }
          if (!sendWsMessage(ws, { type: 'bake', requestId, outputPath: targetOut, durationSec: safeDuration })) finish(bakeFail('ws_send_failed'));
        })
        .catch((error) => finish(bakeFail(String(error?.message || error || 'ws_connect_failed'))));
    });
  }

  function cancelBake(reason = 'bake_cancelled') {
    const activeBake = getActiveBake();
    if (!activeBake) return false;
    activeBake.cancel(reason);
    return true;
  }

  return { requestBakeViaWgc, cancelBake };
}
