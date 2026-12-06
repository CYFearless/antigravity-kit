// Obsidian Prism Swarm 汉化独立生命周期管理器（OOPIF + 同进程子 Frame + 隔离世界 host-i18n 协调，独立组合类，无原型 Mixin）
import { serializeJsonForEval } from './fs-atomic.mjs';
import { extractTargetCodeHash } from './channel-coordinator.mjs';

export class SwarmSessionManager {
  constructor({
    getCdp = () => null,
    isRunning = () => false,
    log = () => {},
    redact = (t) => String(t || ''),
    getBrowserSession = () => null,
    getSessions = () => new Map(),
    getManagedTimers = () => null,
    getChannelCacheOpts = () => null,
    scheduleBundleCacheFlush = () => {},
    attachDebounceMs = 250,
  } = {}) {
    this._getCdp = getCdp;
    this._isRunning = isRunning;
    this._log = log;
    this._redact = redact;
    this._getBrowserSession = getBrowserSession;
    this._getSessions = getSessions;
    this._getManagedTimers = getManagedTimers;
    this._getChannelCacheOpts = getChannelCacheOpts;
    this._scheduleBundleCacheFlush = scheduleBundleCacheFlush;
    this._attachDebounceMs =
      typeof attachDebounceMs === 'number' && Number.isFinite(attachDebounceMs) && attachDebounceMs >= 0
        ? attachDebounceMs
        : 250;

    this.swarmSessions = new Map();
    this._swarmAttaching = new Set();
    this._pendingAttachTimers = new Map();
    this.swarmI18nExpr = '';
    this.swarmI18nCodeHash = '';
  }

  _cancelPendingAttach(targetId) {
    if (!targetId) return false;
    const pending = this._pendingAttachTimers.get(targetId);
    if (!pending) return false;
    this._pendingAttachTimers.delete(targetId);
    if (pending.timer) {
      clearTimeout(pending.timer);
      this._getManagedTimers()?.delete(pending.timer);
      pending.timer = null;
    }
    const resolvers = pending.resolvers || [];
    pending.resolvers = [];
    for (const resolve of resolvers) {
      try { resolve(false); } catch {}
    }
    return true;
  }

  _cancelAllPendingAttaches() {
    for (const tid of [...this._pendingAttachTimers.keys()]) {
      this._cancelPendingAttach(tid);
    }
  }

  resetCompiledCache() {
    this.swarmI18nExpr = '';
    this.swarmI18nCodeHash = '';
  }

  _normalizeFrameUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    const hashIdx = s.indexOf('#');
    return hashIdx >= 0 ? s.slice(0, hashIdx) : s;
  }

  _buildPresenceProbeExpr(expectedHash) {
    const h = serializeJsonForEval(String(expectedHash || ''));
    return `(()=>{try{const s=window.__agPrismSwarmI18n;const st=s&&typeof s.getStatus==='function'?s.getStatus():null;return{mounted:Boolean(s&&s.__prismCodeHash===${h}&&st&&(st.status==='active'||st.status==='yielded'))};}catch{return{mounted:false};}})()`;
  }

  async _isSwarmI18nMounted(session, expectedHash, timeoutMs = 1200) {
    if (!session || session.closed || !expectedHash) return false;
    const res = await session.evaluate(this._buildPresenceProbeExpr(expectedHash), false, timeoutMs).catch(() => null);
    return Boolean(res && res.mounted === true);
  }

  isSwarmI18nEnabled(cfgOverride = null) {
    try {
      const cdp = this._getCdp();
      const cfg = cfgOverride || cdp?.readConfig?.();
      if (typeof cdp?.shouldEnableSwarmI18n === 'function') {
        return Boolean(cdp.shouldEnableSwarmI18n(cfg));
      }
      return false;
    } catch {
      return false;
    }
  }

  isSwarmTargetInfo(info) {
    if (!info || typeof info !== 'object') return false;
    if (info.type !== 'iframe' && info.type !== 'page') return false;
    const cdp = this._getCdp();
    if (typeof cdp?.isSwarmSidecarUrl !== 'function') return false;
    return Boolean(cdp.isSwarmSidecarUrl(info.url));
  }

  getSwarmI18nCleanupExpression() {
    const cdp = this._getCdp();
    return (
      cdp?.SWARM_I18N_REMOVE_EXPRESSION ||
      "(() => { try { window.__agPrismSwarmI18n?.destroy?.(); } catch {} try { document.documentElement?.removeAttribute?.('data-ag-prism-swarm-i18n'); } catch {} return { ok: true, status: 'off' }; })()"
    );
  }

  ensureSwarmI18nExpr(cfgOverride = null) {
    const cdp = this._getCdp();
    const cfg = cfgOverride || (typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null);
    if (!this.isSwarmI18nEnabled(cfg) || typeof cdp?.buildSwarmI18nExpression !== 'function') {
      this.swarmI18nExpr = '';
      this.swarmI18nCodeHash = '';
      return '';
    }
    if (this.swarmI18nExpr) return this.swarmI18nExpr;
    const chOpts = this._getChannelCacheOpts(true);
    const expr = chOpts ? cdp.buildSwarmI18nExpression(cfg, null, chOpts) : cdp.buildSwarmI18nExpression(cfg);
    if (chOpts && this._isRunning()) this._scheduleBundleCacheFlush();
    this.swarmI18nExpr = expr || '';
    this.swarmI18nCodeHash = this.swarmI18nExpr ? extractTargetCodeHash(this.swarmI18nExpr) : '';
    return this.swarmI18nExpr;
  }

  cleanupSwarmSessionLocal(targetId) {
    if (!targetId) return;
    this._cancelPendingAttach(targetId);
    this._swarmAttaching.delete(targetId);
    const entry = this.swarmSessions.get(targetId);
    if (!entry) return;
    this.swarmSessions.delete(targetId);
    if (entry._reloadTimer) {
      clearTimeout(entry._reloadTimer);
      this._getManagedTimers()?.delete(entry._reloadTimer);
      entry._reloadTimer = null;
    }
    try {
      const bSession = this._getBrowserSession();
      if (typeof entry.session?.detachLocal === 'function') {
        entry.session.detachLocal();
      } else if (typeof bSession?.offSession === 'function' && entry.sessionId) {
        bSession.offSession(entry.sessionId);
      }
    } catch {}
  }

  cleanupAllSwarmSessionsLocal() {
    this._cancelAllPendingAttaches();
    for (const tid of [...this.swarmSessions.keys()]) {
      this.cleanupSwarmSessionLocal(tid);
    }
    this.swarmSessions.clear();
    this._swarmAttaching.clear();
  }

  cleanupSwarmBySessionId(sessionId) {
    if (!sessionId) return;
    for (const [k, ent] of this.swarmSessions.entries()) {
      if (ent && ent.sessionId === sessionId) {
        this.cleanupSwarmSessionLocal(k);
        break;
      }
    }
  }

  async detachSwarmSession(targetId, cleanDom = true) {
    if (!targetId) return;
    this._cancelPendingAttach(targetId);
    this._swarmAttaching.delete(targetId);
    const entry = this.swarmSessions.get(targetId);
    if (!entry) return;
    this.swarmSessions.delete(targetId);
    if (entry._reloadTimer) {
      clearTimeout(entry._reloadTimer);
      this._getManagedTimers()?.delete(entry._reloadTimer);
      entry._reloadTimer = null;
    }
    const child = entry.session;
    const parent = entry.parentSession || this._getBrowserSession();
    try {
      if (child && !child.closed) {
        if (entry.scriptId) {
          await child
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 1800)
            .catch(() => {});
          entry.scriptId = null;
        }
        if (cleanDom) {
          await child.evaluate(this.getSwarmI18nCleanupExpression(), false, 2500).catch(() => {});
        }
      }
    } catch {}
    try {
      if (typeof child?.detachLocal === 'function') {
        child.detachLocal();
      } else if (typeof parent?.offSession === 'function' && entry.sessionId) {
        parent.offSession(entry.sessionId);
      }
    } catch {}
    try {
      if (parent && !parent.closed && entry.sessionId) {
        await parent.send('Target.detachFromTarget', { sessionId: entry.sessionId }, 1500).catch(() => {});
      }
    } catch {}
  }

  async detachAllSwarmSessions(cleanDom = false) {
    this._cancelAllPendingAttaches();
    const ids = [...this.swarmSessions.keys()];
    this._swarmAttaching.clear();
    if (ids.length === 0) return;
    await Promise.allSettled(ids.map((tid) => this.detachSwarmSession(tid, cleanDom)));
    this.swarmSessions.clear();
  }

  createSwarmChildSession(bSession, sessionId, targetId) {
    if (typeof bSession.createChildSession === 'function') {
      return bSession.createChildSession(sessionId, targetId);
    }
    let closed = false;
    return {
      sessionId,
      targetId,
      onClose: null,
      get closed() {
        return closed || Boolean(bSession.closed);
      },
      send(method, params = {}, timeoutMs = 5000) {
        if (closed || bSession.closed) return Promise.reject(new Error('CDP child session closed'));
        return bSession.send(method, params, timeoutMs, sessionId);
      },
      on(method, cb) {
        if (typeof bSession.onSessionEvent === 'function') {
          bSession.onSessionEvent(sessionId, method, cb);
        }
      },
      async evaluate(expression, awaitPromise = false, timeoutMs = 4000) {
        const res = await this.send(
          'Runtime.evaluate',
          { expression, returnByValue: true, awaitPromise },
          timeoutMs
        );
        if (res && res.exceptionDetails) {
          throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
        }
        return res && res.result ? res.result.value : undefined;
      },
      detachLocal() {
        closed = true;
        if (typeof bSession.offSession === 'function') bSession.offSession(sessionId);
      },
      close() {
        if (closed) return;
        this.detachLocal();
        if (!bSession.closed) {
          bSession.send('Target.detachFromTarget', { sessionId }, 1500).catch(() => {});
        }
      },
    };
  }

  async attachSwarmTarget(info, cfgOverride = null) {
    const bSession = this._getBrowserSession();
    if (!bSession || bSession.closed || !this._isRunning()) return null;
    const targetId = String(info?.targetId || info?.id || '').trim();
    if (!targetId || !this.isSwarmTargetInfo(info)) return null;
    this._cancelPendingAttach(targetId);

    const cdp = this._getCdp();
    const cfg = cfgOverride || (typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null);
    if (!this.isSwarmI18nEnabled(cfg)) {
      if (this.swarmSessions.has(targetId)) {
        await this.detachSwarmSession(targetId, true);
      }
      return null;
    }

    const safeUrl = this._redact(info.url || '');
    const safeTitle = this._redact(info.title || info.url || 'Swarm');
    const normFrameUrl = this._normalizeFrameUrl(safeUrl);

    const existing = this.swarmSessions.get(targetId);
    if (existing && !existing.session.closed) {
      const sameFrameUrl = Boolean(normFrameUrl && existing.frameUrl === normFrameUrl);
      existing.url = safeUrl;
      existing.frameUrl = normFrameUrl;
      existing.title = safeTitle;
      const swarmExpr = this.ensureSwarmI18nExpr(cfg);
      if (swarmExpr && (existing.codeHash !== this.swarmI18nCodeHash || !existing.scriptId)) {
        if (existing.scriptId) {
          await existing.session
            .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: existing.scriptId }, 1800)
            .catch(() => {});
          existing.scriptId = null;
        }
        const addRes = await existing.session
          .send('Page.addScriptToEvaluateOnNewDocument', { source: swarmExpr }, 2000)
          .catch(() => null);
        if (addRes && addRes.identifier) existing.scriptId = addRes.identifier;
        const alreadyMounted = sameFrameUrl && (await this._isSwarmI18nMounted(existing.session, this.swarmI18nCodeHash));
        if (!alreadyMounted) {
          await existing.session.evaluate(swarmExpr, false, 3500).catch(() => null);
        }
        existing.codeHash = this.swarmI18nCodeHash;
      }
      return existing;
    }

    if (this._swarmAttaching.has(targetId)) return null;
    this._swarmAttaching.add(targetId);
    let sessionId = '';
    let child = null;
    try {
      const swarmExpr = this.ensureSwarmI18nExpr(cfg);
      if (!swarmExpr) return null;

      const attached = await bSession.send('Target.attachToTarget', { targetId, flatten: true }, 2500);
      sessionId = String(attached?.sessionId || '').trim();
      if (!sessionId || !this._isRunning() || bSession.closed) {
        if (sessionId && !bSession.closed) {
          await bSession.send('Target.detachFromTarget', { sessionId }, 1500).catch(() => {});
        }
        return null;
      }

      const liveCfg = typeof this._getCdp()?.readConfig === 'function' ? this._getCdp().readConfig() : cfg;
      if (!this.isSwarmI18nEnabled(liveCfg)) {
        await bSession.send('Target.detachFromTarget', { sessionId }, 1500).catch(() => {});
        return null;
      }

      child = this.createSwarmChildSession(bSession, sessionId, targetId);
      await child.send('Page.enable', {}, 2000).catch(() => {});
      const addRes = await child
        .send('Page.addScriptToEvaluateOnNewDocument', { source: swarmExpr }, 2200)
        .catch(() => null);

      const entry = {
        targetId,
        sessionId,
        parentSession: bSession,
        session: child,
        url: safeUrl,
        frameUrl: normFrameUrl,
        title: safeTitle,
        scriptId: addRes && addRes.identifier ? addRes.identifier : null,
        codeHash: this.swarmI18nCodeHash,
        _reloadTimer: null,
      };
      this.swarmSessions.set(targetId, entry);

      const reapplyOnReload = () => {
        if (!this._isRunning() || child.closed || this.swarmSessions.get(targetId) !== entry) return;
        const managedTimers = this._getManagedTimers();
        if (entry._reloadTimer) {
          clearTimeout(entry._reloadTimer);
          managedTimers?.delete(entry._reloadTimer);
          entry._reloadTimer = null;
        }
        const t = setTimeout(async () => {
          entry._reloadTimer = null;
          managedTimers?.delete(t);
          if (!this._isRunning() || child.closed || this.swarmSessions.get(targetId) !== entry) return;
          const reloadCfg = typeof this._getCdp()?.readConfig === 'function' ? this._getCdp().readConfig() : null;
          if (!this.isSwarmI18nEnabled(reloadCfg)) {
            void this.detachSwarmSession(targetId, true).catch(() => {});
            return;
          }
          const exprNow = this.ensureSwarmI18nExpr(reloadCfg);
          if (!exprNow) return;
          // 优先极轻存在性检查：Page.addScriptToEvaluateOnNewDocument 已生效或未重载时跳过 34.7KB 重复注入
          if (this.swarmI18nCodeHash && (await this._isSwarmI18nMounted(child, this.swarmI18nCodeHash))) {
            entry.codeHash = this.swarmI18nCodeHash;
            return;
          }
          if (!this._isRunning() || child.closed || this.swarmSessions.get(targetId) !== entry) return;
          await child.evaluate(exprNow, false, 3500).catch(() => {});
          entry.codeHash = this.swarmI18nCodeHash;
        }, 60);
        if (typeof t.unref === 'function') t.unref();
        entry._reloadTimer = t;
        managedTimers?.add(t);
      };
      child.on('Page.domContentLoadedEventFired', reapplyOnReload);
      child.on('Page.loadEventFired', reapplyOnReload);

      const preMounted = this.swarmI18nCodeHash && (await this._isSwarmI18nMounted(child, this.swarmI18nCodeHash));
      const evalRes = preMounted ? { ok: true, status: 'reused' } : await child.evaluate(swarmExpr, false, 3500).catch(() => null);
      this._log(`[✓] Attached Swarm board i18n: ${safeTitle} (${evalRes?.status || 'ok'})`);
      return entry;
    } catch {
      if (child) {
        try {
          child.detachLocal();
        } catch {}
      }
      if (sessionId && !bSession.closed && !this.swarmSessions.has(targetId)) {
        await bSession.send('Target.detachFromTarget', { sessionId }, 1500).catch(() => {});
      }
      return null;
    } finally {
      this._swarmAttaching.delete(targetId);
    }
  }

  async handleSwarmTargetEvent(info) {
    if (!info || typeof info !== 'object') return;
    const tid = String(info.targetId || info.id || '').trim();
    if (!tid) return;
    if (!this.isSwarmTargetInfo(info)) {
      this._cancelPendingAttach(tid);
      if (this.swarmSessions.has(tid)) {
        await this.detachSwarmSession(tid, true);
      }
      return;
    }
    const cdp = this._getCdp();
    const cfg = typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null;
    if (!this.isSwarmI18nEnabled(cfg)) {
      this._cancelPendingAttach(tid);
      if (this.swarmSessions.has(tid)) {
        await this.detachSwarmSession(tid, true);
      }
      return;
    }
    if (this._attachDebounceMs <= 0 || this.swarmSessions.has(tid)) {
      await this.attachSwarmTarget(info, cfg);
      return;
    }
    return new Promise((resolve) => {
      let pending = this._pendingAttachTimers.get(tid);
      if (pending) {
        if (pending.timer) {
          clearTimeout(pending.timer);
          this._getManagedTimers()?.delete(pending.timer);
          pending.timer = null;
        }
        pending.info = info;
        pending.cfg = cfg;
        pending.resolvers.push(resolve);
      } else {
        pending = { timer: null, info, cfg, resolvers: [resolve] };
        this._pendingAttachTimers.set(tid, pending);
      }
      const timer = setTimeout(() => {
        if (this._pendingAttachTimers.get(tid) !== pending) return;
        this._pendingAttachTimers.delete(tid);
        this._getManagedTimers()?.delete(timer);
        pending.timer = null;
        const finish = (ok) => {
          const list = pending.resolvers || [];
          pending.resolvers = [];
          for (const done of list) {
            try { done(ok); } catch {}
          }
        };
        if (!this._isRunning() || this._getBrowserSession()?.closed) {
          finish(false);
          return;
        }
        const liveCdp = this._getCdp();
        const latestCfg = typeof liveCdp?.readConfig === 'function' ? liveCdp.readConfig() : pending.cfg;
        if (!this.isSwarmI18nEnabled(latestCfg)) {
          finish(false);
          return;
        }
        void this.attachSwarmTarget(pending.info, latestCfg)
          .then(() => finish(true))
          .catch(() => finish(false));
      }, this._attachDebounceMs);
      pending.timer = timer;
      this._getManagedTimers()?.add(timer);
    });
  }

  async scanExistingSwarmTargets(bSession = null) {
    const bs = bSession || this._getBrowserSession();
    if (!bs || bs.closed || !this._isRunning()) return 0;
    const cdp = this._getCdp();
    const cfg = typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null;
    if (!this.isSwarmI18nEnabled(cfg)) return 0;
    const res = await bs.send('Target.getTargets', {}, 2000).catch(() => null);
    const infos = Array.isArray(res?.targetInfos) ? res.targetInfos : [];
    const swarmInfos = infos.filter((info) => this.isSwarmTargetInfo(info));
    if (swarmInfos.length === 0) return 0;
    await Promise.allSettled(swarmInfos.map((info) => this.attachSwarmTarget(info, cfg)));
    return swarmInfos.length;
  }

  async injectSwarmIntoSubFrame(entry, frameId, ctxId, cfgOverride = null) {
    if (!entry || entry.session.closed || !frameId || typeof ctxId !== 'number') return;
    if (frameId === entry.mainFrameId) return;
    if (this.swarmSessions.has(frameId)) return;
    const cdp = this._getCdp();
    const cfg = cfgOverride || (typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null);
    if (!this.isSwarmI18nEnabled(cfg)) return;
    const expr = this.ensureSwarmI18nExpr(cfg);
    if (!expr) return;
    const sub = entry.swarmSubFrames?.get(frameId);
    if (sub && sub.mounted && sub.contextId === ctxId && sub.codeHash && sub.codeHash === this.swarmI18nCodeHash) {
      return;
    }
    const evalRes = await entry.session
      .send('Runtime.evaluate', { contextId: ctxId, expression: expr, returnByValue: true }, 3500)
      .catch(() => null);
    if (sub && evalRes && evalRes.result && evalRes.result.value && evalRes.result.value.ok) {
      sub.mounted = true;
      sub.codeHash = this.swarmI18nCodeHash;
    }
  }

  async cleanupSwarmSubFrames(entry, cleanDom = true) {
    if (!entry || !(entry.swarmSubFrames instanceof Map) || entry.swarmSubFrames.size === 0) return;
    if (cleanDom && !entry.session.closed) {
      const cleanupExpr = this.getSwarmI18nCleanupExpression();
      for (const sub of entry.swarmSubFrames.values()) {
        if (sub && typeof sub.contextId === 'number') {
          await entry.session
            .send('Runtime.evaluate', { contextId: sub.contextId, expression: cleanupExpr, returnByValue: true }, 2500)
            .catch(() => {});
          sub.mounted = false;
        }
      }
    }
  }

  async syncSwarmSessionsForConfig(cfgOverride = null) {
    const cdp = this._getCdp();
    const cfg = cfgOverride || (typeof cdp?.readConfig === 'function' ? cdp.readConfig() : null);
    const enabled = this.isSwarmI18nEnabled(cfg);
    const sessions = this._getSessions();
    if (!enabled) {
      this.swarmI18nExpr = '';
      this.swarmI18nCodeHash = '';
      await this.detachAllSwarmSessions(true);
      for (const entry of sessions.values()) {
        await this.cleanupSwarmSubFrames(entry, true).catch(() => {});
      }
      return;
    }
    if (this.swarmSessions.size > 0) {
      const swarmExpr = this.ensureSwarmI18nExpr(cfg);
      if (swarmExpr) {
        const entries = [...this.swarmSessions.values()];
        await Promise.allSettled(
          entries.map(async (entry) => {
            if (!entry || entry.session.closed) return;
            if (
              entry.scriptId &&
              this.swarmI18nCodeHash &&
              entry.codeHash === this.swarmI18nCodeHash &&
              (await this._isSwarmI18nMounted(entry.session, this.swarmI18nCodeHash))
            ) {
              return;
            }
            if (entry.scriptId) {
              await entry.session
                .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.scriptId }, 1800)
                .catch(() => {});
              entry.scriptId = null;
            }
            const addRes = await entry.session
              .send('Page.addScriptToEvaluateOnNewDocument', { source: swarmExpr }, 2000)
              .catch(() => null);
            if (addRes && addRes.identifier) entry.scriptId = addRes.identifier;
            await entry.session.evaluate(swarmExpr, false, 3500).catch(() => {});
            entry.codeHash = this.swarmI18nCodeHash;
          })
        );
      }
    } else {
      const bs = this._getBrowserSession();
      if (bs && !bs.closed) {
        await this.scanExistingSwarmTargets(bs).catch(() => {});
      }
    }
    for (const entry of sessions.values()) {
      if (!entry || entry.session.closed || !(entry.swarmSubFrames instanceof Map)) continue;
      for (const [fid, sub] of entry.swarmSubFrames.entries()) {
        if (sub && typeof sub.contextId === 'number') {
          await this.injectSwarmIntoSubFrame(entry, fid, sub.contextId, cfg).catch(() => {});
        }
      }
    }
  }

  getMainFrameIsolatedContextIds(entry, filterIds = null) {
    if (!entry || !(entry.contextFrames instanceof Map) || !entry.mainFrameId) return [];
    const allowSet = Array.isArray(filterIds) ? new Set(filterIds) : null;
    const ids = [];
    for (const [ctxId, meta] of entry.contextFrames.entries()) {
      if (typeof ctxId !== 'number' || !meta) continue;
      if (allowSet && !allowSet.has(ctxId)) continue;
      if (meta.frameId !== entry.mainFrameId) continue;
      if (meta.isDefault === true) continue;
      if (meta.type !== 'isolated') continue;
      ids.push(ctxId);
    }
    return ids;
  }

  async syncIsolatedHostI18n(entry, shouldPause, opts = null) {
    const empty = { attempted: 0, pausedAny: false, newlyPaused: false, resumedAny: false };
    if (!entry || !entry.session || entry.session.closed) return empty;
    const cdp = this._getCdp();
    const pauseExpr = cdp?.ISOLATED_HOST_I18N_PAUSE_EXPRESSION || '';
    const resumeExpr = cdp?.ISOLATED_HOST_I18N_RESUME_EXPRESSION || '';
    const expr = shouldPause ? pauseExpr : resumeExpr;
    if (!expr) return empty;
    if (!shouldPause && !entry.isolatedHostI18nPaused && !(opts && opts.force)) return empty;
    const ctxIds = this.getMainFrameIsolatedContextIds(entry, opts && opts.contextIds);
    if (ctxIds.length === 0) {
      if (!shouldPause) entry.isolatedHostI18nPaused = false;
      return empty;
    }
    if (!(entry.isolatedHostI18nNoExtCtxs instanceof Set)) {
      entry.isolatedHostI18nNoExtCtxs = new Set();
    }
    const skipCheckedNoExt = Boolean(shouldPause && opts && opts.skipNoExt);
    let attempted = 0;
    let pausedAny = false;
    let newlyPaused = false;
    let resumedAny = false;
    for (const ctxId of ctxIds) {
      if (entry.session.closed) break;
      if (skipCheckedNoExt && entry.isolatedHostI18nNoExtCtxs.has(ctxId)) continue;
      attempted += 1;
      const res = await entry.session
        .send('Runtime.evaluate', { contextId: ctxId, expression: expr, returnByValue: true }, 1800)
        .catch(() => null);
      const val = res && res.result ? res.result.value : null;
      if (shouldPause) {
        if (val && val.ok && val.paused) {
          pausedAny = true;
          entry.isolatedHostI18nNoExtCtxs.delete(ctxId);
          if (!val.alreadyPaused) newlyPaused = true;
        } else if (val && val.ok && val.detected === false) {
          entry.isolatedHostI18nNoExtCtxs.add(ctxId);
        }
      } else if (val && val.ok && val.resumed) {
        resumedAny = true;
      }
    }
    if (shouldPause) {
      if (pausedAny) entry.isolatedHostI18nPaused = true;
    } else {
      entry.isolatedHostI18nPaused = false;
    }
    return { attempted, pausedAny, newlyPaused, resumedAny };
  }

  async forceMainWorldHostI18nOffRescan(entry) {
    if (!entry || !entry.session || entry.session.closed) return;
    await entry.session
      .evaluate(
        "(() => { try { window.__agPrismHostI18n?.setMode?.('off', true); (window.__agPrism || window.__agClaudeStyle)?.sync?.(); } catch {} return true; })()",
        false,
        2500
      )
      .catch(() => {});
  }
}
