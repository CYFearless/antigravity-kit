// Obsidian Prism Channel 24 — Context Guard (Interruptible Countdown Auto-Compact, Safety Guards, Scroll Shield & /clear)
// Default-off on-demand channel: 0 B when disabled, 0 innerHTML writes, 0 :has(), 0 MutationObserver, 9 locales.
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agPrismContextGuardFactory = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismContextGuardFactory = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (G) {
  'use strict';

  const OWNER_KEY = '__agSessionGuardOwner', STANDALONE_KEY = '__agSessionGuard', OWNER_TAG = 'obsidian-prism';
  const COMPACT_CMD = '/compact', AUTO_SEND_COOLDOWN_MS = 120000, DEFAULT_COUNTDOWN_MS = 8000, DEFAULT_SNOOZE_MS = 120000;
  const THRESHOLDS = Object.freeze(['off', '75', '80', '85', '90']);
  const shieldApi = () => G.__agPrismContextGuardShield || (typeof require === 'function' ? (() => { try { return require('./context-guard-shield.js'); } catch { return null; } })() : null) || null;
  const resolveLocaleIdx = (l, d, w) => shieldApi()?.resolveLocaleIdx?.(l, d, w) ?? 2;
  const tCopy = (k, i) => shieldApi()?.tCopy?.(k, i) ?? '';
  const redactText = (s) => shieldApi()?.redactText?.(s) ?? String(s || '');
  const parseClearCommand = (s) => shieldApi()?.parseClearCommand?.(s) ?? null;
  const isNavScrollKey = (k) => Boolean(shieldApi()?.SCROLL_NAV_KEYS?.has?.(k));
  const isEditableTarget = (t) => Boolean(shieldApi()?.isEditableTarget?.(t));
  const safe = (fn) => { try { return fn(); } catch {} };
  const ga = (el, k) => el?.getAttribute?.(k);
  const sa = (el, k, v) => el?.setAttribute?.(k, v);
  const q = (el, s) => el?.querySelector?.(s) || null;
  const qa = (el, s) => Array.from(el?.querySelectorAll?.(s) || []);
  const numOpt = (v, min, def) => (Number.isFinite(Number(v)) ? Math.max(min, Number(v)) : def);
  const normTh = (raw) => { const s = String(raw ?? '80').trim().toLowerCase(); return THRESHOLDS.includes(s) ? s : '80'; };
  const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const SIDE_PANEL_SEL = '[data-side-panel-focus-scope="true"], [data-testid="side-question-panel"], [data-testid="subagent-tab-conversation"]';
  const DIFF_SKIP_SEL = '[data-testid="changed-files-card"], .monaco-diff-editor';
  const BUBBLE_SEL = '[data-testid="user-message-bubble"], [data-testid="planner-response-text"], [data-testid="agent-response"]';
  const APPROVAL_CONTAINER_SEL = [
    '[data-testid="ask-question-entry"]:not([data-testid="ask-question-entry-readonly"])',
    '[data-testid="ask-question-option"]:not([aria-disabled="true"])',
    '[data-testid="run-command-confirmation"]',
    '[data-testid="command-approval-card"]',
    '[data-testid="tool-approval-card"]',
    '[data-testid="takeover-banner"]',
    '[data-testid="takeover-dialog"]',
    '[data-testid="user-takeover-prompt"]',
    '[data-testid="permission-prompt"]',
    '[data-testid="confirm-action-card"]',
  ].join(', ');
  const APPROVAL_BTN_SEL = [
    '[data-testid="run-command-button"]',
    '[data-testid="run-command-confirm-button"]',
    '[data-testid="accept-command-button"]',
    '[data-testid="approve-command-button"]',
    '[data-testid="approve-tool-button"]',
    '[data-testid="takeover-continue-button"]',
  ].join(', ');
  const DIALOG_SKIP_SEL = '[role="dialog"], .agy-overlay, [data-testid="overview-panel"]';
  const STREAM_INDICATOR_SEL = '[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-is-streaming="true"], [data-streaming="true"], [aria-busy="true"]';
  const HIDDEN_CLASS_RE = /(?:^|\s)(?:hidden|invisible)(?:\s|$)/;
  const inSidePanel = (n) => Boolean(n?.closest?.(SIDE_PANEL_SEL));
  const isNodeVisible = (el) => {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    if (ga(el, 'aria-hidden') === 'true' || ga(el, 'hidden') !== null) return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    if (el.classList?.contains?.('hidden') || el.classList?.contains?.('invisible') || (!el.classList && HIDDEN_CLASS_RE.test(String(el.className || '')))) return false;
    if (el.closest?.('[hidden], [inert], [aria-hidden="true"], .hidden, .invisible')) return false;
    if (typeof el.checkVisibility === 'function') {
      try { if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; } catch {}
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = safe(() => el.getBoundingClientRect());
      if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
    }
    return true;
  };
  const isClickable = (b) => Boolean(b && !inSidePanel(b) && !b.disabled && !b.hasAttribute?.('disabled') && ga(b, 'aria-disabled') !== 'true' && typeof b.click === 'function');

  function createContextGuardController(options = {}) {
    const win = options.win || G;
    const doc = options.doc || win?.document || null;
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    const storage = options.storage !== undefined ? options.storage : safe(() => win?.sessionStorage || null);
    const PENDING_CLEAR_KEY = 'agPrism.pendingCleanRestart.v1';
    const countdownDurationMs = numOpt(options.countdownMs, 0, DEFAULT_COUNTDOWN_MS);
    const snoozeDurationMs = numOpt(options.snoozeMs, 1000, DEFAULT_SNOOZE_MS);

    let cfg = { enabled: options.enabled !== undefined ? Boolean(options.enabled) : true, threshold: normTh(options.compactThreshold ?? '80'), lang: String(options.lang || 'auto') };
    let destroyed = false, blurred = false, pollTimer = null, clearFillTimer = null;
    let cdTimer = null, cdTickTimer = null, cdState = null, sampleSeq = 0, compactTxSeq = 0, activeCompactTx = null, clearTxSeq = 0;
    const slashTimers = new Set(), listeners = [], sessionState = new Map(), canceledSessions = new Set(), snoozedSessions = new Map();
    let activeShield = null, lastUserScrollAtMs = 0, lastSnapshot = null, blockedReason = '';
    let domBusUnsub = null;
    const uiState = { cardSectionEl: null, cardStyleEl: null, activeCardRoot: null, bannerEl: null, bannerMsgEl: null, bannerStyleEl: null };

    const getSess = (cid) => {
      const k = cid || 'default-session';
      let s = sessionState.get(k);
      if (!s) { s = { autoSentAtPct: null, lastAutoSentAtMs: 0, lastCompactedCount: 0, lowDropStreak: 0 }; sessionState.set(k, s); }
      return s;
    };

    safe(() => {
      if (win && cfg.enabled) {
        win[OWNER_KEY] = OWNER_TAG;
        if (typeof win[STANDALONE_KEY]?.destroy === 'function') win[STANDALONE_KEY].destroy();
      }
    });

    const addL = (t, ev, fn, opts) => {
      if (!t || typeof t.addEventListener !== 'function') return;
      t.addEventListener(ev, fn, opts);
      listeners.push(() => t.removeEventListener?.(ev, fn, opts));
    };

    const isHibernated = () => Boolean(blurred || doc?.hidden || ga(doc?.documentElement, 'data-ag-cs-win-blur') === '1');
    const getPulseHost = () => doc?.getElementById?.('ag-prism-pulse-bar') || q(doc, '[data-ag-prism-pulse-bar="true"], #ag-pulse-status-bar, [data-ag-pulse-bar="true"]');
    const findConvView = () => q(doc, '[data-testid="conversation-view"][data-active="true"], [data-testid="conversation-view"][data-focused="true"]') || q(doc, '[data-testid="conversation-view"]');
    const countConvBubbles = () => qa(findConvView() || doc, BUBBLE_SEL).length;

    const detectCascadeId = () => safe(() => {
      const cv = findConvView();
      const cid = ga(cv, 'data-cascade-id') || ga(cv?.closest?.('[data-cascade-id]'), 'data-cascade-id') || '';
      if (cid && GUID_RE.test(cid.trim())) return cid.trim().toLowerCase();
      const m = String(win?.location?.pathname || '').match(/\/c\/([0-9a-f-]{36})/i);
      return m && m[1] ? m[1].toLowerCase() : 'default-session';
    }) || 'default-session';

    const isStreaming = () => {
      if (ga(doc?.documentElement, 'data-ag-cs-stream-active') === '1') return true;
      const convScope = findConvView();
      const candidates = convScope
        ? (convScope.matches?.(STREAM_INDICATOR_SEL) ? [convScope, ...qa(convScope, STREAM_INDICATOR_SEL)] : qa(convScope, STREAM_INDICATOR_SEL))
        : qa(doc, STREAM_INDICATOR_SEL);
      for (const el of candidates) {
        if (!el || el.disabled === true || el.hasAttribute?.('disabled') || ga(el, 'aria-disabled') === 'true') continue;
        if (inSidePanel(el) || el.closest?.(DIALOG_SKIP_SEL) || !isNodeVisible(el)) continue;
        return true;
      }
      return false;
    };

    const hasPendingApproval = (snap = null) => {
      if (snap?.pendingApproval === true) return true;
      if (typeof options.hasPendingApproval === 'function' && options.hasPendingApproval()) return true;
      const scopes = [];
      const cv = findConvView();
      if (cv) scopes.push(cv);
      if (doc && doc !== cv) scopes.push(doc);
      for (const scope of scopes) {
        for (const el of qa(scope, APPROVAL_CONTAINER_SEL)) {
          if (!el || inSidePanel(el) || !isNodeVisible(el)) continue;
          if (el.closest?.('[data-testid="ask-question-entry-readonly"], ' + DIFF_SKIP_SEL)) continue;
          if (ga(el, 'data-testid') === 'ask-question-option' && ga(el, 'aria-disabled') === 'true') continue;
          return true;
        }
        for (const btn of qa(scope, APPROVAL_BTN_SEL)) {
          if (!btn || inSidePanel(btn) || !isNodeVisible(btn)) continue;
          if (btn.disabled || ga(btn, 'aria-disabled') === 'true') continue;
          if (btn.closest?.(DIFF_SKIP_SEL + ', [data-testid="agent-input-box"]')) continue;
          return true;
        }
      }
      return false;
    };

    const findComposer = () => {
      const edSel = '[data-lexical-editor="true"], [contenteditable="true"], textarea';
      for (const box of qa(doc, '[data-testid="agent-input-box"], .surface-composer-card')) {
        if (!box || inSidePanel(box) || !isNodeVisible(box)) continue;
        const ed = qa(box, edSel).find((el) => el && !inSidePanel(el) && isNodeVisible(el));
        if (ed) return ed;
      }
      return qa(findConvView() || doc, edSel).find((el) => el && !inSidePanel(el) && isNodeVisible(el) && Boolean(el.closest?.('[data-testid="agent-input-box"], .surface-composer-card, [data-testid="composer-editor"]'))) || null;
    };

    const readDraft = () => {
      const ed = findComposer();
      if (!ed) return '';
      const tag = String(ed.tagName || '').toUpperCase();
      return String((tag === 'TEXTAREA' || tag === 'INPUT' ? ed.value : ed.textContent) || '').replace(/\u200B/g, '').trim();
    };

    const getSafetyBlocker = (snap = null) => {
      const hasDraft = snap?.draft !== undefined ? Boolean(String(snap.draft).trim()) : readDraft().length > 0;
      if (hasDraft) return 'draft-present';
      if (hasPendingApproval(snap)) return 'pending-approval';
      const streaming = snap?.streaming !== undefined ? Boolean(snap.streaming) : isStreaming();
      if (streaming) return 'streaming';
      return '';
    };

    const releaseShield = () => { if (activeShield) { safe(() => activeShield.release()); activeShield = null; } };

    const engageScrollShield = () => {
      const api = shieldApi();
      if (!api?.engageScrollShield) { releaseShield(); return { active: false, release() {} }; }
      return api.engageScrollShield({
        doc, nowFn,
        shieldMs: numOpt(options.scrollShieldMs, 50, 2800),
        maxMs: numOpt(options.scrollShieldMaxMs, numOpt(options.scrollShieldMs, 50, 2800), 14000),
        getStartCid: () => lastSnapshot?.cascadeId || detectCascadeId(),
        detectCascadeId, isStreaming, isDestroyed: () => destroyed,
        onUserScrollAt: (t) => { lastUserScrollAtMs = t; },
        getActiveShield: () => activeShield,
        setActiveShield: (h) => { activeShield = h; },
        findConvView,
      });
    };

    const writeComposer = (text, { allowEmptyOnly = true } = {}) => {
      if (allowEmptyOnly && readDraft().length > 0) return { ok: false, reason: 'draft-present' };
      const ed = findComposer();
      if (!ed) return { ok: false, reason: 'no-editor' };
      try {
        try { ed.focus?.({ preventScroll: true }); } catch { ed.focus?.(); }
        const tag = String(ed.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA' || tag === 'INPUT') {
          ed.value = text;
          ed.dispatchEvent?.(new (win.Event || Event)('input', { bubbles: true }));
        } else {
          safe(() => {
            const sel = win?.getSelection?.() || doc?.getSelection?.();
            if (sel?.removeAllRanges && doc?.createRange) {
              const r = doc.createRange();
              r.selectNodeContents(ed); r.collapse(false);
              sel.removeAllRanges(); sel.addRange(r);
            }
          });
          if (!(typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, text))) {
            ed.textContent = text;
            ed.dispatchEvent?.(new (win.Event || Event)('input', { bubbles: true }));
          }
        }
        return { ok: true, editor: ed };
      } catch { return { ok: false, reason: 'insert-failed' }; }
    };

    const findSlashCompactTarget = () => {
      for (const el of qa(doc, '[id^="typeahead-item-"][role="option"], [role="option"], [data-testid*="command-item"]')) {
        if (!el || ga(el, 'aria-disabled') === 'true' || q(el, '[data-testid="menu-category-row"], [aria-disabled="true"]')) continue;
        const id = String(ga(el, 'id') || ''), tid = String(ga(el, 'data-testid') || '').toLowerCase();
        if (!(id.startsWith('typeahead-item-') || tid.includes('command-item') || el.closest?.('[role="listbox"], [data-testid*="slash"], [data-testid*="typeahead"]'))) continue;
        const lbl = q(el, '[data-testid="menu-option-label"]');
        if (lbl) {
          const lv = String(lbl.textContent || '').trim().toLowerCase();
          if (lv === 'compact' || lv === '/compact') return { opt: el, clickTarget: lbl };
          continue;
        }
        if (/(?:^|\s)\/compact(?:\s|$)|^compact(?:\s|$)/.test(String(el.textContent || ga(el, 'data-value') || '').trim().toLowerCase())) {
          return { opt: el, clickTarget: el };
        }
      }
      return null;
    };

    const clickSendBtn = (ed) => {
      const box = ed?.closest?.('[data-testid="agent-input-box"], .surface-composer-card') || ed?.closest?.('form') || null;
      if (!box) return false;
      for (const sel of ['[data-testid="input-send-button"]', '[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[type="submit"]']) {
        const btn = qa(box, sel).find(isClickable);
        if (btn) { btn.click(); return true; }
      }
      return false;
    };

    const scheduleSlash = (fn, ms) => {
      const t = setTimeout(() => { slashTimers.delete(t); if (!destroyed) fn(); }, ms);
      t?.unref?.(); slashTimers.add(t);
    };

    const cancelActiveCompactTx = (rollback = false) => {
      const tx = activeCompactTx;
      if (!tx || tx.done) return;
      tx.cancelled = true;
      tx.done = true;
      if (rollback && tx.editor && tx.editor.isConnected !== false) {
        const tag = String(tx.editor.tagName || '').toUpperCase();
        const cur = String((tag === 'TEXTAREA' || tag === 'INPUT' ? tx.editor.value : tx.editor.textContent) || '').replace(/\u200B/g, '').trim();
        if (cur === COMPACT_CMD) {
          safe(() => {
            if (tag === 'TEXTAREA' || tag === 'INPUT') tx.editor.value = '';
            else tx.editor.textContent = '';
            tx.editor.dispatchEvent?.(new (win.Event || Event)('input', { bubbles: true }));
          });
        }
      }
      safe(() => tx.shield?.release?.());
      if (activeCompactTx === tx) activeCompactTx = null;
    };

    const triggerSilentCompact = (expectedCid = '') => {
      if (destroyed || !cfg.enabled) return { ok: false, reason: 'disabled' };
      const startCid = detectCascadeId();
      if (expectedCid && startCid !== expectedCid) return { ok: false, reason: 'session-changed' };
      const blocker = getSafetyBlocker();
      if (blocker) { blockedReason = blocker; return { ok: false, reason: blocker }; }
      cancelActiveCompactTx(true);
      const edPrev = findComposer(), prevAct = doc?.activeElement || null;
      const inEd = Boolean(prevAct && edPrev && (prevAct === edPrev || edPrev.contains?.(prevAct)));
      const restoreFocus = (ed) => {
        if (inEd) return;
        safe(() => ed?.blur?.());
        if (prevAct && prevAct !== doc?.body && prevAct !== doc?.documentElement && prevAct.isConnected !== false) safe(() => prevAct.focus?.({ preventScroll: true }));
      };
      const shield = engageScrollShield(), wr = writeComposer(COMPACT_CMD, { allowEmptyOnly: true });
      if (!wr.ok) { shield.release(); return wr; }
      const tx = { id: ++compactTxSeq, cid: startCid, editor: wr.editor, shield, cancelled: false, done: false };
      activeCompactTx = tx;
      const commitSent = () => {
        tx.done = true;
        if (activeCompactTx === tx) activeCompactTx = null;
        const sess = getSess(tx.cid);
        sess.autoSentAtPct = lastSnapshot?.usedPct ?? (Number(cfg.threshold) || 80);
        sess.lastAutoSentAtMs = nowFn();
      };
      const abortTx = (reason) => {
        const curDraft = readDraft();
        const shouldRollback = curDraft === COMPACT_CMD;
        cancelActiveCompactTx(shouldRollback);
        restoreFocus(wr.editor);
        return { ok: false, reason };
      };
      if (typeof options.onSubmitCompact === 'function') {
        commitSent();
        options.onSubmitCompact({ command: COMPACT_CMD, cascadeId: startCid });
        restoreFocus(wr.editor);
        return { ok: true, submitted: true };
      }
      const isLex = Boolean(ga(wr.editor, 'data-lexical-editor') === 'true' || ga(wr.editor, 'contenteditable') === 'true');
      if (!isLex) {
        const sent = clickSendBtn(wr.editor);
        if (!sent) return abortTx('no-send-btn');
        commitSent();
        restoreFocus(wr.editor);
        return { ok: true, submitted: true };
      }
      const pollMs = numOpt(options.slashPollMs, 5, 45), delayMs = numOpt(options.slashSubmitDelayMs, 0, 50);
      const isTxValid = () => {
        if (tx.cancelled || tx.done || destroyed || !cfg.enabled) return false;
        if (wr.editor?.isConnected === false) return false;
        const curCid = detectCascadeId();
        if (startCid !== 'default-session' && curCid !== startCid) return false;
        if (hasPendingApproval() || isStreaming()) return false;
        const tag = String(wr.editor.tagName || '').toUpperCase();
        const cur = String((tag === 'TEXTAREA' || tag === 'INPUT' ? wr.editor.value : wr.editor.textContent) || '').replace(/\u200B/g, '').trim();
        return cur === COMPACT_CMD;
      };
      const pick = (t) => {
        if (!isTxValid()) { abortTx('aborted'); return false; }
        safe(() => t.clickTarget.click());
        const fin = () => {
          if (!isTxValid()) { abortTx('aborted'); return false; }
          const sent = clickSendBtn(wr.editor);
          if (!sent) { abortTx('no-send-btn'); return false; }
          commitSent();
          restoreFocus(wr.editor);
          return true;
        };
        if (delayMs === 0) return fin();
        scheduleSlash(fin, delayMs);
        return true;
      };
      const imm = findSlashCompactTarget();
      if (imm) return pick(imm) ? { ok: true, submitted: true } : { ok: false, reason: 'no-send-btn' };
      let tries = 0;
      const poll = () => {
        if (!isTxValid()) { abortTx('aborted'); return; }
        const hit = findSlashCompactTarget();
        if (hit) { pick(hit); return; }
        if (++tries < 8) scheduleSlash(poll, pollMs); else abortTx('slash-timeout');
      };
      scheduleSlash(poll, pollMs);
      return { ok: true, pendingSlashOption: true };
    };

    const removeBanner = () => {
      safe(() => uiState.bannerEl?.remove?.());
      safe(() => uiState.bannerStyleEl?.remove?.());
      uiState.bannerEl = uiState.bannerStyleEl = uiState.bannerMsgEl = null;
    };

    const stopCountdown = () => {
      if (cdTimer) { clearTimeout(cdTimer); cdTimer = null; }
      if (cdTickTimer) { clearInterval(cdTickTimer); cdTickTimer = null; }
      cdState = null;
      removeBanner();
    };

    const cancelCountdown = (cidOverride = '') => {
      const cid = cidOverride || cdState?.cascadeId || lastSnapshot?.cascadeId || detectCascadeId();
      if (cid) canceledSessions.add(cid);
      stopCountdown();
      return { ok: true, canceled: true, cascadeId: cid };
    };

    const snoozeCountdown = (cidOverride = '') => {
      const cid = cidOverride || cdState?.cascadeId || lastSnapshot?.cascadeId || detectCascadeId();
      if (cid) snoozedSessions.set(cid, nowFn() + snoozeDurationMs);
      stopCountdown();
      return { ok: true, snoozed: true, cascadeId: cid, untilMs: nowFn() + snoozeDurationMs };
    };

    const fireCountdownCompact = (expectedCid) => {
      const targetCid = expectedCid || cdState?.cascadeId || '';
      stopCountdown();
      if (destroyed || !cfg.enabled || isHibernated()) return { ok: false, reason: 'disabled' };
      const curCid = detectCascadeId();
      if (targetCid && curCid !== targetCid) return { ok: false, reason: 'session-changed' };
      return triggerSilentCompact(targetCid);
    };

    const renderCountdownBanner = () => {
      const api = shieldApi();
      if (!api?.renderCountdownBanner) { removeBanner(); return; }
      api.renderCountdownBanner({
        doc, win, cfg, nowFn, cdState, state: uiState,
        removeBanner, cancelCountdown, snoozeCountdown, stopCountdown, getSafetyBlocker,
        triggerSilentCompact: () => fireCountdownCompact(cdState?.cascadeId || ''),
      });
    };

    const startCountdown = (snap) => {
      if (destroyed || !cfg.enabled || isHibernated()) return;
      const blocker = getSafetyBlocker(snap);
      if (blocker) { blockedReason = blocker; stopCountdown(); return; }
      blockedReason = '';
      if (cdState && cdState.cascadeId === snap.cascadeId) {
        cdState.usedPct = snap.usedPct;
        renderCountdownBanner();
        return;
      }
      stopCountdown();
      const targetCid = snap.cascadeId;
      const settleMs = numOpt(options.scrollSettleMs, 0, countdownDurationMs === 0 ? 0 : 800);
      const fire = () => {
        cdTimer = null;
        if (cdTickTimer) { clearInterval(cdTickTimer); cdTickTimer = null; }
        const stSnap = cdState;
        cdState = null;
        removeBanner();
        if (destroyed || !cfg.enabled || isHibernated()) return;
        const b = getSafetyBlocker();
        if (b) { blockedReason = b; return; }
        const curCid = detectCascadeId();
        if (targetCid && curCid !== targetCid) return;
        if (settleMs > 0 && lastUserScrollAtMs > 0) {
          const since = nowFn() - lastUserScrollAtMs;
          if (since >= 0 && since < settleMs) {
            const wait = Math.max(25, settleMs - since + 40);
            cdState = stSnap ? { ...stSnap, dueAtMs: nowFn() + wait } : { cascadeId: targetCid, usedPct: snap.usedPct, dueAtMs: nowFn() + wait };
            renderCountdownBanner();
            cdTimer = setTimeout(fire, wait);
            cdTimer?.unref?.();
            return;
          }
        }
        fireCountdownCompact(targetCid);
      };
      if (countdownDurationMs === 0) {
        fire();
        return;
      }
      cdState = { cascadeId: targetCid, usedPct: snap.usedPct, dueAtMs: nowFn() + countdownDurationMs };
      renderCountdownBanner();
      cdTimer = setTimeout(fire, countdownDurationMs);
      cdTimer?.unref?.();
      cdTickTimer = setInterval(() => {
        if (destroyed || !cfg.enabled || !cdState) { stopCountdown(); return; }
        const b = getSafetyBlocker();
        if (b) { blockedReason = b; stopCountdown(); return; }
        renderCountdownBanner();
      }, 1000);
      cdTickTimer?.unref?.();
    };

    const buildCleanBrief = (focusText = '') => {
      const idx = resolveLocaleIdx(cfg.lang, doc, win), cv = findConvView() || doc;
      const uNodes = qa(cv, '[data-testid="user-message-bubble"]');
      const aNodes = qa(cv, '[data-testid="planner-response-text"], [data-testid="agent-response"]');
      const g = redactText(uNodes[0]?.textContent || '').slice(0, 260);
      const lu = uNodes.length > 1 ? redactText(uNodes[uNodes.length - 1]?.textContent || '').slice(0, 220) : '';
      const la = redactText(aNodes[aNodes.length - 1]?.textContent || '').slice(0, 380);
      const lines = [tCopy('briefHead', idx)];
      if (g) lines.push(`- ${tCopy('briefGoal', idx)}: ${g}`);
      if (lu) lines.push(`- ${tCopy('briefLatest', idx)}: ${lu}`);
      if (la) lines.push(`- ${tCopy('briefLatest', idx)}: ${la}`);
      if (focusText) lines.push(`- ${tCopy('briefNext', idx)}: ${redactText(focusText).slice(0, 220)}`);
      lines.push('', tCopy('briefTail', idx));
      return lines.join('\n').slice(0, 1200);
    };

    const findNewConvTrigger = () => safe(() => {
      const pm = /[?&]project=([^&#]+)/.exec(String(win?.location?.search || '')), pid = pm ? decodeURIComponent(pm[1]) : '';
      const links = qa(doc, 'a[href]').filter(isClickable);
      if (pid) {
        const ex = links.find((a) => { const h = String(ga(a, 'href') || ''); return h === `/?project=${pid}` || h.endsWith(`/?project=${pid}`); });
        if (ex) return ex;
      }
      for (const sel of ['[data-testid="new-conversation-button"]', '[data-testid="app-icon-new-conversation-button"]']) {
        const hit = qa(doc, sel).find(isClickable);
        if (hit) return hit;
      }
      const ariaHit = qa(doc, 'button[aria-label]').find((b) => isClickable(b) && /new\s+(?:conversation|chat)/i.test(String(ga(b, 'aria-label') || '')));
      if (ariaHit) return ariaHit;
      return links.find((a) => String(ga(a, 'href') || '') === '/') || null;
    }) || null;

    const clearPendingBrief = () => {
      if (clearFillTimer) { clearTimeout(clearFillTimer); clearFillTimer = null; }
      if (storage) safe(() => storage.removeItem(PENDING_CLEAR_KEY));
    };

    const consumePendingBrief = (expectedTxId = 0) => {
      if (!storage || destroyed || !cfg.enabled) return false;
      return Boolean(safe(() => {
        const raw = storage.getItem(PENDING_CLEAR_KEY);
        if (!raw) return false;
        const p = JSON.parse(raw);
        if (expectedTxId && p?.txId !== expectedTxId) return false;
        if (!p?.prompt || nowFn() - Number(p.at || 0) > 30000) { storage.removeItem(PENDING_CLEAR_KEY); return false; }
        const curCid = detectCascadeId();
        if (p.fromCid && p.fromCid !== 'default-session' && curCid === p.fromCid) return false;
        if (p.hadBubbles && curCid === 'default-session' && countConvBubbles() > 0) return false;
        if (!findComposer() || readDraft().length > 0) return false;
        if (writeComposer(p.prompt, { allowEmptyOnly: true }).ok) { storage.removeItem(PENDING_CLEAR_KEY); return true; }
        return false;
      }));
    };

    const triggerCleanRestart = ({ mode = 'keep', focus = '' } = {}) => {
      if (destroyed || !cfg.enabled) return { ok: false };
      clearPendingBrief();
      const txId = ++clearTxSeq;
      const fromCid = detectCascadeId(), hadBubbles = countConvBubbles() > 0;
      const prompt = mode === 'blank' ? '' : buildCleanBrief(focus);
      if (typeof options.onNavigateNewConversation === 'function') options.onNavigateNewConversation({ fromCid, hadBubbles, mode, prompt });
      else {
        const trg = findNewConvTrigger();
        if (trg?.click) trg.click();
        else return { ok: false, reason: 'no-new-conv-link', prompt };
      }
      if (prompt) {
        if (storage) safe(() => storage.setItem(PENDING_CLEAR_KEY, JSON.stringify({ txId, fromCid, hadBubbles, prompt, at: nowFn() })));
        let tries = 0;
        const retryMs = numOpt(options.clearRetryMs, 10, 350);
        const retry = () => {
          clearFillTimer = null;
          if (destroyed || !cfg.enabled || txId !== clearTxSeq) { clearPendingBrief(); return; }
          if (consumePendingBrief(txId)) return;
          if (++tries < 12) { clearFillTimer = setTimeout(retry, retryMs); clearFillTimer?.unref?.(); }
          else clearPendingBrief();
        };
        clearFillTimer = setTimeout(retry, numOpt(options.clearInitialDelayMs, 10, 400)); clearFillTimer?.unref?.();
      }
      return { ok: true, mode, prompt };
    };

    const detachCardSection = () => { safe(() => uiState.cardSectionEl?.remove?.()); safe(() => uiState.cardStyleEl?.remove?.()); uiState.cardSectionEl = uiState.cardStyleEl = uiState.activeCardRoot = null; };

    const persistThreshold = (nextVal) => {
      const norm = normTh(nextVal);
      cfg.threshold = norm;
      const cid = lastSnapshot?.cascadeId || detectCascadeId();
      if (cid) { canceledSessions.delete(cid); snoozedSessions.delete(cid); }
      safe(() => win?.__agPrismSetting?.(JSON.stringify({ key: 'compactThreshold', value: norm })));
      safe(() => { const st = (win?.__agPrism || G?.__agPrism)?.getState?.(); if (st?.cfg) st.cfg.compactThreshold = norm; });
      renderCardSection();
      void evaluateNow();
    };

    const renderCardSection = () => {
      const api = shieldApi();
      if (!api?.renderCardSection) { detachCardSection(); return false; }
      return api.renderCardSection({
        doc, win, cfg, state: uiState, isDestroyed: () => destroyed,
        getPulseHost, detachCardSection, triggerCleanRestart, persistThreshold,
      });
    };

    const sampleSnapshot = async () => {
      const cid = detectCascadeId(), streaming = isStreaming(), draft = readDraft(), pendingApproval = hasPendingApproval();
      if (typeof options.getContextSnapshot === 'function') {
        const c = await options.getContextSnapshot({ cascadeId: cid });
        if (c && Number.isFinite(c.usedFraction)) {
          return {
            cascadeId: c.cascadeId || cid,
            usedPct: Math.round(Math.max(0, c.usedFraction) * 100),
            compactedCount: Number(c.compactedCount) || 0,
            streaming: c.streaming !== undefined ? Boolean(c.streaming) : streaming,
            draft: c.draft !== undefined ? String(c.draft) : draft,
            pendingApproval: c.pendingApproval !== undefined ? Boolean(c.pendingApproval) : pendingApproval,
          };
        }
      }
      const bridge = win?.__agPrismMetricsBridge;
      if (bridge && typeof bridge.getMetrics === 'function') {
        try {
          const payload = await Promise.race([Promise.resolve(bridge.getMetrics({ conversationId: cid, force: false })), new Promise((r) => setTimeout(() => r(null), 1500))]);
          const pCid = String(payload?.conversationId || payload?.cascadeId || payload?.speed?.conversationId || '').trim().toLowerCase();
          const frac = payload?.speed?.context?.usedFraction ?? payload?.context?.usedFraction;
          if ((!pCid || !GUID_RE.test(cid) || pCid === cid) && Number.isFinite(frac)) {
            const comp = payload?.compactedAtStepIndices || payload?.speed?.compactedAtStepIndices;
            return { cascadeId: cid, usedPct: Math.round(Math.max(0, frac) * 100), compactedCount: Array.isArray(comp) ? comp.length : 0, streaming, draft, pendingApproval };
          }
        } catch {}
      }
      const pm = /(\d+(?:\.\d+)?)\s*%/.exec(getPulseHost()?.shadowRoot?.getElementById?.('context-percent')?.textContent || '');
      return pm ? { cascadeId: cid, usedPct: Math.round(Number(pm[1])), compactedCount: 0, streaming, draft, pendingApproval } : null;
    };

    const evaluateNow = async () => {
      if (destroyed || !cfg.enabled || isHibernated()) return lastSnapshot;
      renderCardSection(); consumePendingBrief();
      const mySeq = ++sampleSeq;
      const snap = await sampleSnapshot();
      if (mySeq !== sampleSeq || destroyed || !cfg.enabled || isHibernated()) return lastSnapshot;
      const prevCid = lastSnapshot?.cascadeId || '';
      lastSnapshot = snap;
      if (prevCid && snap?.cascadeId && snap.cascadeId !== prevCid) { releaseShield(); stopCountdown(); }
      if (!snap || cfg.threshold === 'off') { blockedReason = ''; stopCountdown(); return snap; }

      const th = Number(cfg.threshold), sess = getSess(snap.cascadeId), isLow = snap.usedPct <= th - 10;
      sess.lowDropStreak = isLow ? sess.lowDropStreak + 1 : 0;
      if (snap.compactedCount > sess.lastCompactedCount || (isLow && sess.lowDropStreak >= 2)) {
        sess.lastCompactedCount = Math.max(sess.lastCompactedCount, snap.compactedCount);
        sess.autoSentAtPct = null; sess.lowDropStreak = 0;
        canceledSessions.delete(snap.cascadeId);
        snoozedSessions.delete(snap.cascadeId);
      }
      const blocker = getSafetyBlocker(snap);
      if (blocker) { blockedReason = blocker; stopCountdown(); return snap; }
      blockedReason = '';
      const snoozeUntil = snoozedSessions.get(snap.cascadeId) || 0;
      if (snoozeUntil && nowFn() < snoozeUntil) { stopCountdown(); return snap; }
      if (snoozeUntil && nowFn() >= snoozeUntil) snoozedSessions.delete(snap.cascadeId);
      const inCooldown = Boolean(sess.lastAutoSentAtMs && nowFn() - sess.lastAutoSentAtMs < AUTO_SEND_COOLDOWN_MS);
      if (snap.usedPct < th || sess.autoSentAtPct !== null || inCooldown || canceledSessions.has(snap.cascadeId)) {
        stopCountdown(); return snap;
      }
      startCountdown(snap);
      return snap;
    };

    const onScrollAct = () => { if (!destroyed) lastUserScrollAtMs = nowFn(); };
    const onDocKeyDown = (ev) => {
      if (destroyed || !cfg.enabled || !ev) return;
      if (isNavScrollKey(ev.key) && !isEditableTarget(ev.target)) { lastUserScrollAtMs = nowFn(); return; }
      if (ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.isComposing) {
        const ed = findComposer();
        if (ed && (ev.target === ed || ed.contains?.(ev.target))) {
          const parsed = parseClearCommand(readDraft());
          if (parsed) {
            ev.preventDefault?.(); ev.stopPropagation?.(); ev.stopImmediatePropagation?.();
            writeComposer('', { allowEmptyOnly: false });
            triggerCleanRestart(parsed);
          }
        }
      }
    };
    const onDocInput = (ev) => {
      if (!cdState && !cdTimer) return;
      const ed = findComposer();
      if (ed && (ev?.target === ed || ed.contains?.(ev?.target)) && readDraft().length > 0) {
        blockedReason = 'draft-present';
        stopCountdown();
      }
    };
    const onWinBlur = () => { blurred = true; stopPoll(); stopCountdown(); };
    const onWinFocus = () => { blurred = false; void evaluateNow(); startPoll(); };
    const onVisChange = () => { if (doc?.hidden) { stopPoll(); stopCountdown(); } else { blurred = false; void evaluateNow(); startPoll(); } };

    addL(doc, 'wheel', onScrollAct, { passive: true, capture: true });
    addL(doc, 'touchmove', onScrollAct, { passive: true, capture: true });
    addL(doc, 'keydown', onDocKeyDown, true);
    addL(doc, 'input', onDocInput, true);
    addL(win, 'blur', onWinBlur);
    addL(win, 'focus', onWinFocus);
    addL(doc, 'visibilitychange', onVisChange);

    const unsubDomBus = () => { if (domBusUnsub) { safe(domBusUnsub); domBusUnsub = null; } };
    const subDomBus = () => {
      if (destroyed || !cfg.enabled || options.autoObserve === false || domBusUnsub) return;
      const bus = win?.__agPrismDomBus || G?.__agPrismDomBus || win?.__agDomBus || G?.__agDomBus;
      if (!bus || typeof bus.subscribe !== 'function') return;
      domBusUnsub = bus.subscribe('context-guard', () => {
        if (destroyed || !cfg.enabled || isHibernated()) return;
        renderCardSection();
        if (cdState && getSafetyBlocker()) { blockedReason = getSafetyBlocker(); stopCountdown(); }
      }, {
        doc, win, priority: 'low', throttleMs: 120, ignoreEditor: true,
        observeOptions: { childList: true, subtree: true },
        filter: (m) => {
          if (destroyed || !cfg.enabled || isHibernated() || m?.type !== 'childList') return false;
          if (!cdState && uiState.cardSectionEl && uiState.cardSectionEl.isConnected !== false) return false;
          const tg = m.target;
          if (tg && (tg.hasAttribute?.('data-ag-prism-cg-owned') || tg.closest?.('[data-ag-prism-cg-owned="1"]'))) return false;
          if (!cdState && tg && (typeof bus.isEditorChildListTarget === 'function' ? bus.isEditorChildListTarget(tg) : isEditableTarget(tg))) return false;
          return true;
        },
      });
    };

    const stopPoll = () => { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } };
    const startPoll = () => {
      stopPoll();
      if (destroyed || !cfg.enabled || options.autoPoll === false || isHibernated()) return;
      pollTimer = setInterval(() => {
        if (destroyed || !cfg.enabled || isHibernated()) { stopPoll(); stopCountdown(); return; }
        void evaluateNow();
      }, numOpt(options.pollIntervalMs, 500, 3000));
      pollTimer?.unref?.();
    };

    const sync = (next = {}) => {
      if (destroyed) return;
      if (next.enabled !== undefined) cfg.enabled = Boolean(next.enabled);
      if (next.compactThreshold !== undefined) cfg.threshold = normTh(next.compactThreshold);
      if (next.lang !== undefined) cfg.lang = String(next.lang || 'auto');
      if (!cfg.enabled) { stopPoll(); stopCountdown(); cancelActiveCompactTx(true); clearPendingBrief(); releaseShield(); detachCardSection(); unsubDomBus(); return; }
      renderCardSection(); subDomBus(); startPoll();
      if (cdState) renderCountdownBanner();
      if (options.autoPoll !== false) void evaluateNow();
    };

    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      stopPoll(); stopCountdown();
      cancelActiveCompactTx(true); clearPendingBrief();
      for (const t of slashTimers) safe(() => clearTimeout(t));
      slashTimers.clear();
      releaseShield(); detachCardSection(); unsubDomBus();
      while (listeners.length) safe(() => listeners.pop()());
      sessionState.clear(); canceledSessions.clear(); snoozedSessions.clear();
      safe(() => { if (win && win[OWNER_KEY] === OWNER_TAG) delete win[OWNER_KEY]; });
    };

    const getDebugState = () => {
      const cid = lastSnapshot?.cascadeId || detectCascadeId();
      const snoozeUntil = (cid && snoozedSessions.get(cid)) || 0;
      return {
        destroyed, enabled: cfg.enabled, threshold: cfg.threshold, lang: cfg.lang,
        cardMounted: Boolean(uiState.cardSectionEl && uiState.cardSectionEl.isConnected !== false),
        domBusSubscribed: Boolean(domBusUnsub),
        countdownActive: Boolean(cdState),
        countdownRemainingSec: cdState ? Math.max(0, Math.ceil((cdState.dueAtMs - nowFn()) / 1000)) : 0,
        snoozedUntilMs: snoozeUntil > nowFn() ? snoozeUntil : 0,
        scrollShieldActive: Boolean(activeShield?.active),
        blockedReason,
        lastSnapshot: lastSnapshot ? { ...lastSnapshot } : null,
      };
    };

    if (cfg.enabled) { renderCardSection(); subDomBus(); startPoll(); if (options.autoPoll !== false) void evaluateNow(); }
    return { sync, evaluateNow, triggerSilentCompact, triggerCleanRestart, cancelCountdown, snoozeCountdown, hasPendingApproval, renderCardSection, getDebugState, destroy };
  }

  return { THRESHOLDS, COPY: (G.__agPrismContextGuardI18n?.COPY || shieldApi()?.FALLBACK_COPY || {}), parseClearCommand, redactText, createContextGuardController };
});
