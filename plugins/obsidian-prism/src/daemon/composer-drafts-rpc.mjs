// Ch25 Composer Drafts RPC 处理器（零环依赖：上下文守卫与 eval 辅助由 rpc-dispatcher.mjs 注入）
import { sanitizeSecretText } from '../../sidecars/daemon/redact.mjs';
import {
  COMPOSER_DRAFTS_MAX_PAYLOAD,
  COMPOSER_DRAFTS_ALLOWED_ACTIONS,
} from './constants.mjs';
import { formatJsonArgForEval, serializeJsonForEval } from './fs-atomic.mjs';
import { normalizeScopeKey } from './composer-drafts-store.mjs';

const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));

export async function handleComposerDraftsBinding(
  rpc,
  entry,
  payload,
  executionContextId,
  { isTrustedHostContext, resolveTrustedBroadcastContextId, sendFireAndForgetEval } = {}
) {
  if (typeof isTrustedHostContext !== 'function' || typeof sendFireAndForgetEval !== 'function') {
    return;
  }

  const initialCtx =
    typeof executionContextId === 'number' ? entry?.contextFrames?.get?.(executionContextId) : undefined;
  const expectedDocGen = typeof entry?.sidebarDocument === 'number' ? entry.sidebarDocument : null;
  const checkCtx = () =>
    isTrustedHostContext(entry, executionContextId, expectedDocGen, {
      stopped: Boolean(rpc?.channelOrchestrator?.services?._composerDraftsStopped),
      expectedContext: initialCtx,
    });
  if (!checkCtx()) return;

  if (
    typeof payload !== 'string' ||
    payload.length > COMPOSER_DRAFTS_MAX_PAYLOAD ||
    Buffer.byteLength(payload, 'utf8') > COMPOSER_DRAFTS_MAX_PAYLOAD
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
    const expr = `(() => { const r = ${rExpr}; if (typeof window.__agPrismComposerDraftsResolve === 'function') window.__agPrismComposerDraftsResolve(${safeId}, r); else if (window.__agPrismComposerDraftsBridge && typeof window.__agPrismComposerDraftsBridge.resolve === 'function') window.__agPrismComposerDraftsBridge.resolve(${safeId}, r); })()`;
    await sendFireAndForgetEval(entry.session, expr, executionContextId);
  };

  const cdp = typeof rpc?.getCdp === 'function' ? rpc.getCdp() : null;
  const readableCfg = typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null;
  const enabled =
    typeof cdp?.shouldEnableComposerDrafts === 'function'
      ? cdp.shouldEnableComposerDrafts(readableCfg)
      : Boolean(readableCfg && (readableCfg.composerDrafts === 'on' || readableCfg.composerDrafts === true));
  if (!enabled) {
    const disabledRes = { ok: false, error: 'composer_drafts_disabled' };
    if (checkCtx()) await sendResolve(disabledRes, true);
    return disabledRes;
  }

  if (!COMPOSER_DRAFTS_ALLOWED_ACTIONS.has(action)) {
    const errRes = { ok: false, error: `Unknown composer drafts action: ${action || 'empty'}` };
    if (checkCtx()) await sendResolve(errRes, true);
    return errRes;
  }

  const actionPayload = isPlainObject(parsed.payload) ? parsed.payload : {};

  let result;
  try {
    if (!checkCtx()) return;
    const store =
      typeof rpc?.channelOrchestrator?.getComposerDraftsStore === 'function'
        ? rpc.channelOrchestrator.getComposerDraftsStore()
        : rpc?.channelOrchestrator?.ensureComposerDraftsStore?.();
    if (!store) {
      result = { ok: false, error: 'composer_drafts_store_unavailable' };
    } else if (action === 'drafts-load') {
      result = store.load(normalizeScopeKey(actionPayload.scopeKey));
    } else if (action === 'drafts-upsert') {
      result = store.upsert(
        actionPayload.scopeKey,
        actionPayload.text,
        Number.isFinite(actionPayload.updatedAt) ? Number(actionPayload.updatedAt) : undefined
      );
    } else if (action === 'drafts-delete') {
      result = store.delete(actionPayload.scopeKey);
    } else {
      result = store.clear();
    }
  } catch (err) {
    result = { ok: false, error: sanitizeSecretText(err?.message || err) };
  }

  if (checkCtx()) {
    await sendResolve(result);
  }
  return result;
}
