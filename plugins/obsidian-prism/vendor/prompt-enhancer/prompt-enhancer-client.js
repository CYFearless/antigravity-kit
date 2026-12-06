// Obsidian Prism — Ch23 Prompt Enhancer Client (热重载安全、零泄漏监听器、超长防截断与一键还原)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const MAX_REQUEST_CHARS = 10000, UNDO_STORAGE_KEY = 'agPrism.promptEnhancer.undo.v1';
  const UNDO_TTL_MS = 15 * 60 * 1000, MAX_UNDO_ENTRIES = 24, DEFAULT_RPC_TIMEOUT_MS = 65000, MSG_DURATION_MS = 4500;
  const STYLE_ID = 'ag-prism-prompt-enhancer-css', HTML_ATTR = 'data-ag-prism-prompt-enhancer';
  const BINDING_NAME = '__agPrismPromptEnhancerCall', SVG_NS = 'http://www.w3.org/2000/svg', TID = 'prism-prompt-enhancer-';

  // @host-compat composerEditor / composerFooter / conversationView (src/compat/host-selectors.cjs)
  const ROOT_SEL = '[data-testid="agent-input-box"],[data-testid="composer-editor"],.surface-composer';
  const ED_SEL = '[data-lexical-editor="true"],[contenteditable="true"],textarea,div[role="textbox"][contenteditable="true"]';
  const FOOT_SEL = '.agy-composer-footer,[data-testid="composer-footer"],[data-testid="agent-input-footer"],[data-testid="input-box-bottom-toolbar"]';
  const VIEW_SEL = '[data-testid="conversation-view"],[data-cascade-id],.agy-conversation,[data-testid="chat-panel"]';
  const TURN_SEL = '[data-testid="user-message-content"],[data-testid="user-message-bubble"],[data-testid="planner-response-text"],[data-testid="agent-response"]';
  const EXCL_SEL = `[data-testid="${TID}panel"],[data-side-panel-focus-scope="true"],[data-testid="side-question-panel"],[data-testid="subagent-tab-conversation"]`;
  const NO_TR = { translate: 'no', 'data-no-translate': 'true', 'data-ag-localization-skip': 'true', 'data-agy-no-translate': 'true', 'data-antigravity-zh-skip': '1', 'data-ag-no-i18n': '', 'data-ag-owned': '1', 'data-ag-prism-pe-owned': '1' };

  const FALLBACK_LABELS = Object.freeze({
    button: 'Enhance', buttonTitle: 'Enhance prompt', loading: 'Enhancing...', cancel: 'Cancel',
    panelTitle: 'Prompt Preview', close: 'Close', tabOriginal: 'Original', tabEnhanced: 'Enhanced',
    copy: 'Copy', copied: 'Copied', edit: 'Edit', doneEdit: 'Done', retry: 'Retry', replace: 'Replace',
    preview: 'Preview', restore: 'Restore', restoreTitle: 'Restore original draft',
    restored: 'Original draft restored', restoreConflict: 'Draft edited manually; restore skipped.',
    replaced: 'Replaced with enhanced prompt', emptyInput: 'Enter a prompt first.',
    tooLong: 'Input exceeds 10,000 characters; original draft preserved intact.',
    replaceConflict: 'Draft changed while waiting; new draft preserved.',
    tokenWarning: 'Protected tokens may have changed. Review in preview before replacing.',
    langWarning: 'Output language differs from original prompt. Review in preview before replacing.',
    bridgeOffline: 'Service offline.', failed: 'Enhancement failed.', cancelled: 'Cancelled.', charCount: 'chars',
  });

  const loadPanelApi = () => G.__agPrismPromptEnhancerPanelFactory || (typeof require === 'function' ? T(() => require('./prompt-enhancer-panel.js')) : null) || null;
  const getEnhancerCss = () => loadPanelApi()?.ENHANCER_CSS || '';

  const T = (fn) => { try { return fn(); } catch {} }, isFn = (v) => typeof v === 'function', isStr = (v) => typeof v === 'string';
  const normCmp = (v) => (isStr(v) ? v.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n') : ''), sameEditorText = (a, b) => normCmp(a) === normCmp(b);

  function sanitizeEnhancedText(raw) {
    if (!isStr(raw)) return '';
    const s = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!s) return '';
    const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```$/.exec(s);
    return m && !m[1].includes('\n```') ? m[1].trim() : s;
  }

  function setAttrs(el, map) {
    if (!el || !map || !isFn(el.setAttribute)) return el;
    for (const [k, v] of Object.entries(map)) {
      if (k === 'type' && el.tagName === 'BUTTON') el.type = v;
      else el.setAttribute(k, v);
    }
    return el;
  }

  const setHidden = (el, hide) => { if (el) { el.hidden = Boolean(hide); hide ? el.setAttribute?.('hidden', '') : el.removeAttribute?.('hidden'); } };
  const markOwned = (el) => setAttrs(el, NO_TR);
  const mkEl = (doc, tag, cls, attrs, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) setAttrs(n, attrs);
    if (isStr(text)) n.textContent = text;
    return n;
  };
  const appendAll = (p, list) => { for (let i = 0; i < list.length; i++) if (list[i]) p.appendChild(list[i]); return p; };

  function isOwnNode(n) {
    if (!n || n.nodeType !== 1) return false;
    return n.id === STYLE_ID || Boolean(n.hasAttribute?.('data-ag-prism-pe-owned')) || String(n.getAttribute?.('data-testid') || '').startsWith(TID) || Boolean(n.closest?.('[data-ag-prism-pe-owned="1"]'));
  }

  function createSvgIcon(doc, kind) {
    if (!isFn(doc?.createElementNS)) return null;
    return T(() => {
      const svg = setAttrs(doc.createElementNS(SVG_NS, 'svg'), { viewBox: '0 0 16 16', width: '13', height: '13', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', kind === 'restore' ? 'M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6.5M3.5 6.5L6 4M3.5 6.5L6 9' : kind === 'close' ? 'M4 4l8 8M12 4l-8 8' : 'M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z');
      svg.appendChild(p);
      return svg;
    }) || null;
  }

  function createBridge(win) {
    let seq = 0, disposed = false;
    const pending = new Map();
    const resolve = (id, res) => {
      const e = pending.get(Number(id));
      if (!e) return false;
      pending.delete(Number(id)); clearTimeout(e.timer); e.resolve(res);
      return true;
    };
    const call = (action, payload, timeoutMs) => {
      if (disposed) return Promise.resolve({ ok: false, reason: 'bridge-disposed' });
      const fn = (win && isFn(win[BINDING_NAME])) ? win[BINDING_NAME] : G[BINDING_NAME];
      if (!isFn(fn)) return Promise.resolve({ ok: false, reason: 'bridge-offline' });
      const id = ++seq, ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : DEFAULT_RPC_TIMEOUT_MS;
      return new Promise((resFn) => {
        const timer = setTimeout(() => { pending.delete(id); resFn({ ok: false, reason: 'rpc-timeout' }); }, ms);
        timer?.unref?.(); pending.set(id, { resolve: resFn, timer });
        try { fn(JSON.stringify({ id, action, payload: payload || {} })); }
        catch (err) { clearTimeout(timer); pending.delete(id); resFn({ ok: false, reason: 'rpc-throw', error: String(err?.message || err) }); }
      });
    };
    const clearPending = (reason = 'cancelled') => {
      for (const [, e] of pending.entries()) {
        clearTimeout(e.timer);
        T(() => e.resolve({ ok: false, reason }));
      }
      pending.clear();
    };
    const dispose = () => {
      disposed = true;
      clearPending('bridge-disposed');
    };
    return { call, resolve, clearPending, dispose, isDisposed: () => disposed };
  }

  function isVisibleNode(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    const st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
    return !el.closest?.('[hidden],.hidden') && (!isFn(el.checkVisibility) || el.checkVisibility());
  }

  const isExcluded = (el) => Boolean(el?.closest?.(EXCL_SEL));
  const readEditor = (ed) => (!ed ? '' : isStr(ed.value) ? ed.value : isStr(ed.__lexicalTextContent) ? ed.__lexicalTextContent : isStr(ed.innerText) ? ed.innerText.replace(/\u00a0/g, ' ') : String(ed.textContent || '').replace(/\u00a0/g, ''));

  function writeEditor(doc, win, ed, text) {
    if (!ed || !isStr(text)) return false;
    T(() => ed.focus?.());
    if (isStr(ed.value)) {
      ed.value = text;
      T(() => { ed.selectionStart = ed.selectionEnd = text.length; });
      T(() => { const Ev = win?.Event || (typeof Event !== 'undefined' ? Event : null); isFn(Ev) && ed.dispatchEvent?.(new Ev('input', { bubbles: true })); });
      return true;
    }
    const selAll = () => T(() => {
      const sel = isFn(doc?.getSelection) ? doc.getSelection() : isFn(win?.getSelection) ? win.getSelection() : null;
      if (!isFn(doc?.createRange) || !isFn(sel?.removeAllRanges) || !isFn(sel?.addRange)) return false;
      const r = doc.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r);
      return true;
    });
    if (T(() => {
      const lex = ed.__lexicalEditor;
      if (!lex?._commands || !isFn(lex.dispatchCommand)) return false;
      let sCmd, rCmd, iCmd;
      for (const cmd of lex._commands.keys()) {
        if (cmd?.type === 'SELECT_ALL_COMMAND') sCmd = cmd;
        else if (cmd?.type === 'REMOVE_TEXT_COMMAND') rCmd = cmd;
        else if (cmd?.type === 'CONTROLLED_TEXT_INSERTION_COMMAND') iCmd = cmd;
      }
      if (!iCmd) return false;
      T(() => lex.focus?.());
      selAll();
      let handled;
      const run = () => {
        if (sCmd) lex.dispatchCommand(sCmd, undefined);
        if (rCmd) lex.dispatchCommand(rCmd, undefined);
        handled = lex.dispatchCommand(iCmd, text);
      };
      if (isFn(lex.update)) lex.update(run, { discrete: true }); else run();
      return handled !== false && sameEditorText(readEditor(ed), text);
    })) return true;
    if (T(() => {
      if (!isFn(doc?.execCommand) || !selAll()) return false;
      T(() => doc.execCommand('selectAll', false));
      return Boolean(doc.execCommand('insertText', false, text));
    })) return true;
    return Boolean(T(() => {
      ed.textContent = text;
      if ('__lexicalTextContent' in ed) T(() => { ed.__lexicalTextContent = text; });
      const Ev = win?.InputEvent || win?.Event || (typeof InputEvent !== 'undefined' ? InputEvent : typeof Event !== 'undefined' ? Event : null);
      isFn(Ev) && ed.dispatchEvent?.(new Ev('input', { bubbles: true, data: text, inputType: 'insertReplacementText' }));
      return true;
    }));
  }

  function resolveCascadeId(doc, rootEl, edEl) {
    const pick = (el) => String(el?.getAttribute?.('data-cascade-id') || '').trim();
    const near = (el) => (el ? pick(el) || pick(el.closest?.('[data-cascade-id]')) : '');
    return near(edEl) || near(rootEl) || pick(doc?.querySelector?.('[data-cascade-id]')) || 'default-main';
  }

  const CTX_EXCL_SEL = '[data-message-type="reasoning"],[data-testid*="reasoning"],[data-testid*="tool"],[hidden],[inert]';
  const CTX_STREAM_SEL = '[aria-busy="true"],[data-is-streaming="true"],[data-streaming="true"],[data-message-status="in_progress"],[data-status="streaming"]';
  const compactCtx = (s, max = 1200) => (s.length <= max ? s : `${s.slice(0, 480).trimEnd()}\n...\n${s.slice(-(max - 485)).trimStart()}`);

  function extractContext(doc, rootEl, limit) {
    if (!doc || !limit || limit <= 0) return [];
    const view = rootEl?.closest?.(VIEW_SEL) || doc.querySelector?.(VIEW_SEL);
    if (!isFn(view?.querySelectorAll)) return [];
    const nodes = Array.from(view.querySelectorAll(TURN_SEL)).filter(
      (n) => !isExcluded(n) && !n.closest?.(CTX_EXCL_SEL) && !n.matches?.(CTX_STREAM_SEL) && !n.querySelector?.(CTX_STREAM_SEL)
    );
    const items = [];
    for (const el of nodes.slice(-24)) {
      const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      const tid = String(el.getAttribute?.('data-testid') || '');
      const isUser = tid.startsWith('user-') || Boolean(el.closest?.('[data-testid="user-message"],[data-message-role="user"],[data-role="user"]'));
      items.push({ role: isUser ? 'user' : 'assistant', text: compactCtx(txt) });
    }
    const rounds = [];
    let uBuf = [], aLast = '';
    const flush = () => { if (uBuf.length && aLast) rounds.push({ u: uBuf.join('\n'), a: aLast }); uBuf = []; aLast = ''; };
    for (const it of items) {
      if (it.role === 'user') { if (aLast) flush(); uBuf.push(it.text); }
      else if (uBuf.length) aLast = it.text;
    }
    flush();
    return rounds.length
      ? rounds.slice(-limit).flatMap((r) => [{ role: 'user', text: compactCtx(r.u) }, { role: 'assistant', text: compactCtx(r.a) }])
      : items.slice(-limit);
  }

  function normalizeConfig(next, prev) {
    const base = prev || { enabled: false, lang: 'auto', includeRecentContext: false, recentContextCount: 1, profileId: '', model: '' };
    if (!next || typeof next !== 'object') return { ...base };
    let enabled = base.enabled;
    if (typeof next.enabled === 'boolean') enabled = next.enabled;
    else if (next.promptEnhancer !== undefined) enabled = next.promptEnhancer === 'on' || next.promptEnhancer === true;
    const cnt = Number(next.recentContextCount);
    return {
      enabled,
      lang: isStr(next.lang) ? next.lang : isStr(next.language) ? next.language : base.lang,
      includeRecentContext: typeof next.includeRecentContext === 'boolean' ? next.includeRecentContext : base.includeRecentContext,
      recentContextCount: Number.isFinite(cnt) ? Math.max(0, Math.min(12, Math.round(cnt))) : base.recentContextCount,
      profileId: isStr(next.profileId) ? next.profileId : base.profileId,
      model: isStr(next.model) ? next.model : isStr(next.modelOverride) ? next.modelOverride : base.model,
    };
  }

  function createRuntime(env = {}) {
    const win = env.window || env.win || G, doc = env.document || env.doc || win?.document || null;
    if (!doc) return null;

    const nowMs = isFn(env.now) ? env.now : () => (isFn(win?.Date?.now) ? win.Date.now() : Date.now());
    const ownedBridge = !env.bridge && !isFn(env.call) ? createBridge(win) : null;
    if (ownedBridge) for (const tg of [win, G]) T(() => { tg.__agPrismPromptEnhancerBridge = ownedBridge; tg.__agPrismPromptEnhancerResolve = ownedBridge.resolve; });
    const callBridge = (a, p, ms) => isFn(env.bridge?.call) ? Promise.resolve(env.bridge.call(a, p, ms)) : isFn(env.call) ? Promise.resolve(env.call(a, p, ms)) : ownedBridge.call(a, p, ms);

    let destroyed = false, active = false, initialized = false, reqSeq = 0;
    let activeReq = null, domBusUnsub = null, activeListeners = 0, panelState = null;
    let cfg = normalizeConfig(env.config || null, null);
    const entries = new Map(), undoMap = new Map(), globalCleanups = [], panelCleanups = [];

    function trackListener(bucket, target, event, handler, options) {
      if (!Array.isArray(bucket) || !isFn(target?.addEventListener) || !isFn(handler)) return () => {};
      target.addEventListener(event, handler, options);
      activeListeners += 1;
      let removed = false;
      const off = () => {
        if (removed) return;
        removed = true; activeListeners = Math.max(0, activeListeners - 1);
        T(() => target.removeEventListener?.(event, handler, options));
      };
      bucket.push(off);
      return off;
    }

    const flushBucket = (b) => { while (b.length) T(b.pop()); };
    const getLabels = () => {
      const i18n = env.i18n || win?.__agPrismPromptEnhancerI18n || G.__agPrismPromptEnhancerI18n || null;
      return (isFn(i18n?.getClientText) && T(() => i18n.getClientText(cfg.lang, doc))) || FALLBACK_LABELS;
    };
    const getStorage = () => env.sessionStorage || T(() => win?.sessionStorage || null) || null;
    const isFresh = (at, now) => Number.isFinite(at) && now - at <= UNDO_TTL_MS && at - now <= 60000;

    function readUndoStore() {
      const st = getStorage();
      if (!isFn(st?.getItem)) return {};
      return T(() => {
        const parsed = JSON.parse(st.getItem(UNDO_STORAGE_KEY) || 'null');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const now = nowMs(), out = {};
        for (const [cid, r] of Object.entries(parsed)) {
          const at = Number(r?.at);
          if (isStr(r?.original) && isStr(r?.enhanced) && isFresh(at, now)) out[cid] = { original: r.original, enhanced: r.enhanced, at };
        }
        return out;
      }) || {};
    }

    function writeUndoStore(store) {
      const st = getStorage();
      if (isFn(st?.setItem)) T(() => {
        const pairs = Object.entries(store || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX_UNDO_ENTRIES);
        pairs.length ? st.setItem(UNDO_STORAGE_KEY, JSON.stringify(Object.fromEntries(pairs))) : st.removeItem?.(UNDO_STORAGE_KEY);
      });
    }

    const clearUndoStorage = () => { T(() => getStorage()?.removeItem?.(UNDO_STORAGE_KEY)); };
    function saveUndo(cid, original, enhanced) {
      if (!cid) return;
      const rec = { original, enhanced, at: nowMs() };
      undoMap.set(cid, rec);
      while (undoMap.size > MAX_UNDO_ENTRIES) undoMap.delete(undoMap.keys().next().value);
      const store = readUndoStore(); store[cid] = rec; writeUndoStore(store);
    }
    function deleteUndo(cid) {
      if (!cid) return;
      undoMap.delete(cid);
      const store = readUndoStore();
      if (cid in store) { delete store[cid]; writeUndoStore(store); }
    }
    function getUndo(cid) {
      if (!cid) return null;
      const now = nowMs(), mem = undoMap.get(cid);
      if (mem) { if (isFresh(mem.at, now)) return mem; undoMap.delete(cid); }
      const p = readUndoStore()[cid];
      if (p) { undoMap.set(cid, p); return p; }
      return null;
    }

    const clearTimer = (e) => { if (e?.msgTimer) { clearTimeout(e.msgTimer); e.msgTimer = null; } };
    function setStatus(e, text, tone, ms) {
      if (!e?.statusEl) return;
      clearTimer(e);
      if (!text) { e.statusEl.textContent = ''; setHidden(e.statusEl, true); e.statusEl.removeAttribute?.('data-tone'); return; }
      e.statusEl.textContent = text; setHidden(e.statusEl, false);
      tone ? e.statusEl.setAttribute('data-tone', tone) : e.statusEl.removeAttribute?.('data-tone');
      const dur = typeof ms === 'number' ? ms : MSG_DURATION_MS;
      if (dur > 0) {
        e.msgTimer = setTimeout(() => { e.msgTimer = null; if (!destroyed && e.statusEl) { e.statusEl.textContent = ''; setHidden(e.statusEl, true); } }, dur);
        e.msgTimer?.unref?.();
      }
    }

    const setRestoreVis = (e, vis) => { if (e?.restoreBtn) { setHidden(e.restoreBtn, !vis); if (vis) e.restoreBtn.disabled = false; } };
    function syncEntryBtn(e) {
      if (!e?.enhanceBtn) return;
      const l = getLabels(), ld = Boolean(activeReq && activeReq.root === e.root);
      setAttrs(e.enhanceBtn, { 'data-loading': ld ? '1' : '0', 'aria-busy': ld ? 'true' : 'false', title: ld ? l.cancel : l.buttonTitle, 'aria-label': ld ? l.cancel : l.buttonTitle });
      if (e.enhanceLabelEl) e.enhanceLabelEl.textContent = ld ? l.loading : l.button;
      setAttrs(e.restoreBtn, { title: l.restoreTitle, 'aria-label': l.restoreTitle });
      if (e.restoreLabelEl) e.restoreLabelEl.textContent = l.restore;
    }

    function hydrateUndo(e) {
      if (!e?.editor) return;
      const cid = resolveCascadeId(doc, e.root, e.editor); e.cascadeId = cid;
      const hasMem = undoMap.has(cid), rec = getUndo(cid);
      if (!rec) { setRestoreVis(e, false); return; }
      if (sameEditorText(readEditor(e.editor), rec.enhanced)) setRestoreVis(e, true);
      else if (!hasMem) { undoMap.delete(cid); setRestoreVis(e, false); }
    }

    function ensureStyle() {
      if (!destroyed && cfg.enabled && !doc.getElementById?.(STYLE_ID)) {
        (doc.head || doc.documentElement)?.appendChild(markOwned(mkEl(doc, 'style', '', { id: STYLE_ID }, getEnhancerCss())));
      }
    }

    function closePanel() {
      flushBucket(panelCleanups);
      if (!panelState) return;
      if (panelState.copyTimer) { clearTimeout(panelState.copyTimer); panelState.copyTimer = null; }
      T(() => panelState.backdropEl?.remove());
      panelState = null;
    }

    function applyEnhanced(e, origSnap, enhanced, opts = {}) {
      if (!e?.editor) return { ok: false, reason: 'no-editor' };
      const l = getLabels(), cur = readEditor(e.editor);
      if (!opts.force && !sameEditorText(cur, origSnap)) {
        openPreviewPanel(e, { original: origSnap, enhanced, notice: l.replaceConflict, conflict: true });
        setStatus(e, l.replaceConflict, 'warn', 6500);
        return { ok: false, conflict: true, reason: 'draft-conflict' };
      }
      if (!writeEditor(doc, win, e.editor, enhanced)) { setStatus(e, l.failed, 'error'); return { ok: false, reason: 'write-failed' }; }
      const cid = resolveCascadeId(doc, e.root, e.editor); e.cascadeId = cid;
      saveUndo(cid, opts.force ? cur : origSnap, enhanced);
      setRestoreVis(e, true); setStatus(e, l.replaced, 'ok');
      return { ok: true, cascadeId: cid, original: origSnap, enhanced };
    }

    function openPreviewPanel(entry, data) {
      const pApi = loadPanelApi();
      if (!pApi || !isFn(pApi.createPanel)) return null;
      return pApi.createPanel({
        doc, win, entry, data, getLabels,
        getPanelState: () => panelState,
        setPanelState: (s) => { panelState = s; },
        isDestroyed: () => destroyed,
        isEnabled: () => Boolean(cfg.enabled),
        closePanel, trackListener, panelCleanups,
        applyEnhancedToEntry: applyEnhanced, triggerEnhancement,
      });
    }
    function cancelActiveRequest(reason) {
      if (!activeReq) return false;
      const req = activeReq; activeReq = null; req.cancelled = true;
      const e = entries.get(req.root);
      if (e) { syncEntryBtn(e); if (reason === 'user-cancel') setStatus(e, getLabels().cancelled, 'warn'); }
      if (req.id) void callBridge('cancel', { requestId: req.id, reason: reason || 'cancelled' }, 2500).catch(() => {});
      return true;
    }

    function removeMountedEntry(rootEl) {
      const e = entries.get(rootEl);
      if (!e) return false;
      if (activeReq?.root === rootEl) cancelActiveRequest('unmounted');
      if (panelState?.entry?.root === rootEl) closePanel();
      entries.delete(rootEl); clearTimer(e); flushBucket(e.cleanups);
      T(() => e.controlsEl?.remove());
      if (e.didSetPosition && e.root?.style) T(() => { e.root.style.position = e.prevInlinePosition; });
      return true;
    }

    function findEditorForRoot(r) {
      if (!r) return null;
      if (isFn(r.matches) && T(() => r.matches(ED_SEL))) return r;
      const list = r.querySelectorAll?.(ED_SEL) || [];
      for (let i = 0; i < list.length; i++) if (!isExcluded(list[i]) && isVisibleNode(list[i])) return list[i];
      return null;
    }

    function discoverPairs() {
      const pairs = [], seen = new Set(), seenEditors = new Set();
      if (!isFn(doc?.querySelectorAll)) return pairs;
      for (const r of doc.querySelectorAll(ROOT_SEL)) {
        if (!r || seen.has(r) || isExcluded(r) || !isVisibleNode(r)) continue;
        const ed = findEditorForRoot(r);
        if (ed && !seenEditors.has(ed)) {
          seen.add(r);
          seenEditors.add(ed);
          pairs.push({ root: r, editor: ed });
        }
      }
      if (!pairs.length) {
        for (const ed of doc.querySelectorAll(ED_SEL)) {
          if (!ed || seenEditors.has(ed) || isExcluded(ed) || isOwnNode(ed) || !isVisibleNode(ed)) continue;
          const r = ed.parentElement || ed;
          if (!seen.has(r)) { seen.add(r); seenEditors.add(ed); pairs.push({ root: r, editor: ed }); }
        }
      }
      return pairs;
    }

    function mkIconBtn(cls, tid, kind) {
      const b = markOwned(mkEl(doc, 'button', cls, { type: 'button', 'data-testid': `${TID}${tid}` })), lbl = doc.createElement('span');
      appendAll(b, [createSvgIcon(doc, kind), lbl]);
      return [b, lbl];
    }

    function mountEntry(rootEl, edEl) {
      const prev = entries.get(rootEl);
      if (prev) {
        prev.editor = edEl;
        if (prev.controlsEl && prev.controlsEl.isConnected !== false) { syncEntryBtn(prev); hydrateUndo(prev); return prev; }
        removeMountedEntry(rootEl);
      }
      const footer = rootEl.querySelector?.(FOOT_SEL) || null, host = footer || rootEl;
      let didSetPosition = false, prevInlinePosition = '';
      if (!footer && rootEl?.style) {
        prevInlinePosition = String(rootEl.style.position || '');
        const compPos = isFn(win.getComputedStyle) ? win.getComputedStyle(rootEl)?.position : '';
        if (!prevInlinePosition && (!compPos || compPos === 'static')) { rootEl.style.position = 'relative'; didSetPosition = true; }
      }
      const [enhanceBtn, enhanceLabelEl] = mkIconBtn('ag-pe-b', 'btn', 'sparkle');
      const [restoreBtn, restoreLabelEl] = mkIconBtn('ag-pe-r', 'restore', 'restore');
      const statusEl = markOwned(mkEl(doc, 'span', 'ag-pe-s', { 'data-testid': `${TID}status`, role: 'status' }));
      setHidden(restoreBtn, true); setHidden(statusEl, true);
      const controls = appendAll(markOwned(mkEl(doc, 'div', footer ? 'ag-pe-c' : 'ag-pe-c is-f', { 'data-testid': `${TID}controls` })), [enhanceBtn, restoreBtn, statusEl]);
      host.appendChild(controls);

      const e = {
        root: rootEl, editor: edEl, controlsEl: controls, enhanceBtn, enhanceLabelEl, restoreBtn, restoreLabelEl,
        statusEl, didSetPosition, prevInlinePosition, cascadeId: resolveCascadeId(doc, rootEl, edEl), msgTimer: null, cleanups: [],
      };
      const onPreventFocusLoss = (ev) => { ev?.preventDefault?.(); };
      const onEnhanceClick = (ev) => {
        ev?.preventDefault?.(); ev?.stopPropagation?.();
        if (activeReq && activeReq.root === e.root) { cancelActiveRequest('user-cancel'); return; }
        void triggerEnhancement({ entry: e });
      };
      const onRestoreClick = (ev) => { ev?.preventDefault?.(); ev?.stopPropagation?.(); restoreDraft({ entry: e }); };

      trackListener(e.cleanups, enhanceBtn, 'pointerdown', onPreventFocusLoss);
      trackListener(e.cleanups, enhanceBtn, 'click', onEnhanceClick);
      trackListener(e.cleanups, restoreBtn, 'pointerdown', onPreventFocusLoss);
      trackListener(e.cleanups, restoreBtn, 'click', onRestoreClick);
      entries.set(rootEl, e); syncEntryBtn(e); hydrateUndo(e);
      return e;
    }

    function reconcile() {
      if (destroyed || !cfg.enabled) return;
      const pairs = discoverPairs(), live = new Set(pairs.map((p) => p.root));
      for (const r of [...entries.keys()]) if (!live.has(r) || r.isConnected === false) removeMountedEntry(r);
      for (let i = 0; i < pairs.length; i++) mountEntry(pairs[i].root, pairs[i].editor);
    }

    const refreshLabels = () => { for (const e of entries.values()) syncEntryBtn(e); panelState?.renderLabels?.(); };

    const getDomBus = () => win?.__agPrismDomBus || win?.__agDomBus || G.__agPrismDomBus || null;
    const isEditorTarget = (t, bus) => {
      if (!t) return false;
      if (isFn(bus?.isEditorChildListTarget)) return bus.isEditorChildListTarget(t);
      const el = t.nodeType === 1 ? t : t.nodeType === 3 ? (t.parentElement || t.parentNode) : null;
      if (!el || el.nodeType !== 1) return false;
      const tg = el.tagName;
      return tg === 'TEXTAREA' || tg === 'INPUT' || el.isContentEditable === true || el.getAttribute?.('contenteditable') === 'true' || el.getAttribute?.('data-lexical-editor') === 'true' || Boolean(el.closest?.('[contenteditable="true"],[data-lexical-editor="true"]'));
    };
    const isRelevantMutation = (m, bus) => {
      if (destroyed || !cfg.enabled || !m || (m.type && m.type !== 'childList')) return false;
      const tg = m.target;
      if (!tg || isOwnNode(tg) || isEditorTarget(tg, bus)) return false;
      const add = m.addedNodes || [], rem = m.removedNodes || [];
      if (!add.length && !rem.length) return true;
      for (let i = 0; i < add.length; i++) if (!isOwnNode(add[i])) return true;
      for (let i = 0; i < rem.length; i++) if (!isOwnNode(rem[i])) return true;
      return false;
    };

    function onDomMutations(muts) {
      if (destroyed || !cfg.enabled) return;
      const domBus = getDomBus();
      if (Array.isArray(muts) && muts.length && !muts.some((m) => isRelevantMutation(m, domBus))) return;
      reconcile();
    }

    function subscribeDom() {
      if (domBusUnsub || destroyed) return;
      const domBus = getDomBus(), obsOpts = { childList: true, subtree: true };
      if (isFn(domBus?.subscribe)) {
        domBusUnsub = domBus.subscribe('prompt-enhancer-dom', onDomMutations, {
          doc, win, priority: 'low', throttleMs: 120, ignoreEditor: true,
          observeOptions: obsOpts,
          filter: (m) => isRelevantMutation(m, domBus),
        });
        return;
      }
      const MO = win?.MutationObserver || G.MutationObserver || null, target = doc.documentElement || doc.body;
      if (isFn(MO) && target) {
        const fb = new MO(onDomMutations); fb.observe(target, obsOpts);
        domBusUnsub = function disconnectFallbackObserver() { T(() => fb.disconnect()); };
      }
    }

    const unsubscribeDom = () => { if (domBusUnsub) { const u = domBusUnsub; domBusUnsub = null; T(u); } };
    function onGlobalKeyDown(ev) {
      if (destroyed || !cfg.enabled || !ev || ev.key !== 'Escape') return;
      if (panelState) { ev.preventDefault?.(); closePanel(); } else if (activeReq) cancelActiveRequest('user-cancel');
    }

    function activate() {
      if (destroyed || active) return;
      active = true; ensureStyle();
      doc.documentElement?.setAttribute?.(HTML_ATTR, 'on');
      trackListener(globalCleanups, doc, 'keydown', onGlobalKeyDown, true);
      subscribeDom(); reconcile();
    }

    function deactivate(opts = {}) {
      active = false;
      cancelActiveRequest('deactivated'); ownedBridge?.clearPending?.('deactivated'); closePanel(); unsubscribeDom();
      for (const r of [...entries.keys()]) removeMountedEntry(r);
      flushBucket(globalCleanups);
      undoMap.clear();
      if (!opts || opts.preserveUndo !== true) clearUndoStorage();
      T(() => doc.getElementById?.(STYLE_ID)?.remove());
      T(() => doc.querySelectorAll?.(`[data-testid^="${TID}"]`).forEach((n) => n.remove()));
      T(() => doc.documentElement?.removeAttribute(HTML_ATTR));
    }

    function resolveTarget(t) {
      if (t && entries.has(t)) return entries.get(t);
      if (t?.entry && entries.has(t.entry.root)) return t.entry;
      if (t?.root && entries.has(t.root)) return entries.get(t.root);
      if (t?.editor) for (const e of entries.values()) if (e.editor === t.editor) return e;
      if (isStr(t?.cascadeId)) for (const e of entries.values()) if (e.cascadeId === t.cascadeId) return e;
      reconcile();
      return entries.values().next().value || null;
    }

    async function triggerEnhancement(opts = {}) {
      if (destroyed || !cfg.enabled) return { ok: false, reason: 'disabled' };
      const e = resolveTarget(opts);
      if (!e?.editor) return { ok: false, reason: 'no-editor' };
      const l = getLabels(), rawText = readEditor(e.editor);
      if (!rawText.trim()) { setStatus(e, l.emptyInput, 'warn'); return { ok: false, reason: 'empty-input' }; }
      if (rawText.length > MAX_REQUEST_CHARS) { setStatus(e, l.tooLong, 'warn', 6500); return { ok: false, reason: 'too-long', maxChars: MAX_REQUEST_CHARS, length: rawText.length }; }
      if (activeReq) cancelActiveRequest('superseded');

      const cascadeId = resolveCascadeId(doc, e.root, e.editor); e.cascadeId = cascadeId;
      const reqId = `pe_${++reqSeq}_${nowMs().toString(36)}`;
      const reqState = { id: reqId, root: e.root, editor: e.editor, cascadeId, original: rawText, editorSnapshot: rawText, cancelled: false };
      activeReq = reqState; syncEntryBtn(e); setStatus(e, '', '');

      const recentContext = cfg.includeRecentContext && cfg.recentContextCount > 0 ? extractContext(doc, e.root, cfg.recentContextCount) : [];
      const res = await callBridge('enhance', {
        requestId: reqId, cascadeId, prompt: rawText, lang: cfg.lang, profileId: cfg.profileId,
        model: cfg.model, includeRecentContext: Boolean(cfg.includeRecentContext),
        recentContextCount: cfg.recentContextCount, recentContext,
      }, DEFAULT_RPC_TIMEOUT_MS);

      const liveEntry = entries.get(reqState.root);
      const sameIdentity = Boolean(liveEntry === e && e.editor === reqState.editor && reqState.root?.isConnected !== false && reqState.editor?.isConnected !== false && resolveCascadeId(doc, e.root, e.editor) === reqState.cascadeId);
      if (destroyed || !cfg.enabled || reqState.cancelled || activeReq !== reqState || !sameIdentity) {
        if (activeReq === reqState) activeReq = null;
        if (liveEntry) syncEntryBtn(liveEntry);
        return { ok: false, cancelled: true, reason: sameIdentity ? 'cancelled' : 'session-changed' };
      }
      activeReq = null; syncEntryBtn(e);
      if (!res?.ok) { const msg = res?.reason === 'bridge-offline' ? l.bridgeOffline : res?.error || l.failed; setStatus(e, msg, 'error'); return { ok: false, reason: res?.reason || 'enhance-failed', error: msg }; }
      const enhanced = sanitizeEnhancedText(res.enhanced || res.text || res.result || '');
      if (!enhanced) { setStatus(e, l.failed, 'error'); return { ok: false, reason: 'empty-result' }; }

      if (!sameEditorText(readEditor(e.editor), reqState.editorSnapshot)) {
        openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: l.replaceConflict, conflict: true });
        setStatus(e, l.replaceConflict, 'warn', 6500);
        return { ok: false, conflict: true, reason: 'draft-conflict', original: reqState.editorSnapshot, enhanced };
      }
      const warnNotice = res.warning === 'language-mismatch' ? l.langWarning : (res.tokensPreserved === false || res.warning === 'missing-tokens') ? l.tokenWarning : '';
      if (warnNotice) {
        openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: warnNotice });
        setStatus(e, warnNotice, 'warn', 6500);
        return { ok: true, preview: true, warning: res.warning || 'missing-tokens', original: reqState.editorSnapshot, enhanced };
      }
      if (opts?.preview === true) { openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: '' }); return { ok: true, preview: true, original: reqState.editorSnapshot, enhanced }; }
      return applyEnhanced(e, reqState.editorSnapshot, enhanced, { force: false });
    }

    function restoreDraft(opts = {}) {
      if (destroyed || !cfg.enabled) return { ok: false, reason: 'disabled' };
      const e = resolveTarget(opts);
      if (!e?.editor) return { ok: false, reason: 'no-editor' };
      const l = getLabels(), cid = resolveCascadeId(doc, e.root, e.editor); e.cascadeId = cid;
      const rec = getUndo(cid);
      if (!rec) { setRestoreVis(e, false); return { ok: false, reason: 'no-undo-record' }; }
      const cur = readEditor(e.editor);
      if (!opts.force && !sameEditorText(cur, rec.enhanced)) { setStatus(e, l.restoreConflict, 'warn', 6000); return { ok: false, reason: 'draft-modified', currentText: cur, expectedEnhanced: rec.enhanced }; }
      if (!writeEditor(doc, win, e.editor, rec.original)) { setStatus(e, l.failed, 'error'); return { ok: false, reason: 'write-failed' }; }
      deleteUndo(cid); setRestoreVis(e, false); setStatus(e, l.restored, 'ok');
      return { ok: true, cascadeId: cid, restored: rec.original };
    }

    const reconcileActive = () => { if (!active) activate(); else { ensureStyle(); subscribeDom(); reconcile(); } refreshLabels(); };
    function applyConfig(nextCfg) {
      if (destroyed) return getDebugState();
      const wasOn = cfg.enabled; cfg = normalizeConfig(nextCfg, cfg); initialized = true;
      if (cfg.enabled) reconcileActive(); else if (wasOn || active) deactivate();
      return getDebugState();
    }
    function sync(nextCfg) {
      if (destroyed) return getDebugState();
      if (nextCfg && typeof nextCfg === 'object') return applyConfig(nextCfg);
      if (cfg.enabled) reconcileActive(); else if (active) deactivate();
      return getDebugState();
    }
    async function refresh() {
      if (destroyed) return { ok: false, reason: 'destroyed' };
      const res = await callBridge('get-config', {}, 6000);
      if (destroyed) return { ok: false, reason: 'destroyed' };
      if (res?.ok) {
        const nextCfg = res.config && typeof res.config === 'object'
          ? { ...res.config, ...(typeof res.enabled === 'boolean' ? { enabled: res.enabled } : null) }
          : res;
        applyConfig(nextCfg);
      }
      else if (cfg.enabled) sync();
      return res;
    }

    const getDebugState = () => ({
      destroyed, active, loading: Boolean(activeReq), enabled: Boolean(cfg.enabled),
      initialized, domBusSubscribed: Boolean(domBusUnsub), entryCount: entries.size, activeListeners,
    });
    function destroy(opts) { if (!destroyed) { destroyed = true; deactivate(opts); ownedBridge?.dispose(); } }

    if (cfg.enabled) { initialized = true; activate(); }
    return { applyConfig, sync, refresh, triggerEnhancement, restoreDraft, getDebugState, destroy };
  }

  G.__agPrismPromptEnhancerFactory = createRuntime;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismPromptEnhancerFactory = createRuntime;
  if (typeof module === 'object' && module.exports) module.exports = { createRuntime, sanitizeEnhancedText, MAX_REQUEST_CHARS };
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
