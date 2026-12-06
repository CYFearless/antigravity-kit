export const DEFAULT_PROP_RETRY_DELAYS_MS = Object.freeze([0, 650]);
export const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const trimStr = (v, fb = '') => (typeof v === 'string' && v.trim() ? v.trim() : fb);
export const clampInt = (value, min, max, fallback) => (Number.isFinite(Number(value))
  ? Math.max(min, Math.min(max, Math.round(Number(value))))
  : fallback);
export const safeExists = (fn, p) => { try { return Boolean(p && fn(p)); } catch { return false; } };

export const isPidAlive = (pid) => {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try { process.kill(n, 0); return true; } catch (err) { return err?.code === 'EPERM'; }
};

export function normalizeRetryDelays(rawDelays) {
  if (!Array.isArray(rawDelays)) return [...DEFAULT_PROP_RETRY_DELAYS_MS];
  const out = [];
  for (const item of rawDelays) {
    const n = Number(item);
    if (Number.isFinite(n) && n >= 0) out.push(Math.min(30000, Math.round(n)));
  }
  return out;
}

export function resolveEffectiveProps(params) {
  if (isPlainObject(params?.wePayload)) return Object.keys(params.wePayload).length > 0 ? params.wePayload : null;
  if (isPlainObject(params?.savedProps)) return Object.keys(params.savedProps).length > 0 ? params.savedProps : null;
  return null;
}

export function buildWindowMutedProps(effectiveProps) {
  return { ...(isPlainObject(effectiveProps) ? effectiveProps : {}), volume: 0 };
}

export function computeAspectMatchedSceneSize(viewportWidth, viewportHeight, maxW = 1280, maxH = 720) {
  const capW = Math.max(2, clampInt(maxW, 2, 7680, 1280) & ~1);
  const capH = Math.max(2, clampInt(maxH, 2, 4320, 720) & ~1);
  const viewWidth = Number(viewportWidth);
  const viewHeight = Number(viewportHeight);
  if (!Number.isFinite(viewWidth) || !Number.isFinite(viewHeight) || viewWidth <= 0 || viewHeight <= 0) {
    return { width: capW, height: capH };
  }
  const downScale = Math.min(1, capW / viewWidth, capH / viewHeight);
  const minW = Math.min(capW, 160);
  const minH = Math.min(capH, 90);
  const scaledW = viewWidth * downScale;
  const scaledH = viewHeight * downScale;
  // 极窄/极小视口优先按统一比例等比放大至最小宽高以内，避免双边独立夹紧造成画面比例失真
  const upRoom = Math.min(capW / Math.max(1e-6, scaledW), capH / Math.max(1e-6, scaledH));
  const upScale = (scaledW < minW || scaledH < minH)
    ? Math.min(upRoom, Math.max(1, minW / Math.max(1e-6, scaledW), minH / Math.max(1e-6, scaledH)))
    : 1;
  const finalScale = downScale * upScale;
  return {
    width: Math.max(2, Math.min(capW, Math.max(minW, Math.floor((viewWidth * finalScale) + 1e-6) & ~1))),
    height: Math.max(2, Math.min(capH, Math.max(minH, Math.floor((viewHeight * finalScale) + 1e-6) & ~1))),
  };
}

export function resolveSceneBridgeSize(params = {}, activeBridge = null) {
  if (Number.isFinite(Number(params.width)) && Number.isFinite(Number(params.height))) {
    return {
      width: clampInt(params.width, 160, 7680, 1280),
      height: clampInt(params.height, 90, 4320, 720),
    };
  }
  const capW = Math.max(2, clampInt(params?.maxWidth, 2, 7680, 1280) & ~1);
  const capH = Math.max(2, clampInt(params?.maxHeight, 2, 4320, 720) & ~1);
  const size = computeAspectMatchedSceneSize(
    params?.viewportWidth,
    params?.viewportHeight,
    capW,
    capH
  );
  if (activeBridge && !activeBridge.exited && activeBridge.width > 0 && activeBridge.height > 0
    && activeBridge.width <= capW && activeBridge.height <= capH) {
    if (Math.abs((size.width / size.height) - (activeBridge.width / activeBridge.height)) < 0.12) {
      return { width: activeBridge.width, height: activeBridge.height };
    }
  }
  return size;
}

export function canReuseBridgeSize(br, nextW, nextH, req = {}) {
  if (!br || br.exited || br.width <= 0 || br.height <= 0 || req?.forceResize === true) return false;
  const explicit = Number.isFinite(Number(req?.width)) && Number.isFinite(Number(req?.height));
  if (!explicit) {
    const capW = Math.max(2, clampInt(req?.maxWidth, 2, 7680, 1280) & ~1);
    const capH = Math.max(2, clampInt(req?.maxHeight, 2, 4320, 720) & ~1);
    if (br.width > capW || br.height > capH) return false;
  }
  const ratio = explicit ? 0.06 : 0.25, min = explicit ? 48 : 160;
  return Math.abs(nextW - br.width) <= Math.max(min, Math.round(br.width * ratio))
    && Math.abs(nextH - br.height) <= Math.max(min, Math.round(br.height * ratio));
}
