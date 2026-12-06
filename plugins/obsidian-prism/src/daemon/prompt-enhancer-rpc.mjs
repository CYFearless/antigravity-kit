// Ch23 Prompt Enhancer RPC 处理器（零环依赖：上下文守卫与 eval 辅助函数由 rpc-dispatcher.mjs 注入）
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  PROMPT_ENHANCER_MAX_PAYLOAD_BYTES,
  PROMPT_ENHANCER_ALLOWED_ACTIONS,
} from './constants.mjs';
import { formatJsonArgForEval, serializeJsonForEval } from './fs-atomic.mjs';
import { REFRESH_DOCK_AI, refreshLlmCacheFromLegacy } from './prism-dock-rpc.mjs';

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));

export async function handlePromptEnhancerBinding(
  rpc,
  entry,
  payload,
  executionContextId,
  { isTrustedHostContext, resolveTrustedBroadcastContextId, sendFireAndForgetEval } = {}
) {
  if (
    typeof isTrustedHostContext !== 'function' ||
    typeof resolveTrustedBroadcastContextId !== 'function' ||
    typeof sendFireAndForgetEval !== 'function'
  ) {
    return;
  }

  const initialCtx =
    typeof executionContextId === 'number' ? entry?.contextFrames?.get?.(executionContextId) : undefined;
  const expectedDocGen = typeof entry?.sidebarDocument === 'number' ? entry.sidebarDocument : null;
  const checkCtx = () =>
    isTrustedHostContext(entry, executionContextId, expectedDocGen, {
      stopped: Boolean(rpc?.channelOrchestrator?.services?._promptEnhancerStopped),
      expectedContext: initialCtx,
    });
  if (!checkCtx()) return;

  if (
    typeof payload !== 'string' ||
    payload.length > PROMPT_ENHANCER_MAX_PAYLOAD_BYTES ||
    Buffer.byteLength(payload, 'utf8') > PROMPT_ENHANCER_MAX_PAYLOAD_BYTES
  ) {
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return;
  }
  if (!isPlainObject(parsed)) return;

  const reqId = Number.isSafeInteger(parsed.id) && parsed.id >= 0 ? parsed.id : null;
  if (reqId === null) return;

  const action = typeof parsed.action === 'string' ? parsed.action.trim() : '';
  const sendResolve = async (res, raw = false) => {
    const safeId = Number(reqId) | 0;
    const rExpr = raw ? serializeJsonForEval(res) : formatJsonArgForEval(res);
    const expr = `(() => { const r = ${rExpr}; if (typeof window.__agPrismPromptEnhancerResolve === 'function') window.__agPrismPromptEnhancerResolve(${safeId}, r); else if (window.__agPrismPromptEnhancerBridge && typeof window.__agPrismPromptEnhancerBridge.resolve === 'function') window.__agPrismPromptEnhancerBridge.resolve(${safeId}, r); })()`;
    await sendFireAndForgetEval(entry.session, expr, executionContextId);
  };

  if (!PROMPT_ENHANCER_ALLOWED_ACTIONS.has(action)) {
    const errRes = { ok: false, error: `Unknown prompt enhancer action: ${action || 'empty'}` };
    if (checkCtx()) await sendResolve(errRes, true);
    return errRes;
  }

  let actionPayload = {};
  if (isPlainObject(parsed.payload)) actionPayload = parsed.payload;
  else if (isPlainObject(parsed.input)) actionPayload = parsed.input;
  else {
    actionPayload = { ...parsed };
    delete actionPayload.id;
    delete actionPayload.action;
  }

  let result;
  let svc = null;
  try {
    svc = await rpc?.channelOrchestrator?.ensurePromptEnhancerService?.();
    result =
      !svc || typeof svc.handleAction !== 'function'
        ? { ok: false, error: 'prompt_enhancer_service_unavailable' }
        : await svc.handleAction(action, actionPayload);
  } catch (err) {
    result = { ok: false, error: sanitizeSecretText(err?.message || err) };
  }

  const saved = action === 'save-config' && result?.ok;
  if (saved) {
    refreshLlmCacheFromLegacy(rpc, rpc.getCdp?.()?.readConfig?.()?.features?.ai === false ? 'off' : undefined);
  }

  if (checkCtx()) {
    await sendResolve(result);
  }

  if (saved) {
    let syncConfig = isPlainObject(result?.config) ? { ...result.config } : null;
    let syncEnabled = typeof result?.enabled === 'boolean' ? result.enabled : undefined;
    if ((!syncConfig || syncEnabled === undefined) && svc) {
      try {
        if (typeof svc.getPublicState === 'function') {
          const pub = await svc.getPublicState();
          if (!syncConfig && isPlainObject(pub?.config)) syncConfig = { ...pub.config };
          if (syncEnabled === undefined && typeof pub?.enabled === 'boolean') syncEnabled = pub.enabled;
        } else if (!syncConfig && typeof svc.getConfigSync === 'function') {
          const cfgSync = svc.getConfigSync();
          if (isPlainObject(cfgSync)) syncConfig = { ...cfgSync };
        }
      } catch {}
    }
    if (typeof syncEnabled === 'boolean') {
      syncConfig = syncConfig ? { ...syncConfig, enabled: syncEnabled } : { enabled: syncEnabled };
    }
    const applyStmt = syncConfig
      ? `try { window.__agPrismPromptEnhancer?.applyConfig?.(${serializeJsonForEval(syncConfig)}); } catch {}`
      : 'try { window.__agPrismPromptEnhancer?.sync?.(); } catch {}';
    const syncExpr = `(() => { ${applyStmt} ${REFRESH_DOCK_AI} })()`;
    const tasks = [];
    if (checkCtx()) {
      tasks.push(sendFireAndForgetEval(entry.session, syncExpr, executionContextId, 2000));
    }
    for (const other of rpc?.sessionRegistry?.sessions?.values?.() || []) {
      if (!other || other === entry || other.promptEnhancerSkipped) continue;
      const target = resolveTrustedBroadcastContextId(other);
      if (!target.ok) continue;
      tasks.push(sendFireAndForgetEval(other.session, syncExpr, target.contextId, 2000));
    }
    if (tasks.length > 0) await Promise.allSettled(tasks);
  }

  return result;
}
