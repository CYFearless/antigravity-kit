// Channel 19 native xterm.js terminal font synchronizer (PR #209 absorbed cleanly into Ch19)
// Syncs terminal fonts solely via xterm.options.fontFamily (never emits .xterm font-family CSS)
(function (root, factory) {
  const api = factory(root);
  if (root) root.__agPrismTerminalFontSync = api;
  if (typeof window !== 'undefined' && window && window !== root) {
    window.__agPrismTerminalFontSync = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function (G) {
  'use strict';

  const MAX_CUSTOM_LEN = 160;
  const MAX_FAMILY_ITEMS = 8;
  const MAX_FAMILY_NAME_LEN = 64;
  const XTERM_DEFAULT_FONT = 'monospace';

  const DEFAULT_UI_FALLBACK =
    "'Google Sans Flex', 'Google Sans', 'Google Sans Text', 'Inter', 'Segoe UI Variable', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei UI', system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  const DEFAULT_CODE_FALLBACK =
    "'Cascadia Code', 'JetBrains Mono', 'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, ui-monospace, monospace";

  const TERMINAL_FONT_PRESETS = Object.freeze({
    default: '',
    jetbrains: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, ui-monospace, monospace",
    cascadia: "'Cascadia Code', 'Cascadia Mono', 'Fira Code', Consolas, ui-monospace, monospace",
    sfmono: "'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, ui-monospace, monospace",
    'nerd-mono':
      "'Symbols Nerd Font Mono', 'JetBrainsMono Nerd Font Mono', 'CaskaydiaCove Nerd Font Mono', 'Cascadia Code', Consolas, ui-monospace, monospace",
  });

  const DANGEROUS_TOKEN_RE =
    /[;{}()\\<>`$\r\n\0\x01-\x1f\x7f]|url\s*\(|expression\s*\(|@import|@charset|@font-face|@media|@layer|javascript:|data:/i;
  const SAFE_FAMILY_NAME_RE = /^[\p{L}\p{N} ._-]+$/u;
  const RESERVED_CSS_KEYWORDS = new Set([
    'inherit',
    'initial',
    'unset',
    'revert',
    'revert-layer',
    'default',
    'none',
    'auto',
  ]);

  const NUDGE_WIDTH_VALUE = 'calc(100% - 1px)';
  const NUDGE_FALLBACK_TIMEOUT_MS = 120;
  const FIBER_MAX_DEPTH = 6;
  const FIBER_MAX_HOOK_STEPS = 8;
  const FIBER_MISS_THRESHOLD = 3;
  const FIBER_ERROR_THRESHOLD = 3;
  const PUBLIC_XTERM_PROPS = Object.freeze(['__agTerminal', 'terminal', '__xterm', '_xterm', 'xterm']);

  const resolveGlobalCtor = (name, fallback) => {
    if (G && Object.prototype.hasOwnProperty.call(G, name)) {
      return typeof G[name] === 'function' ? G[name] : null;
    }
    return typeof fallback === 'function' ? fallback : null;
  };
  const WeakRefCtor = resolveGlobalCtor('WeakRef', typeof WeakRef === 'function' ? WeakRef : null);
  const FinalizationRegistryCtor = resolveGlobalCtor(
    'FinalizationRegistry',
    typeof FinalizationRegistry === 'function' ? FinalizationRegistry : null
  );

  const xtermOriginals = new WeakMap();
  const xtermApplied = new WeakMap();
  const xtermNudging = new WeakSet();
  const xtermTracked = new Map();
  const xtermTrackedIds = new WeakMap();
  const xtermFinalizer =
    WeakRefCtor && FinalizationRegistryCtor ? new FinalizationRegistryCtor((id) => { xtermTracked.delete(id); }) : null;
  const xtermPendingRafs = new Set();
  let xtermTrackSeq = 0;
  let xtermDesiredFont = '';
  let xtermGeneration = 0;
  let xtermUnsub = null;
  let xtermFallbackMo = null;
  let xtermSyncTimer = 0;
  let xtermObservedDoc = null;
  let xtermFontsReadyHooked = false;
  let fiberCircuitTripped = false;
  let fiberConsecutiveMisses = 0;
  let fiberErrorCount = 0;

  function derefTrackedEntry(entry) {
    if (!entry) return undefined;
    if (WeakRefCtor && typeof entry.deref === 'function') {
      try { return entry.deref(); } catch { return undefined; }
    }
    return entry;
  }

  function isXtermDisconnected(term) {
    if (!term || typeof term !== 'object') return true;
    try { return Boolean(term.element && term.element.isConnected === false); } catch { return true; }
  }

  function deleteTrackedEntryById(id, entry, term) {
    xtermTracked.delete(id);
    if (term && typeof term === 'object') {
      xtermTrackedIds.delete(term);
      xtermOriginals.delete(term);
      xtermApplied.delete(term);
    }
    if (xtermFinalizer && entry) {
      try { xtermFinalizer.unregister(entry); } catch {}
    }
  }

  function trackXterm(term) {
    if (!term || typeof term !== 'object') return;
    if (isXtermDisconnected(term)) { untrackXterm(term); return; }
    const existingId = xtermTrackedIds.get(term);
    if (existingId !== undefined && xtermTracked.has(existingId)) return;
    const id = ++xtermTrackSeq;
    xtermTrackedIds.set(term, id);
    if (WeakRefCtor) {
      const ref = new WeakRefCtor(term);
      xtermTracked.set(id, ref);
      if (xtermFinalizer) { try { xtermFinalizer.register(term, id, ref); } catch {} }
    } else {
      xtermTracked.set(id, term);
    }
  }

  function untrackXterm(term) {
    if (!term || typeof term !== 'object') return;
    const id = xtermTrackedIds.get(term);
    if (id === undefined) return;
    const entry = xtermTracked.get(id);
    xtermTracked.delete(id);
    xtermTrackedIds.delete(term);
    if (xtermFinalizer && entry) { try { xtermFinalizer.unregister(entry); } catch {} }
  }

  function pruneTrackedXterms() {
    if (xtermTracked.size === 0) return;
    for (const [id, entry] of Array.from(xtermTracked.entries())) {
      const term = derefTrackedEntry(entry);
      if (!term || isXtermDisconnected(term)) deleteTrackedEntryById(id, entry, term);
    }
  }

  function forEachTrackedXterm(fn) {
    if (typeof fn !== 'function' || xtermTracked.size === 0) return;
    for (const [id, entry] of Array.from(xtermTracked.entries())) {
      const term = derefTrackedEntry(entry);
      if (!term || isXtermDisconnected(term)) {
        deleteTrackedEntryById(id, entry, term);
        continue;
      }
      fn(term);
    }
  }

  function getTrackedCount() {
    pruneTrackedXterms();
    return xtermTracked.size;
  }

  function clearAllTrackedXterms() {
    for (const [id, entry] of Array.from(xtermTracked.entries())) {
      deleteTrackedEntryById(id, entry, derefTrackedEntry(entry));
    }
    xtermTracked.clear();
  }

  function sanitizeFontFamilyList(raw) {
    if (typeof raw !== 'string') return { families: [], hadRejected: false };
    const clipped = raw.slice(0, MAX_CUSTOM_LEN);
    if (!clipped.trim()) return { families: [], hadRejected: false };

    const segments = clipped.split(',');
    const families = [];
    const seen = new Set();
    let hadRejected = false;

    for (let i = 0; i < segments.length; i++) {
      const trimmedRaw = segments[i].trim();
      if (!trimmedRaw) continue;

      if (DANGEROUS_TOKEN_RE.test(trimmedRaw)) {
        hadRejected = true;
        continue;
      }

      let unwrapped = trimmedRaw;
      while (
        unwrapped.length >= 2 &&
        ((unwrapped[0] === '"' && unwrapped[unwrapped.length - 1] === '"') ||
          (unwrapped[0] === "'" && unwrapped[unwrapped.length - 1] === "'"))
      ) {
        unwrapped = unwrapped.slice(1, -1).trim();
      }
      if (/['"]/.test(unwrapped)) {
        hadRejected = true;
        continue;
      }

      const collapsed = unwrapped.replace(/\s+/g, ' ').trim();
      if (!collapsed || collapsed.length > MAX_FAMILY_NAME_LEN || !SAFE_FAMILY_NAME_RE.test(collapsed)) {
        hadRejected = true;
        continue;
      }
      const lower = collapsed.toLowerCase();
      if (RESERVED_CSS_KEYWORDS.has(lower)) {
        hadRejected = true;
        continue;
      }
      if (seen.has(lower)) continue;
      seen.add(lower);
      families.push(collapsed);
      if (families.length >= MAX_FAMILY_ITEMS) break;
    }

    return { families, hadRejected };
  }

  function sanitizeFontFamilyInput(raw, kind = 'code') {
    const { families } = sanitizeFontFamilyList(raw);
    if (families.length === 0) return '';
    const quoted = families.map((name) => JSON.stringify(name)).join(', ');
    if (kind === 'none') return quoted;
    const fallback = kind === 'ui' || kind === 'chat' ? DEFAULT_UI_FALLBACK : DEFAULT_CODE_FALLBACK;
    return `${quoted}, ${fallback}`;
  }

  function resolveTerminalFontStack(cfg) {
    const conf = cfg && typeof cfg === 'object' ? cfg : {};
    const mode = typeof conf.terminalFont === 'string' ? conf.terminalFont.trim() : 'default';
    if (!mode || mode === 'default') return '';
    if (mode === 'custom') return sanitizeFontFamilyInput(conf.terminalFontCustom, 'code');
    return Object.prototype.hasOwnProperty.call(TERMINAL_FONT_PRESETS, mode) ? TERMINAL_FONT_PRESETS[mode] : '';
  }

  // Only emits the negative letter-spacing glyph stacking fix (never sets font-family on .xterm / .xterm-rows)
  function buildTerminalGlyphStackCss(active) {
    if (!active) return '';
    return 'html[data-ag-cs-style] .xterm-rows span:is([style*="letter-spacing:-"],[style*="letter-spacing: -"]){position:relative;z-index:1}';
  }

  function isXtermInstance(obj, xtermEl) {
    if (!obj || typeof obj !== 'object') return false;
    try {
      const opts = obj.options;
      if (!opts || typeof opts !== 'object') return false;
      if (typeof obj.resize !== 'function' || typeof obj.refresh !== 'function') return false;
      const el = obj.element;
      if (!el || typeof el !== 'object') return false;
      if (xtermEl && el !== xtermEl) return false;
      return true;
    } catch {
      return false;
    }
  }

  function collectPublicWindowXterms(win) {
    const byEl = new Map();
    const extra = [];
    if (!win || typeof win !== 'object') return { byEl, extra };
    let list = null;
    try { list = win.__agXtermInstances; } catch { return { byEl, extra }; }
    if (!list) return { byEl, extra };
    let items = null;
    try {
      if (Array.isArray(list)) items = list;
      else if (list instanceof Set || typeof list[Symbol.iterator] === 'function') items = Array.from(list);
    } catch { return { byEl, extra }; }
    if (!items) return { byEl, extra };
    for (let i = 0; i < items.length; i++) {
      const cand = items[i];
      if (isXtermInstance(cand) && !isXtermDisconnected(cand)) {
        byEl.set(cand.element, cand);
        extra.push(cand);
      }
    }
    return { byEl, extra };
  }

  function findXtermFromPublicDom(xtermEl) {
    let cur = xtermEl;
    for (let up = 0; cur && up < 5; up++, cur = cur.parentElement) {
      for (let p = 0; p < PUBLIC_XTERM_PROPS.length; p++) {
        let cand = null;
        try { cand = cur[PUBLIC_XTERM_PROPS[p]]; } catch { continue; }
        if (isXtermInstance(cand, xtermEl)) return cand;
        if (cand && typeof cand === 'object') {
          try { if (isXtermInstance(cand.current, xtermEl)) return cand.current; } catch {}
        }
      }
    }
    return null;
  }

  function safeReadProp(obj, key, probeStats) {
    try {
      return obj[key];
    } catch {
      if (probeStats) probeStats.errors += 1;
      return undefined;
    }
  }

  function getReactFiber(node, probeStats) {
    if (!node || typeof node !== 'object') return null;
    let keys;
    try { keys = Object.keys(node); } catch {
      if (probeStats) probeStats.errors += 1;
      return null;
    }
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        return safeReadProp(node, k, probeStats) || null;
      }
    }
    return null;
  }

  function findXtermFromFiber(startFiber, xtermEl, probeStats) {
    let fiber = startFiber;
    for (let depth = 0; fiber && depth < FIBER_MAX_DEPTH; depth++) {
      if (probeStats && probeStats.errors >= FIBER_ERROR_THRESHOLD) return null;
      const stateNode = safeReadProp(fiber, 'stateNode', probeStats);
      if (isXtermInstance(stateNode, xtermEl)) return stateNode;

      const refVal = safeReadProp(fiber, 'ref', probeStats);
      if (refVal && typeof refVal === 'object') {
        const refCur = safeReadProp(refVal, 'current', probeStats);
        if (isXtermInstance(refCur, xtermEl)) return refCur;
      }

      let hook = safeReadProp(fiber, 'memoizedState', probeStats);
      for (let step = 0; hook && step < FIBER_MAX_HOOK_STEPS; step++) {
        if (probeStats && probeStats.errors >= FIBER_ERROR_THRESHOLD) return null;
        const val = safeReadProp(hook, 'memoizedState', probeStats);
        if (isXtermInstance(val, xtermEl)) return val;
        if (val && typeof val === 'object') {
          const valCur = safeReadProp(val, 'current', probeStats);
          if (isXtermInstance(valCur, xtermEl)) return valCur;
        }
        hook = safeReadProp(hook, 'next', probeStats);
      }

      fiber = safeReadProp(fiber, 'return', probeStats);
    }
    return null;
  }

  function getFiberProbeState() {
    return { tripped: fiberCircuitTripped, consecutiveMisses: fiberConsecutiveMisses, errorCount: fiberErrorCount };
  }

  function resetFiberCircuit() {
    fiberCircuitTripped = false;
    fiberConsecutiveMisses = 0;
    fiberErrorCount = 0;
  }

  function findXtermInstances(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const { byEl: publicByEl, extra: publicExtra } = collectPublicWindowXterms(win);
    let xtermEls;
    try {
      xtermEls = doc.querySelectorAll('.xterm');
    } catch {
      return [];
    }
    const found = new Set();
    let fiberAttempted = false;
    let fiberFoundAnyNode = false;
    let fiberMatchedAny = false;
    const probeStats = { errors: 0 };

    if (xtermEls && xtermEls.length) {
      for (let i = 0; i < xtermEls.length; i++) {
        const xtermEl = xtermEls[i];
        if (!xtermEl || xtermEl.isConnected === false) continue;

        let matched = publicByEl.get(xtermEl) || findXtermFromPublicDom(xtermEl);
        if (matched && !isXtermDisconnected(matched)) {
          found.add(matched);
          continue;
        }

        if (fiberCircuitTripped) continue;
        let cur = xtermEl;
        matched = null;
        for (let up = 0; cur && up < 5 && !matched; up++, cur = cur.parentElement) {
          if (probeStats.errors >= FIBER_ERROR_THRESHOLD) break;
          const fiber = getReactFiber(cur, probeStats);
          if (fiber) {
            fiberFoundAnyNode = true;
            fiberAttempted = true;
            matched = findXtermFromFiber(fiber, xtermEl, probeStats);
          }
        }
        if (matched && !isXtermDisconnected(matched)) {
          fiberMatchedAny = true;
          found.add(matched);
        }
      }
    }

    for (let i = 0; i < publicExtra.length; i++) {
      const cand = publicExtra[i];
      if (!cand || isXtermDisconnected(cand)) continue;
      const ownerDoc = cand.element && cand.element.ownerDocument;
      if (!ownerDoc || ownerDoc === doc) found.add(cand);
    }

    if (probeStats.errors > 0) {
      fiberErrorCount += probeStats.errors;
      if (fiberErrorCount >= FIBER_ERROR_THRESHOLD) {
        fiberCircuitTripped = true;
      }
    }
    if (fiberMatchedAny) {
      fiberConsecutiveMisses = 0;
    } else if (fiberAttempted && fiberFoundAnyNode) {
      fiberConsecutiveMisses += 1;
      if (fiberConsecutiveMisses >= FIBER_MISS_THRESHOLD) {
        fiberCircuitTripped = true;
      }
    }

    return Array.from(found);
  }

  function resolveWinFn(win, name, globalFn) {
    if (win && typeof win[name] === 'function') return win[name].bind(win);
    return typeof globalFn === 'function' ? globalFn : null;
  }

  function settleNudgeEntry(entry, win, opts) {
    if (!entry || entry.settled) return;
    entry.settled = true;
    const restoreWidth = !opts || opts.restoreWidth !== false;
    const targetWin = win || entry.win;
    if (opts && opts.cancelRaf && entry.id !== null) {
      const cxl = resolveWinFn(targetWin, 'cancelAnimationFrame', typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
      if (cxl) { try { cxl(entry.id); } catch {} }
    }
    entry.id = null;
    if (entry.timeoutId !== null) {
      const clr = resolveWinFn(targetWin, 'clearTimeout', typeof clearTimeout === 'function' ? clearTimeout : null);
      if (clr) { try { clr(entry.timeoutId); } catch {} }
      entry.timeoutId = null;
    }
    xtermPendingRafs.delete(entry);
    if (entry.host) {
      if (restoreWidth) {
        try {
          if (entry.host.style && entry.host.style.width === NUDGE_WIDTH_VALUE) entry.host.style.width = entry.prevWidth;
        } catch {}
      }
      xtermNudging.delete(entry.host);
    }
  }

  function cancelAllPendingNudges(win) {
    for (const entry of Array.from(xtermPendingRafs)) {
      settleNudgeEntry(entry, win, { restoreWidth: true, cancelRaf: true });
    }
    xtermPendingRafs.clear();
  }

  function nudgeTerminalResize(term, win) {
    const host = term && term.element && term.element.parentElement;
    if (!host || !host.style || xtermNudging.has(host)) return;
    const raf = resolveWinFn(win, 'requestAnimationFrame', typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    if (!raf) return;
    const setTimer = resolveWinFn(win, 'setTimeout', typeof setTimeout === 'function' ? setTimeout : null);
    xtermNudging.add(host);
    const prevWidth = host.style.width || '';
    const gen = xtermGeneration;
    const entry = { id: null, timeoutId: null, host, prevWidth, widthModified: false, settled: false, win: win || null };
    xtermPendingRafs.add(entry);

    if (setTimer) {
      try {
        const tid = setTimer(() => {
          entry.timeoutId = null;
          settleNudgeEntry(entry, win, { restoreWidth: true, cancelRaf: true });
        }, NUDGE_FALLBACK_TIMEOUT_MS);
        if (tid && typeof tid.unref === 'function') { try { tid.unref(); } catch {} }
        entry.timeoutId = tid;
      } catch {}
    }

    try {
      entry.id = raf(() => {
        if (entry.settled || gen !== xtermGeneration) {
          settleNudgeEntry(entry, win, { restoreWidth: entry.widthModified, cancelRaf: false });
          return;
        }
        try {
          host.style.width = NUDGE_WIDTH_VALUE;
          entry.widthModified = true;
        } catch {
          settleNudgeEntry(entry, win, { restoreWidth: false, cancelRaf: false });
          return;
        }
        try {
          entry.id = raf(() => {
            if (!entry.settled) settleNudgeEntry(entry, win, { restoreWidth: true, cancelRaf: false });
          });
        } catch {
          settleNudgeEntry(entry, win, { restoreWidth: true, cancelRaf: false });
        }
      });
    } catch {
      settleNudgeEntry(entry, win, { restoreWidth: false, cancelRaf: false });
    }
  }

  function cleanupXtermRecord(term) {
    xtermOriginals.delete(term);
    xtermApplied.delete(term);
    untrackXterm(term);
  }

  function applyFontToTerminal(term, targetFont, win) {
    if (!term || !term.options) {
      if (!targetFont && term && typeof term === 'object') cleanupXtermRecord(term);
      return false;
    }
    if (targetFont) {
      if (isXtermDisconnected(term)) {
        cleanupXtermRecord(term);
        return false;
      }
      const hadOrig = xtermOriginals.has(term);
      if (!hadOrig) {
        let origFont = XTERM_DEFAULT_FONT;
        try {
          if (typeof term.options.fontFamily === 'string' && term.options.fontFamily) origFont = term.options.fontFamily;
        } catch {}
        xtermOriginals.set(term, origFont);
      }
      trackXterm(term);
      try {
        if (term.options.fontFamily === targetFont && xtermApplied.get(term) === targetFont) return false;
        term.options.fontFamily = targetFont;
        xtermApplied.set(term, targetFont);
        nudgeTerminalResize(term, win);
        return true;
      } catch {
        if (!hadOrig && !xtermApplied.has(term)) cleanupXtermRecord(term);
        return false;
      }
    }
    if (!xtermOriginals.has(term)) {
      xtermApplied.delete(term);
      untrackXterm(term);
      return false;
    }
    const orig = xtermOriginals.get(term) || XTERM_DEFAULT_FONT;
    const lastSet = xtermApplied.get(term);
    try {
      const changedByUs = !lastSet || term.options.fontFamily === lastSet;
      if (changedByUs && term.options.fontFamily !== orig) {
        term.options.fontFamily = orig;
        nudgeTerminalResize(term, win);
      }
      return changedByUs;
    } catch {
      return false;
    } finally {
      xtermOriginals.delete(term);
      xtermApplied.delete(term);
      untrackXterm(term);
    }
  }

  function stopXtermWatcher() {
    if (xtermSyncTimer) {
      const clr = resolveWinFn(xtermObservedDoc?.defaultView || (typeof window !== 'undefined' ? window : G), 'clearTimeout', typeof clearTimeout === 'function' ? clearTimeout : null);
      if (clr) { try { clr(xtermSyncTimer); } catch {} }
      xtermSyncTimer = 0;
    }
    if (typeof xtermUnsub === 'function') { try { xtermUnsub(); } catch {} xtermUnsub = null; }
    if (xtermFallbackMo) { try { xtermFallbackMo.disconnect(); } catch {} xtermFallbackMo = null; }
    xtermObservedDoc = null;
  }

  function hasAddedXtermNode(records) {
    if (!records || !records.length) return false;
    for (let i = 0; i < records.length; i++) {
      const added = records[i] && records[i].addedNodes;
      if (!added || !added.length) continue;
      for (let j = 0; j < added.length; j++) {
        const n = added[j];
        if (!n || n.nodeType !== 1) continue;
        try {
          if (
            n.classList?.contains?.('xterm') ||
            n.getAttribute?.('data-testid') === 'terminal-active' ||
            (typeof n.querySelector === 'function' && n.querySelector('.xterm'))
          ) {
            return true;
          }
        } catch {}
      }
    }
    return false;
  }

  function scheduleXtermSync(doc) {
    if (xtermSyncTimer || !xtermDesiredFont) return;
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : G);
    const setTimer = resolveWinFn(win, 'setTimeout', typeof setTimeout === 'function' ? setTimeout : null);
    if (!setTimer) return;
    xtermSyncTimer = setTimer(() => {
      xtermSyncTimer = 0;
      if (!xtermDesiredFont) return;
      syncTerminalFonts(doc, xtermDesiredFont);
    }, 60);
    if (xtermSyncTimer && typeof xtermSyncTimer.unref === 'function') {
      try { xtermSyncTimer.unref(); } catch {}
    }
  }

  function ensureXtermWatcher(doc) {
    if (!doc || !xtermDesiredFont) return;
    if (xtermObservedDoc === doc && (xtermUnsub || xtermFallbackMo)) return;
    stopXtermWatcher();
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : G);
    const onMut = (records) => {
      if (xtermDesiredFont && hasAddedXtermNode(records)) {
        scheduleXtermSync(doc);
      }
    };
    const bus = (win && win.__agPrismDomBus) || (G && G.__agPrismDomBus);
    if (bus && typeof bus.subscribe === 'function') {
      try {
        xtermUnsub = bus.subscribe('custom-assets-xterm', onMut, {
          priority: 'low',
          throttleMs: 80,
          doc,
        });
        xtermObservedDoc = doc;
        return;
      } catch {}
    }
    const MO =
      (win && win.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
    const rootNode = doc.body || doc.documentElement;
    if (MO && rootNode && typeof rootNode === 'object') {
      try {
        const mo = new MO(onMut);
        mo.observe(rootNode, { childList: true, subtree: true });
        xtermFallbackMo = mo;
        xtermObservedDoc = doc;
      } catch {}
    }
  }

  function syncTerminalFonts(doc, targetFont) {
    if (!doc) return 0;
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : G);
    const terms = findXtermInstances(doc);
    let updated = 0;
    const seen = new Set();
    for (let i = 0; i < terms.length; i++) {
      const term = terms[i];
      if (!term || isXtermDisconnected(term)) {
        if (term) untrackXterm(term);
        continue;
      }
      seen.add(term);
      if (applyFontToTerminal(term, targetFont, win)) updated++;
    }
    if (!targetFont && xtermTracked.size > 0) {
      forEachTrackedXterm((t) => {
        if (seen.has(t)) return;
        if (applyFontToTerminal(t, '', win)) updated++;
      });
    } else if (xtermTracked.size > 0) {
      pruneTrackedXterms();
    }
    if (
      targetFont &&
      !xtermFontsReadyHooked &&
      doc.fonts &&
      doc.fonts.status !== 'loaded' &&
      typeof doc.fonts.ready?.then === 'function'
    ) {
      xtermFontsReadyHooked = true;
      const expected = targetFont;
      const gen = xtermGeneration;
      doc.fonts.ready
        .then(() => {
          xtermFontsReadyHooked = false;
          if (gen !== xtermGeneration || xtermDesiredFont !== expected) return;
          const liveTerms = findXtermInstances(doc);
          for (let i = 0; i < liveTerms.length; i++) {
            const t = liveTerms[i];
            if (t && t.options && !isXtermDisconnected(t) && t.options.fontFamily === expected) {
              try {
                t.options.fontFamily = XTERM_DEFAULT_FONT;
                t.options.fontFamily = expected;
                nudgeTerminalResize(t, win);
              } catch {}
            }
          }
        })
        .catch(() => {
          xtermFontsReadyHooked = false;
        });
    }
    return updated;
  }

  function sync(cfg, docOverride) {
    const doc = docOverride || (typeof document !== 'undefined' ? document : null);
    const targetFont = resolveTerminalFontStack(cfg);
    if (targetFont !== xtermDesiredFont) xtermGeneration += 1;
    xtermDesiredFont = targetFont;
    if (!doc) {
      if (!targetFont) stopXtermWatcher();
      return { ok: false, active: Boolean(targetFont), font: targetFont, updated: 0 };
    }
    if (targetFont) {
      ensureXtermWatcher(doc);
      const updated = syncTerminalFonts(doc, targetFont);
      return { ok: true, active: true, font: targetFont, updated };
    }
    stopXtermWatcher();
    const updated = syncTerminalFonts(doc, '');
    return { ok: true, active: false, font: '', updated };
  }

  function dispose(docOverride) {
    const doc = docOverride || (typeof document !== 'undefined' ? document : null);
    const win = doc?.defaultView || (typeof window !== 'undefined' ? window : G);
    xtermGeneration += 1;
    xtermDesiredFont = '';
    xtermFontsReadyHooked = false;
    stopXtermWatcher();
    if (doc) syncTerminalFonts(doc, '');
    else forEachTrackedXterm((t) => applyFontToTerminal(t, '', win));
    cancelAllPendingNudges(win);
    clearAllTrackedXterms();
    resetFiberCircuit();
  }

  return {
    MAX_CUSTOM_LEN,
    MAX_FAMILY_ITEMS,
    DEFAULT_CODE_FALLBACK,
    TERMINAL_FONT_PRESETS,
    sanitizeFontFamilyList,
    sanitizeFontFamilyInput,
    resolveTerminalFontStack,
    buildTerminalGlyphStackCss,
    isXtermInstance,
    findXtermInstances,
    applyFontToTerminal,
    nudgeTerminalResize,
    cancelAllPendingNudges,
    syncTerminalFonts,
    ensureXtermWatcher,
    stopXtermWatcher,
    trackXterm,
    untrackXterm,
    forEachTrackedXterm,
    getTrackedCount,
    getFiberProbeState,
    sync,
    dispose,
  };
});
