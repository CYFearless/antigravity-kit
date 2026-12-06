// Obsidian Prism — Channel 7 v4 Spatial Layout Geometry & Dynamic Sidebar Plaque Avoidance Module
// Accurate Home vs Conversation detection, seatW < 920 narrow threshold, Overview avoidance,
// and dynamic [data-testid="sidebar-split"]>div:first-child right edge (--ag-prism-wp-plaque-left) calculation.

(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function createDefaultLayoutMetrics() {
    return {
      scene: 'conv',
      narrow: false,
      seatLeft: 257,
      seatTop: 70,
      seatWidth: 1331,
      seatHeight: 920,
      colLeft: 114,
      colRight: 882,
      colWidth: 768,
      apRight: true,
      apL: 906,
      apT: 18,
      apR: 1313,
      apB: 902,
      apW: 407,
      apH: 884,
      apSide: true,
      sbApT: 798,
      sbApB: 906,
      sbApH: 108,
      plaqueLeft: 272,
    };
  }

  function getSplitChildDivs(doc, splitTestId) {
    const split = doc && doc.querySelector ? doc.querySelector(`[data-testid="${splitTestId}"]`) : null;
    if (!split || !split.children) return { split: null, first: null, last: null };
    const divs = [];
    for (let i = 0; i < split.children.length; i++) {
      const ch = split.children[i];
      if (ch && String(ch.tagName || '').toUpperCase() === 'DIV') divs.push(ch);
    }
    return {
      split,
      first: divs.length > 0 ? divs[0] : null,
      last: divs.length > 1 ? divs[divs.length - 1] : null,
    };
  }

  const METRIC_DIFF_KEYS = [
    'scene',
    'narrow',
    'seatWidth',
    'colLeft',
    'colRight',
    'colWidth',
    'apRight',
    'apSide',
    'apL',
    'apT',
    'apR',
    'apB',
    'apW',
    'apH',
    'sbApT',
    'sbApB',
    'sbApH',
    'plaqueLeft',
  ];

  function haveLayoutMetricsChanged(prev, next) {
    if (!prev || !next) return true;
    for (let i = 0; i < METRIC_DIFF_KEYS.length; i++) {
      const k = METRIC_DIFF_KEYS[i];
      const a = prev[k];
      const b = next[k];
      if (a !== b && !(Number.isNaN(a) && Number.isNaN(b))) return true;
    }
    return false;
  }

  function measureLayoutMetrics(doc, win, observerCtx) {
    if (!doc) return createDefaultLayoutMetrics();
    const vw = Math.max(320, Number(win && win.innerWidth) || 1440);
    const vh = Math.max(320, Number(win && win.innerHeight) || 900);
    const q = (sel) => (doc.querySelector ? doc.querySelector(sel) : null);

    // Phase 1 (DOM Read Batch): query target nodes & batch getBoundingClientRect() once per element before any updates
    const auxSplit = getSplitChildDivs(doc, 'aux-pane-split');
    const sbSplit = getSplitChildDivs(doc, 'sidebar-split');
    const convSeat = q('[data-ag-cs-conv-seat="1"]');
    const convView = q('[data-testid="conversation-view"]');
    const convScroll = q('[data-testid="autoscroll-viewport"]');
    const convInput = q('[data-testid="agent-input-box"]');
    const homeMarkerEl = q('.agy-home') || q('[data-ag-cs-home-studio]') || q('[data-testid="home-greeting"]');
    const sidePanelEl = q('[data-side-panel-body]');
    const auxTargetEl = auxSplit.last || sidePanelEl;
    const sbFirstEl = sbSplit.first;
    const sbFallbackEl = sbFirstEl ? null : (q('.agy-shell aside.bg-sidebar') || q('aside'));
    const sbEl = sbFirstEl || sbFallbackEl;
    const colEl = q('[data-testid="autoscroll-viewport"] > div.mx-auto.w-full') || convInput;
    const ovEl = q('[data-testid="overview-panel-host-sibling"]') || q('[data-ag-cs-overview-shell="1"]');
    const homeModeAttr = doc.documentElement?.getAttribute?.('data-ag-prism-mode') === 'home';
    const sidebarCollapsed = doc.documentElement?.getAttribute?.('data-ag-cs-sidebar-collapsed') === '1';

    const rectCache = new Map();
    const readRect = (el) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      if (rectCache.has(el)) return rectCache.get(el);
      let res = null;
      try {
        const r = el.getBoundingClientRect();
        if (r && Number.isFinite(r.width) && Number.isFinite(r.height)) res = r;
      } catch {}
      rectCache.set(el, res);
      return res;
    };

    const convRect = readRect(convSeat);
    const auxFirstRect = readRect(auxSplit.first);
    const convViewRect = convView && !convView.hidden && convView.style?.display !== 'none' ? readRect(convView) : null;
    const convScrollRect = convScroll && !convScroll.hidden && convScroll.style?.display !== 'none' ? readRect(convScroll) : null;
    const convInputRect = convInput && !convInput.hidden && convInput.style?.display !== 'none' ? readRect(convInput) : null;
    const homeMarkerRect = homeMarkerEl && !homeMarkerEl.hidden && homeMarkerEl.style?.display !== 'none' ? readRect(homeMarkerEl) : null;
    const auxTargetRect = readRect(auxTargetEl);
    const sbFirstRect = readRect(sbFirstEl);
    const sbRect = sbFirstRect || readRect(sbFallbackEl);
    const colRect = readRect(colEl);
    const ovRect = readRect(ovEl);

    const isVisibleWithRect = (el, r) => {
      if (!el || el.hidden || el.style?.display === 'none') return false;
      return !r || (r.width > 40 && r.height > 40);
    };

    // Phase 2 (Pure Geometry Computation)
    const pathname = String((win && win.location && win.location.pathname) || '');
    const isConvRoute = /^\/c\//.test(pathname);
    const hasConvView = Boolean(
      isConvRoute ||
        isVisibleWithRect(convSeat, convRect) ||
        isVisibleWithRect(convView, convViewRect) ||
        isVisibleWithRect(convScroll, convScrollRect) ||
        isVisibleWithRect(convInput, convInputRect)
    );
    let scene = 'conv';
    if (!hasConvView && (isVisibleWithRect(homeMarkerEl, homeMarkerRect) || homeModeAttr)) {
      scene = 'home';
    }

    const auxRightOpen = Boolean(
      auxTargetRect &&
        auxTargetRect.width > 40 &&
        Number.isFinite(auxTargetRect.left) &&
        auxTargetRect.left < vw - 20
    );

    let plaqueLeft = sidebarCollapsed ? 68 : 272;
    if (sbRect && Number.isFinite(sbRect.right) && sbRect.width > 0 && sbRect.right > 0 && sbRect.right < vw * 0.65) {
      plaqueLeft = Math.round(clampNum(sbRect.right + 16, 20, Math.max(68, vw - 316), sidebarCollapsed ? 68 : 272));
    } else if (sbRect && sbRect.width === 0) {
      plaqueLeft = sidebarCollapsed ? 68 : 20;
    }

    const fallbackSeatLeft = sbRect && sbRect.right > 0 && sbRect.right < vw * 0.65 ? sbRect.right : (sidebarCollapsed ? 52 : 257);
    const seatBox = convRect && convRect.width > 200 ? convRect : (auxFirstRect && auxFirstRect.width > 200 ? auxFirstRect : null);
    const seatL = seatBox ? seatBox.left : fallbackSeatLeft;
    const seatT = convRect && convRect.height > 200 ? convRect.top : 70;
    const seatW = seatBox
      ? seatBox.width
      : Math.max(320, vw - fallbackSeatLeft - (auxRightOpen && auxTargetRect ? auxTargetRect.width : 0));
    const seatH = convRect && convRect.height > 200 ? convRect.height : Math.max(320, vh - 70);
    const narrow = seatW < 920;

    let colLeft = Math.max(24, Math.min(140, (seatW - 768) * 0.22));
    let colWidth = Math.min(768, Math.max(320, seatW - 48));
    if (colRect && colRect.width >= 300 && colRect.width <= seatW) {
      colLeft = clampNum(colRect.left - seatL, 0, Math.max(0, seatW - colRect.width), colLeft);
      colWidth = colRect.width;
    }
    const colRight = Math.min(seatW, colLeft + colWidth);

    const apL = Math.round(colRight + 24);
    const apR = Math.round(seatW - 18);
    let apT = 18;
    if (ovRect && ovRect.width > 40 && ovRect.height > 40 && ovRect.right > seatL + colRight - 40) {
      apT = Math.max(18, Math.round(ovRect.bottom - seatT + 16));
    }
    const apB = Math.round(seatH - 18);
    const apW = Math.max(0, apR - apL);
    const apH = Math.max(0, apB - apT);
    const apRight = !narrow && apW >= 140 && apH >= 160;

    const sbW = sbRect && sbRect.width > 40 ? sbRect.width : (sidebarCollapsed ? 52 : 256);
    const sbH = sbRect && sbRect.height > 200 ? sbRect.height : Math.max(320, vh - 30);
    const sbApH = Math.round(clampNum(sbH * 0.13, 88, 132, 108));
    const sbApB = Math.round(sbH - 14);
    const sbApT = Math.max(120, sbApB - sbApH);
    const apSide = !sidebarCollapsed && sbW >= 160 && sbH >= 380;

    // Phase 3 (Observer Sync after all DOM reads complete)
    if (observerCtx && observerCtx.resizeObserver && observerCtx.observedResizeNodes && observerCtx.enabled) {
      const ro = observerCtx.resizeObserver;
      const set = observerCtx.observedResizeNodes;
      const wantNodes = [doc.body, auxSplit.first, auxSplit.last, convSeat, sidePanelEl, ovEl, sbEl].filter(Boolean);
      for (const oldNode of [...set]) {
        if (!oldNode.isConnected) {
          try { ro.unobserve?.(oldNode); } catch {}
          set.delete(oldNode);
        }
      }
      for (const n of wantNodes) {
        if (!set.has(n)) {
          try {
            ro.observe(n);
            set.add(n);
          } catch {}
        }
      }
    }

    const metrics = {
      scene,
      narrow,
      seatLeft: seatL,
      seatTop: seatT,
      seatWidth: seatW,
      seatHeight: seatH,
      colLeft,
      colRight,
      colWidth,
      apRight,
      apL,
      apT,
      apR,
      apB,
      apW,
      apH,
      apSide,
      sbApT,
      sbApB,
      sbApH,
      plaqueLeft,
    };
    if (observerCtx && observerCtx.prevMetrics) {
      Object.defineProperty(metrics, '_changed', {
        value: haveLayoutMetricsChanged(observerCtx.prevMetrics, metrics),
        enumerable: false,
        configurable: true,
      });
    }
    return metrics;
  }

  const exported = {
    createDefaultLayoutMetrics,
    getSplitChildDivs,
    haveLayoutMetricsChanged,
    measureLayoutMetrics,
  };

  G.__agPrismWpOpticsLayout = exported;
  if (typeof window !== 'undefined') {
    window.__agPrismWpOpticsLayout = exported;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
