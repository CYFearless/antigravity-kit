// Obsidian Prism — Ch23 Prompt Enhancer Service (0 deps, llm-profiles.json + SSRF-hardened outbound)
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createLlmProfilesService, validateOutboundProfileUrl } from '../../src/daemon/llm-profiles-service.mjs';
import { cleanProfileInput, parseModels, requestModelsViaProxy, resolveConfiguredProxy, resolveConfiguredProxyMode } from '../../src/daemon/llm-profiles-ops.mjs';
import { assertNoSymlink, atomicWriteFileExclusiveSync, BLOCKED_AI_PORTS, isBlockedSsrfHost, isClashFakeIp, isExplicitLoopbackHost, isPrivateOrReservedIp, verifyOutboundUrlSafety } from '../../src/security/net-guard.mjs';
import { createProxyFetch } from '../../sidecars/daemon/proxy-fetch.mjs';
import {
  PROMPT_ENHANCER_ACTIONS,
  DEFAULT_PROMPT_ENHANCER_CONFIG,
  MAX_PROMPT_CHARS,
  MAX_ENHANCED_CHARS,
  MAX_RESPONSE_BYTES,
  ISSUE_MAP,
  isReasoningModel,
  clampMs,
  mkErr,
  fileRev,
  fmtFail,
  inferProto,
  normUrl,
  originOf,
  isMaskedKey,
  redactAll,
  classifyEnhancementTask,
  buildEnhancementSystemPrompt,
  sanitizeEnhancerTurns,
  sanitizePromptEnhancerConfig,
  extractAssistantResult,
  cleanEnhancedOutput,
  restoreMissingUrls,
  detectOutputIssue,
  buildModelsReq,
  buildChatReq,
  adaptBody,
  pinnedDirectReq,
  readBoundedText,
} from './enhancer-helpers.mjs';
export {
  PROMPT_ENHANCER_ACTIONS,
  DEFAULT_PROMPT_ENHANCER_CONFIG,
  MAX_PROMPT_CHARS,
  MAX_ENHANCED_CHARS,
  MAX_RESPONSE_BYTES,
  isReasoningModel,
  classifyEnhancementTask,
  buildEnhancementSystemPrompt,
  compactContextText,
  sanitizeEnhancerTurns,
  sanitizePromptEnhancerConfig,
  extractAssistantResult,
  stripPromptAsterisks,
  cleanEnhancedOutput,
  extractUrls,
  restoreMissingUrls,
  extractProtectedTokens,
  preservesProtectedTokens,
  detectOutputIssue,
} from './enhancer-helpers.mjs';
export class PromptEnhancerService {
  constructor(o = {}) {
    const exp = o.configDir ? path.resolve(o.configDir) : o.configFile ? path.dirname(path.resolve(o.configFile)) : '';
    this.configDir = exp || o.llmProfilesService?.configDir || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'obsidian-prism');
    this.legacyConfigDir = o.legacyConfigDir ? path.resolve(o.legacyConfigDir) : exp || path.join(os.homedir(), '.gemini', 'config');
    this.configFile = o.configFile ? path.resolve(o.configFile) : path.join(this.configDir, 'obsidian-prism-prompt-enhancer.json');
    this._fetchImpl = typeof o.fetchImpl === 'function' ? o.fetchImpl : null;
    this._requestImpl = typeof o.requestImpl === 'function' ? o.requestImpl : null;
    this._dnsLookup = typeof o.dnsLookup === 'function' ? o.dnsLookup : null;
    this._networkInterfacesFn = typeof o.networkInterfacesFn === 'function' ? o.networkInterfacesFn : null;
    this._env = o.env || null;
    this._platform = o.platform || null;
    this._execFileAsyncFn = typeof o.execFileAsyncFn === 'function' ? o.execFileAsyncFn : null;
    this._proxyResolver = o.proxyResolver || null;
    this._proxyFetch = typeof o.proxyFetch === 'function' ? o.proxyFetch : null;
    this._getEnabled = typeof o.getEnabled === 'function' ? o.getEnabled : null;
    this._requestTimeoutMs = o.requestTimeoutMs !== undefined ? clampMs(o.requestTimeoutMs) : null;
    this._logger = typeof o.logger === 'function' ? o.logger : null;
    this._llmProfilesService = o.llmProfilesService || createLlmProfilesService({
      ...(exp && { configDir: exp }), ...(o.legacyConfigDir && { legacyConfigDir: o.legacyConfigDir }),
      ...(this._fetchImpl && { fetchImpl: this._fetchImpl }), ...(this._dnsLookup && { dnsLookup: this._dnsLookup }), ...(this._logger && { logger: this._logger }),
    });
    this._config = null; this._configRev = undefined; this._inflight = new Map(); this._seq = 0;
  }

  _secrets(extra = []) {
    const list = (this._llmProfilesService?.loadStore?.()?.profiles || []).map((p) => p?.apiKey).filter(Boolean);
    for (const s of Array.isArray(extra) ? extra : [extra]) if (s) list.push(s);
    return list;
  }
  _log(tag, msg, extra = [], pxy = null) { if (this._logger) try { this._logger(`[prompt-enhancer] ${tag}: ${redactAll(msg, this._secrets(extra), pxy)}`); } catch {} }
  loadConfig() {
    const rev = fileRev(this.configFile);
    if (this._config && rev === this._configRev) return { ...this._config };
    try { if (rev !== null) { this._config = sanitizePromptEnhancerConfig(JSON.parse(fs.readFileSync(assertNoSymlink(this.configFile), 'utf8').replace(/^\uFEFF/, ''))); this._configRev = rev; return { ...this._config }; } }
    catch (e) { this._log('config-load', e?.message || String(e)); }
    this._config = sanitizePromptEnhancerConfig(DEFAULT_PROMPT_ENHANCER_CONFIG); this._configRev = null;
    return { ...this._config };
  }
  getConfigSync() { return this.loadConfig(); }
  saveConfig(patch = {}) {
    const next = sanitizePromptEnhancerConfig({ ...this.loadConfig(), ...(patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}) });
    assertNoSymlink(this.configFile);
    atomicWriteFileExclusiveSync(this.configFile, JSON.stringify(next, null, 2) + '\n', 0o600);
    this._config = next; this._configRev = fileRev(this.configFile);
    return { ok: true, config: { ...next }, ...next };
  }
  reloadConfig() { this._config = null; this._configRev = undefined; this._llmProfilesService?.reload?.(); return this.loadConfig(); }
  _isEnabled(store, payload = {}) { const f = this._getEnabled?.(); return f === false ? false : f === true || Boolean(store?.bindings?.promptEnhancer?.enabled) || payload?.enabled === true; }

  _resolveBackend(payload = {}) {
    const store = this._llmProfilesService.loadStore(), cfg = this.loadConfig();
    const binding = store?.bindings?.promptEnhancer || { enabled: false, profileId: '', modelOverride: '' };
    const profiles = Array.isArray(store?.profiles) ? store.profiles : [], secrets = profiles.map((p) => p?.apiKey).filter(Boolean);
    const reqPid = cleanProfileInput(payload?.profileId || cfg.profileId || binding.profileId || '');
    const profile = reqPid ? profiles.find((p) => p && p.id === reqPid && p.enabled !== false) || null : null;
    const hasDraft = typeof payload?.baseUrl === 'string' && cleanProfileInput(payload.baseUrl) !== '';
    const fail = (code, error, ex) => ({ ok: false, ready: false, code, reason: code, error, store, cfg, binding, secrets, profile: null, profileId: '', profileName: '', protocol: 'openai-compat', model: '', ...ex });
    if (!profile && !hasDraft) return fail('provider_profile_not_found', 'provider_profile_not_found');

    let baseUrl = profile?.baseUrl || '', apiKey = profile?.apiKey || '';
    if (hasDraft) {
      const cur = reqPid ? profiles.find((p) => p && p.id === reqPid) || null : null;
      if (cur?.apiKey && payload.clearApiKey !== true && isMaskedKey(payload.apiKey, cur.apiKey)) {
        const a = originOf(cur.baseUrl), b = originOf(payload.baseUrl);
        if (a ? (!b || b !== a) : true) return fail('ai_reenter_key_for_new_url', 'Re-enter API key when changing endpoint URL', { profile: cur, profileId: cur.id, profileName: cur.name, protocol: inferProto(payload?.protocol ?? cur.protocol, payload.baseUrl) });
      }
      baseUrl = cleanProfileInput(payload.baseUrl);
      apiKey = payload.clearApiKey === true ? '' : !isMaskedKey(payload.apiKey, cur?.apiKey) ? cleanProfileInput(payload.apiKey) : (cur?.apiKey || '');
    } else if (payload?.apiKey !== undefined && !isMaskedKey(payload.apiKey, profile?.apiKey)) apiKey = cleanProfileInput(payload.apiKey);

    const protocol = inferProto(payload?.protocol ?? profile?.protocol, baseUrl);
    const model = cleanProfileInput(payload?.model || cfg.model || binding.modelOverride || profile?.defaultModel || '');
    const code = baseUrl ? (model ? '' : 'missing_model') : 'invalid_url';
    return {
      ok: Boolean(baseUrl), ready: Boolean(baseUrl && model), code, reason: code, error: code === 'invalid_url' ? 'Base URL is required' : code,
      store, cfg, binding, secrets: apiKey ? [...new Set([...secrets, apiKey])] : secrets,
      profile: { id: profile?.id || reqPid || 'draft', name: profile?.name || 'Draft', protocol, baseUrl, apiKey, defaultModel: profile?.defaultModel || '', timeoutMs: clampMs(payload?.timeoutMs ?? profile?.timeoutMs), useProxy: typeof payload?.useProxy === 'boolean' ? payload.useProxy : profile ? profile.useProxy !== false : true, allowInsecureHttp: typeof payload?.allowInsecureHttp === 'boolean' ? payload.allowInsecureHttp : Boolean(profile?.allowInsecureHttp) },
      profileId: profile?.id || '', profileName: profile?.name || '', protocol, model,
    };
  }

  getPublicState() {
    const store = this._llmProfilesService.loadStore(), san = this._llmProfilesService.getSanitizedState(), cfg = this.loadConfig(), b = this._resolveBackend();
    return { ok: true, enabled: this._isEnabled(store), config: { ...cfg }, binding: { ...(store?.bindings?.promptEnhancer || { enabled: false, profileId: '', modelOverride: '' }) }, profiles: san.profiles, backend: { ready: b.ready, profileId: b.profileId, profileName: b.profileName, protocol: b.protocol, model: b.model, ...(b.ready ? {} : { code: b.code }) } };
  }

  async _sendOutbound(targetUrl, init, profile, opts = {}) {
    const secrets = opts.secrets || this._secrets(profile?.apiKey), allowHttp = Boolean(profile?.allowInsecureHttp);
    const blk = (code, error, ex) => ({ ok: false, blocked: true, code, error, latencyMs: 0, ...ex });
    const blkErr = (e, pxy = null, netFb = false) => {
      const safe = redactAll(e?.message || String(e), secrets, pxy);
      const code = e?.reason === 'http_requires_opt_in' ? 'invalid_url' : /blocked|SSRF|private|reserved|port|protocol|credentials/i.test(safe) ? 'ssrf_blocked' : netFb ? 'network_unreachable' : 'invalid_url';
      return blk(code, safe, e?.reason && { reason: e.reason });
    };
    let cleanUrl, host;
    try {
      const u = new URL(normUrl(targetUrl));
      host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
      if (BLOCKED_AI_PORTS.has(u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80) || isBlockedSsrfHost(host)) throw new Error('Blocked endpoint (SSRF protection)');
      await validateOutboundProfileUrl(u.toString(), { skipDnsLookup: true, allowInsecureHttp: allowHttp });
      await verifyOutboundUrlSafety(u.toString(), { skipDnsLookup: true });
      cleanUrl = u.toString();
    } catch (e) { return blkErr(e); }

    const customFetch = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : this._fetchImpl;
    const customReq = typeof opts.requestImpl === 'function' ? opts.requestImpl : this._requestImpl;
    const timeoutMs = clampMs(opts.timeoutMs ?? this._requestTimeoutMs ?? profile?.timeoutMs);
    const maxBytes = Number(opts.maxResponseBytes) > 0 ? Number(opts.maxResponseBytes) : MAX_RESPONSE_BYTES;
    const dnsLookup = opts.dnsLookup || this._dnsLookup || undefined;
    const ctl = new AbortController(), ext = opts.signal || init?.signal || null;
    const onExt = () => ctl.abort(ext?.reason || mkErr('Request aborted', { name: 'AbortError' }));
    if (ext) { if (ext.aborted) onExt(); else ext.addEventListener('abort', onExt, { once: true }); }
    const timer = setTimeout(() => ctl.abort(mkErr(`Request timed out after ${timeoutMs}ms`, { name: 'TimeoutError' })), timeoutMs);
    timer.unref?.();

    const t0 = performance.now(); let proxy = null;
    try {
      const pOpts = {
        configDir: this.configDir,
        legacyConfigDir: this.legacyConfigDir,
        proxyResolver: this._proxyResolver || undefined,
        proxyFetch: this._proxyFetch || undefined,
        dnsLookup,
        signal: ctl.signal,
        env: opts.env ?? this._env ?? undefined,
        platform: opts.platform ?? this._platform ?? undefined,
        execFileAsyncFn: opts.execFileAsyncFn ?? this._execFileAsyncFn ?? undefined,
        tlsOptions: opts.tlsOptions,
        maxResponseBytes: maxBytes,
      };
      const useProxy = profile?.useProxy !== false;
      proxy = !customFetch && !customReq && useProxy ? await resolveConfiguredProxy(cleanUrl, pOpts) : null;
      const effectiveProxyMode = !useProxy ? 'direct' : await resolveConfiguredProxyMode(pOpts);
      const opaque = !customFetch && !customReq && useProxy && this._proxyFetch && typeof this._proxyFetch.resolveProxyForUrl !== 'function';
      if ((proxy || opaque) && (isExplicitLoopbackHost(host) || (net.isIP(host) && isPrivateOrReservedIp(host)))) {
        this._log('outbound-blocked', 'Blocked proxy target (SSRF protection)', secrets, proxy);
        return blk('ssrf_blocked', 'Blocked proxy target (SSRF protection)');
      }
      let safety;
      try {
        safety = await validateOutboundProfileUrl(cleanUrl, {
          dnsLookup,
          skipDnsLookup: Boolean(opts.skipDnsLookup),
          allowUnresolvedForProxy: Boolean(opts.allowUnresolvedForProxy || proxy),
          proxyMode: effectiveProxyMode,
          networkInterfacesFn: opts.networkInterfacesFn || this._networkInterfacesFn || undefined,
          platform: opts.platform ?? this._platform ?? undefined,
          allowInsecureHttp: allowHttp,
        });
      }
      catch (e) { const out = blkErr(e, proxy, true); this._log('outbound-blocked', out.error, secrets, proxy); return out; }

      const addrs = (Array.isArray(safety?.resolvedAddresses) ? safety.resolvedAddresses : []).map((a) => String(a || '').trim().replace(/^\[|\]$/g, '')).filter(Boolean);
      const ip = (proxy ? addrs.filter((a) => !isClashFakeIp(a)) : addrs)[0] || '', fam = net.isIP(ip);
      if (!customFetch && !opaque && !opts.allowUnresolvedForProxy && !proxy && fam !== 4 && fam !== 6 && !opts.skipDnsLookup) {
        this._log('outbound-blocked', 'Blocked outbound request: no validated IP for DNS pinning', secrets);
        return blk('ssrf_blocked', 'Blocked outbound request: no validated IP for DNS pinning');
      }

      const reqInit = { ...init, redirect: 'error', signal: ctl.signal };
      const res = customFetch ? await customFetch(cleanUrl, reqInit)
        : proxy ? (await requestModelsViaProxy(cleanUrl, reqInit, ip, { ...pOpts, proxy, allowInsecureHttp: allowHttp, allowPrivateIp: false }) || await createProxyFetch({ env: {}, config: { proxyMode: 'custom', customProxyUrl: proxy.href || `${proxy.protocol}//${proxy.hostname}:${proxy.port}/` }, dnsLookup, tlsOptions: opts.tlsOptions, maxResponseBytes: maxBytes, allowInsecureHttp: allowHttp, allowPrivateIp: false, directFetchFn: () => { throw new Error('Proxy unavailable'); } })(cleanUrl, reqInit))
        : opaque ? await this._proxyFetch(cleanUrl, reqInit)
        : await pinnedDirectReq(cleanUrl, reqInit, ip, fam, { timeoutMs, signal: ctl.signal, requestImpl: customReq, maxResponseBytes: maxBytes });

      const latencyMs = Math.max(0, Math.round(performance.now() - t0));
      if (res.status >= 300 && res.status < 400) {
        try { await res.body?.cancel?.(); } catch {}
        const msg = `Blocked redirect response (HTTP ${res.status})`;
        this._log('outbound-redirect', msg, secrets, proxy);
        return blk('ssrf_blocked', msg, { status: res.status, latencyMs });
      }
      const text = await readBoundedText(res, res.ok ? maxBytes : Math.min(maxBytes, 16384));
      if (!res.ok) {
        const snip = redactAll(text, secrets, proxy).slice(0, 512).trim(), safe = snip ? `HTTP ${res.status}: ${snip}` : `HTTP ${res.status}`;
        this._log('outbound-http', safe, secrets, proxy);
        return { ok: false, status: res.status, latencyMs, rawText: text, error: safe };
      }
      return { ok: true, status: res.status, latencyMs, text, endpoint: redactAll(cleanUrl, secrets, proxy) };
    } catch (e) {
      const latencyMs = Math.max(0, Math.round(performance.now() - t0)), raw = e?.message || String(e || 'Request failed');
      const safe = redactAll(e?.cause?.message ? `${raw} (${e.cause.message})` : raw, secrets, proxy);
      if (ext?.aborted && e?.name !== 'TimeoutError') return { ok: false, cancelled: true, reason: 'cancelled', latencyMs, error: 'cancelled' };
      if (e?.name === 'TimeoutError' || /timed out/i.test(safe)) return { ok: false, code: 'timeout', reason: 'timeout', latencyMs, error: safe };
      if (/redirect/i.test(safe)) return blk('ssrf_blocked', safe, { latencyMs });
      if (e?.code === 'response_too_large') return { ok: false, code: 'response_too_large', reason: 'response-too-large', latencyMs, error: safe };
      this._log('outbound-error', safe, secrets, proxy);
      return { ok: false, code: e?.code === 'proxy_error' ? 'proxy_error' : 'network_unreachable', latencyMs, error: safe };
    } finally { clearTimeout(timer); if (ext) try { ext.removeEventListener('abort', onExt); } catch {} }
  }

  async _sendChat(params, profile, opts = {}) {
    const req = buildChatReq(params), extraKeys = params.extraBody && typeof params.extraBody === 'object' ? Object.keys(params.extraBody) : [];
    let res = await this._sendOutbound(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) }, profile, opts);
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const adapted = adaptBody(req.body, req.protocol, res.rawText || res.error, extraKeys);
      if (adapted) res = await this._sendOutbound(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(adapted) }, profile, opts);
    }
    return { res, protocol: req.protocol };
  }

  async _probeModels(r) {
    const probe = buildModelsReq(r.profile);
    return { probe, res: await this._sendOutbound(probe.url, { method: 'GET', headers: probe.headers }, r.profile, { secrets: r.secrets, timeoutMs: r.profile.timeoutMs }) };
  }

  async fetchModels(payload = {}) {
    const r = this._resolveBackend(payload);
    if (!r.ok) return { ok: false, code: r.code, reason: r.reason, error: r.error };
    const { probe, res } = await this._probeModels(r);
    if (!res.ok) return fmtFail(res);
    try {
      const models = (await parseModels({ text: async () => res.text }, r.secrets)).filter((m) => !r.secrets.some((s) => s && m.includes(s)));
      return { ok: true, models, count: models.length, endpoint: res.endpoint, protocol: probe.protocol, latencyMs: res.latencyMs };
    } catch (e) { return { ok: false, code: e?.code === 'invalid_response' ? 'invalid_response' : 'network_unreachable', status: res.status, latencyMs: res.latencyMs, error: redactAll(e?.message || String(e), r.secrets) }; }
  }

  async testConnection(payload = {}) {
    const r = this._resolveBackend(payload);
    if (!r.profile || r.code === 'ai_reenter_key_for_new_url' || r.code === 'invalid_url') return { ok: false, code: r.code, reason: r.reason, error: r.error, latencyMs: 0 };
    if (!r.model) { const { probe, res } = await this._probeModels(r); return res.ok ? { ok: true, status: res.status, latencyMs: res.latencyMs, protocol: probe.protocol, endpoint: res.endpoint } : fmtFail(res); }
    const { res, protocol } = await this._sendChat({ baseUrl: r.profile.baseUrl, apiKey: r.profile.apiKey, protocol: r.protocol, model: r.model, messages: [{ role: 'user', content: 'Reply with OK.' }], temperature: 0.2, maxTokens: isReasoningModel(r.model) ? 512 : 64 }, r.profile, { secrets: r.secrets, timeoutMs: r.profile.timeoutMs });
    if (!res.ok) return fmtFail(res, { model: r.model });
    let parsed;
    try { parsed = JSON.parse(res.text); } catch { return { ok: false, code: 'invalid_response', status: res.status, latencyMs: res.latencyMs, model: r.model, error: 'Invalid JSON response' }; }
    const ex = extractAssistantResult(parsed, protocol);
    if (ex.truncated && !ex.text.trim()) return { ok: false, reason: 'truncated', error: 'prompt_enhancement_truncated', status: res.status, latencyMs: res.latencyMs, model: r.model };
    const reply = redactAll(cleanEnhancedOutput(ex.text), r.secrets, null).slice(0, 80);
    return reply ? { ok: true, status: res.status, latencyMs: res.latencyMs, protocol, model: r.model, profileId: r.profileId, reply } : { ok: false, code: 'empty_reply', status: res.status, latencyMs: res.latencyMs, model: r.model, error: 'Model returned empty reply' };
  }

  cancel(requestId = '') {
    const id = String((typeof requestId === 'object' && requestId !== null ? requestId.requestId : requestId) || '').trim();
    if (!id) {
      let count = 0;
      for (const ctl of this._inflight.values()) { try { ctl.abort(mkErr('Request cancelled', { name: 'AbortError' })); count += 1; } catch {} }
      this._inflight.clear();
      return { ok: true, cancelled: count > 0, count };
    }
    const ctl = this._inflight.get(id);
    if (!ctl) return { ok: true, cancelled: false };
    this._inflight.delete(id);
    try { ctl.abort(mkErr('Request cancelled', { name: 'AbortError' })); } catch {}
    return { ok: true, cancelled: true };
  }
  cancelRequest(id = '') { return this.cancel(id); }

  async enhance(payload = {}) {
    const store = this._llmProfilesService.loadStore();
    if (!this._isEnabled(store, payload)) return { ok: false, reason: 'disabled', error: 'prompt_enhancer_disabled' };
    const raw = payload?.prompt ?? payload?.text ?? payload?.input ?? '', original = typeof raw === 'string' ? raw : String(raw ?? '');
    if (!original.trim()) return { ok: false, reason: 'empty-prompt', error: 'prompt_empty' };
    if (original.length > MAX_PROMPT_CHARS) return { ok: false, reason: 'input-too-long', error: 'prompt_too_long', maxChars: MAX_PROMPT_CHARS, actualChars: original.length };
    const r = this._resolveBackend(payload);
    if (!r.ready) return { ok: false, code: r.code, reason: r.reason, error: r.error };

    const incCtx = payload?.includeRecentContext !== undefined ? Boolean(payload.includeRecentContext) : Boolean(r.cfg.includeRecentContext);
    const ctxCnt = Number.isFinite(Number(payload?.recentContextCount)) ? Math.max(1, Math.min(10, Math.round(Number(payload.recentContextCount)))) : r.cfg.recentContextCount;
    const rawTurns = payload?.turns ?? payload?.recentContext ?? payload?.contextTurns;
    const turns = incCtx && Array.isArray(rawTurns) && rawTurns.length ? sanitizeEnhancerTurns(rawTurns, { secretKeys: r.secrets, maxTurns: ctxCnt * 2 }) : [];
    const taskType = classifyEnhancementTask(original);
    const systemPrompt = buildEnhancementSystemPrompt(taskType, { lang: payload?.lang, includeRecentContext: turns.length > 0 });
    const safeOutboundPrompt = redactAll(original, r.secrets, null);
    const userMessage = `${turns.length ? `<recent_context>\n${turns.map((t) => `[${t.role}]\n${t.text}`).join('\n\n')}\n</recent_context>\n\n` : ''}<raw_prompt>\n${safeOutboundPrompt}\n</raw_prompt>`;

    const reqId = String(payload?.requestId || `enh_${Date.now()}_${++this._seq}`).trim();
    this._inflight.get(reqId)?.abort?.(mkErr('Replaced', { name: 'AbortError' }));
    const ctl = new AbortController(); this._inflight.set(reqId, ctl);
    const ext = payload?.signal || null, onExt = () => ctl.abort(ext?.reason || mkErr('Request cancelled', { name: 'AbortError' }));
    if (ext) { if (ext.aborted) onExt(); else ext.addEventListener('abort', onExt, { once: true }); }

    try {
      const maxTokens = isReasoningModel(r.model) ? Math.min(8192, Math.max(2048, Math.ceil(original.length * 2))) : Math.min(4096, Math.max(1024, Math.ceil(original.length * 1.5)));
      const { res, protocol } = await this._sendChat({ baseUrl: r.profile.baseUrl, apiKey: r.profile.apiKey, protocol: r.protocol, model: r.model, systemPrompt, messages: [{ role: 'user', content: userMessage }], temperature: 0.3, maxTokens, extraBody: payload?.extraBody || null }, r.profile, { secrets: r.secrets, signal: ctl.signal, timeoutMs: r.profile.timeoutMs });
      const fail = (reason, error, ex) => ({ ok: false, reason, error, latencyMs: res.latencyMs, ...ex });
      if (!res.ok) return res.cancelled ? { ok: false, cancelled: true, reason: 'cancelled', error: 'cancelled' } : res.blocked ? fmtFail(res) : res.reason === 'timeout' ? fail('timeout', res.error, { code: 'timeout' }) : fmtFail(res, { reason: 'upstream-error' });
      let parsed;
      try { parsed = JSON.parse(res.text); } catch { return fail('invalid_response', 'Invalid JSON response', { code: 'invalid_response', status: res.status }); }
      const ex = extractAssistantResult(parsed, protocol);
      if (ex.truncated) return fail('truncated', 'prompt_enhancement_truncated', { finishReason: ex.finishReason });
      if (ex.blocked) return fail('safety-blocked', ex.blockReason || 'prompt_enhancement_blocked', { finishReason: ex.finishReason });
      let enhanced = cleanEnhancedOutput(ex.text);
      if (enhanced.length > MAX_ENHANCED_CHARS) return fail('truncated', 'prompt_enhancement_truncated');
      enhanced = restoreMissingUrls(original, enhanced);
      if (enhanced.length > MAX_ENHANCED_CHARS) return fail('truncated', 'prompt_enhancement_truncated');
      enhanced = redactAll(enhanced, r.secrets, null);
      const issue = detectOutputIssue(original, enhanced, ex);
      if (issue && ISSUE_MAP[issue]) return fail(ISSUE_MAP[issue][0], ISSUE_MAP[issue][1]);
      const tokensPreserved = issue !== 'missing-tokens';
      const warning = issue === 'missing-tokens' || issue === 'language-mismatch' ? issue : '';
      return { ok: true, enhanced, original, taskType, model: r.model, protocol, profileId: r.profileId, profileName: r.profileName, latencyMs: res.latencyMs, tokensPreserved, ...(warning && { warning }), ...(ex.finishReason && { finishReason: ex.finishReason }) };
    } finally {
      if (ext) try { ext.removeEventListener('abort', onExt); } catch {}
      if (this._inflight.get(reqId) === ctl) this._inflight.delete(reqId);
    }
  }

  async handleAction(action, payload = {}) {
    if (!PROMPT_ENHANCER_ACTIONS.has(action)) return { ok: false, error: `Unsupported prompt enhancer action: ${String(action || '')}` };
    const map = { 'get-config': () => this.getPublicState(), 'save-config': () => (this.saveConfig(payload), this.getPublicState()), 'fetch-models': () => this.fetchModels(payload), 'test-connection': () => this.testConnection(payload), enhance: () => this.enhance(payload), cancel: () => this.cancel(payload) };
    return map[action]();
  }

  dispose() { this.cancel(); }
}

export function createPromptEnhancerService(options = {}) { return new PromptEnhancerService(options); }
export default createPromptEnhancerService;
