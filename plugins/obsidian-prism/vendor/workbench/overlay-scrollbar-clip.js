// Floating Overlay Scrollbar Viewport Clip Guard (vendor/workbench/overlay-scrollbar-clip.js)
((root) => {
  'use strict';
  if (!root) return;

  const ATTR_CLIP = 'data-ag-sb-clip';
  const OVERLAY_BAR_TESTID = 'overlay-scrollbar';
  const TESTID_ATTR = 'data-testid';
  const byTestId = (id) => `[${TESTID_ATTR}="${id}"]`;
  /* @host-compat host-selectors.cjs#autoscrollViewport */
  const VIEWPORT_SEL = byTestId('autoscroll-viewport');
  const HIT_SKIP_SEL = `${byTestId(OVERLAY_BAR_TESTID)},.ag-cs-crab,.ag-cs-prism-rim-cv`;
  const POPUP_BAR_SEL = '[role="dialog"],.agy-overlay,[data-ag-cs-overview-shell="1"],.ag-cs-nav-outline-popover,' +
    ['overview-panel', 'side-question-panel', 'model-selector-panel', 'agent-input-box', 'running-items-panel', 'bottom-terminal-panel']
      .map(byTestId).join(',');
  const BAR_ATTR_FILTER = ['style', TESTID_ATTR, 'class'];
  const SCROLL_EVT_OPTS = { capture: true, passive: true };
  const RESIZE_EVT_OPTS = { passive: true };

  const isFn = (value) => typeof value === 'function';
  const safeCall = (fn) => { try { return fn(); } catch {} };
  const getAttr = (el, name) => el?.getAttribute?.(name) ?? null;
  const getRect = (el) => el?.getBoundingClientRect?.();
  const closestMatch = (el, selector) => safeCall(() => el?.closest?.(selector) || null) || null;
  const isFixedBar = (el) => !!(el?.nodeType === 1 && getAttr(el, TESTID_ATTR) === OVERLAY_BAR_TESTID && el.classList?.contains?.('fixed'));
  const isScrollbarNode = (node) => getAttr(node, TESTID_ATTR) === OVERLAY_BAR_TESTID || !!node?.hasAttribute?.(ATTR_CLIP);
  const hasBoxSize = (rect) => !!(rect && rect.width > 0 && rect.height > 0);
  const toggleListener = (target, attach, eventName, handler, options) => (
    safeCall(() => target?.[attach ? 'addEventListener' : 'removeEventListener']?.(eventName, handler, options))
  );
  const appliedClips = new WeakMap();
  const clearClip = (bar) => {
    const hadAttr = Boolean(bar?.hasAttribute?.(ATTR_CLIP));
    const hadClip = appliedClips.has(bar);
    if (!hadAttr && !hadClip) return false;
    appliedClips.delete(bar);
    if (bar?.style && bar.style.clipPath) bar.style.clipPath = '';
    if (hadAttr) bar.removeAttribute?.(ATTR_CLIP);
    return true;
  };
  const cleanupAll = (doc) => {
    const nodes = safeCall(() => [...doc.querySelectorAll(`[${ATTR_CLIP}]`)]) || doc?.body?.children || [];
    for (const el of nodes) clearClip(el);
  };
  const isNear = (posA, posB) => Math.abs(posA - posB) <= 18;
  const overlapMid = (aStart, bStart, aEnd, bEnd) => (Math.max(aStart, bStart) + Math.min(aEnd, bEnd)) / 2;

  const rectsOverlapForBar = (barRect, vpRect, isHorizontal) => {
    if (!hasBoxSize(vpRect) || barRect.top >= vpRect.bottom || barRect.bottom <= vpRect.top) return false;
    const midX = barRect.left + barRect.width / 2;
    return isHorizontal ? barRect.right > vpRect.left && barRect.left < vpRect.right : midX >= vpRect.left && midX <= vpRect.right;
  };
  const hitsViewportAtProbe = (doc, bar, barRect, viewport, vpRect, isHorizontal) => {
    const probeX = isHorizontal ? overlapMid(barRect.left, vpRect.left, barRect.right, vpRect.right) : Math.max(vpRect.left + 2, barRect.left - 6);
    const probeY = isHorizontal ? Math.max(vpRect.top + 2, barRect.top - 6) : overlapMid(barRect.top, vpRect.top, barRect.bottom, vpRect.bottom);
    const stack = safeCall(() => doc.elementsFromPoint(probeX, probeY));
    if (!Array.isArray(stack)) return true;
    for (const hit of stack) {
      if (hit?.nodeType === 1 && hit !== bar && !closestMatch(hit, HIT_SKIP_SEL)) {
        return !closestMatch(hit, POPUP_BAR_SEL) && (viewport === hit || !!viewport.contains?.(hit));
      }
    }
    return false;
  };
  const matchRecentViewport = (lastScroll, nowFn, barRect, isHorizontal) => {
    if (!lastScroll || nowFn() - lastScroll.ts >= 350 || lastScroll.el?.isConnected === false || lastScroll.vp?.isConnected === false) return null;
    const scrollRect = getRect(lastScroll.el);
    if (!scrollRect) return null;
    const aligned = isHorizontal
      ? isNear(barRect.bottom, scrollRect.bottom) && isNear(barRect.left, scrollRect.left)
      : isNear(barRect.right, scrollRect.right) && isNear(barRect.top, scrollRect.top);
    return aligned ? lastScroll.vp : null;
  };
  const computeClipPath = (barRect, vpRect) => {
    const top = Math.max(0, Math.ceil(vpRect.top - barRect.top));
    const bottom = Math.max(0, Math.ceil(barRect.bottom - vpRect.bottom));
    const left = Math.max(0, Math.ceil(vpRect.left - barRect.left));
    const right = Math.max(0, Math.ceil(barRect.right - vpRect.right));
    if (!(top || bottom || left || right)) return '';
    if (top + bottom >= barRect.height || left + right >= barRect.width) return 'inset(100% 0 0 0)';
    return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
  };

  function createOverlayScrollbarClipGuard(opts = {}) {
    const doc = opts.doc || root.document || null;
    const win = opts.win || doc?.defaultView || root.window || root;
    const nowFn = isFn(opts.now) ? opts.now : Date.now;
    const scrollTarget = isFn(doc?.addEventListener) ? doc : win;
    const ownerByBar = new WeakMap();
    const observedBars = new WeakSet();

    let destroyed = false;
    let rafId = 0;
    let fallbackObserver = null;
    let attrObserver = null;
    let unsubscribeBus = null;
    let usingDomBus = false;
    let bodyObserved = false;
    let lastScroll = null;
    let clippedCount = 0;
    let trackedCount = 0;

    const getStats = () => ({ clippedScrollbars: clippedCount, trackedBars: trackedCount, usingDomBus, destroyed });
    const cancelPendingFrame = () => {
      if (!rafId) return;
      safeCall(() => (win?.cancelAnimationFrame || root.cancelAnimationFrame)?.(rafId));
      rafId = 0;
    };
    const watchBarAttributes = (bar) => {
      if (destroyed || !bar || bar.isConnected === false || observedBars.has(bar)) return;
      let observer = fallbackObserver;
      if (usingDomBus) {
        if (!attrObserver) {
          const MutationObserverCtor = win?.MutationObserver || root.MutationObserver;
          if (!isFn(MutationObserverCtor)) return;
          safeCall(() => { attrObserver = new MutationObserverCtor(onMutations); });
        }
        observer = attrObserver;
      }
      if (!observer) return;
      observedBars.add(bar);
      safeCall(() => observer.observe(bar, { attributes: true, attributeFilter: BAR_ATTR_FILTER }));
    };
    const observeBody = () => {
      if (fallbackObserver && !bodyObserved && doc?.body) {
        bodyObserved = true;
        safeCall(() => fallbackObserver.observe(doc.body, { childList: true }));
      }
    };
    const findOwnerViewport = (bar, barRect, viewports) => {
      const cached = ownerByBar.get(bar);
      if (cached !== undefined && (!cached || cached.isConnected !== false)) return cached;
      const isHorizontal = getAttr(bar, 'data-orientation') === 'horizontal';
      let owner = matchRecentViewport(lastScroll, nowFn, barRect, isHorizontal);
      if (!owner) {
        for (const vp of viewports) {
          const vpRect = getRect(vp);
          if (rectsOverlapForBar(barRect, vpRect, isHorizontal) && hitsViewportAtProbe(doc, bar, barRect, vp, vpRect, isHorizontal)) {
            owner = vp;
            break;
          }
        }
      }
      if (owner) ownerByBar.set(bar, owner);
      return owner;
    };
    const drainSelfAttrRecords = (bar) => {
      for (const observer of [attrObserver, fallbackObserver]) {
        if (!observer || !isFn(observer.takeRecords)) continue;
        const queued = safeCall(() => observer.takeRecords());
        if (!Array.isArray(queued) || queued.length === 0) continue;
        const external = [];
        for (const rec of queued) {
          const isSelf = rec && rec.type === 'attributes' && rec.target === bar && (rec.attributeName === 'style' || rec.attributeName === ATTR_CLIP);
          if (!isSelf) external.push(rec);
        }
        if (external.length > 0) onMutations(external);
      }
    };

    const clearBarClip = (bar) => {
      if (clearClip(bar)) drainSelfAttrRecords(bar);
    };

    const sync = () => {
      cancelPendingFrame();
      if (destroyed || !doc) return getStats();
      observeBody();
      const bars = [];
      for (const child of doc.body?.children || []) {
        if (isFixedBar(child)) bars.push(child);
        else clearBarClip(child);
      }
      trackedCount = bars.length;
      clippedCount = 0;
      if (!trackedCount) return getStats();
      const viewports = (safeCall(() => [...doc.querySelectorAll(VIEWPORT_SEL)]) || []).filter((vp) => !closestMatch(vp, POPUP_BAR_SEL));
      let clipped = 0;
      for (const bar of bars) {
        watchBarAttributes(bar);
        const barRect = getRect(bar);
        const vpRect = hasBoxSize(barRect) && viewports.length ? getRect(findOwnerViewport(bar, barRect, viewports)) : null;
        const clipPath = hasBoxSize(vpRect) ? computeClipPath(barRect, vpRect) : '';
        if (clipPath) {
          const prevClip = appliedClips.get(bar);
          const hasAttr = getAttr(bar, ATTR_CLIP) === '1';
          const hasInlineClip = Boolean(bar.style && bar.style.clipPath);
          if (!hasAttr || prevClip !== clipPath || !hasInlineClip) {
            if (bar.style) bar.style.clipPath = clipPath;
            if (!hasAttr) bar.setAttribute?.(ATTR_CLIP, '1');
            appliedClips.set(bar, clipPath);
            drainSelfAttrRecords(bar);
          }
          clipped += 1;
        } else {
          clearBarClip(bar);
        }
      }
      clippedCount = clipped;
      return getStats();
    };
    const scheduleSync = () => {
      if (destroyed || rafId) return;
      const raf = win?.requestAnimationFrame || root.requestAnimationFrame;
      if (!isFn(raf)) return sync();
      let ranSync = false;
      const id = raf(() => { ranSync = true; rafId = 0; if (!destroyed) sync(); });
      rafId = ranSync ? 0 : id;
    };
    const onScroll = (event) => {
      if (destroyed) return;
      const target = event?.target;
      const vp = target?.nodeType === 1 && !closestMatch(target, POPUP_BAR_SEL) ? closestMatch(target, VIEWPORT_SEL) : null;
      if (vp && vp !== target && !closestMatch(vp, POPUP_BAR_SEL)) lastScroll = { el: target, vp, ts: nowFn() };
      scheduleSync();
    };
    const onResize = () => { if (!destroyed) scheduleSync(); };
    const hasScrollbarNode = (nodes) => {
      for (const node of nodes || []) if (isScrollbarNode(node)) return true;
      return false;
    };
    const filterMutation = (record) => {
      const body = doc?.body;
      const target = record?.target;
      if (!body || !target) return false;
      if (record.type === 'attributes') return (target.parentNode === body || target.parentElement === body) && isScrollbarNode(target);
      if (record.type === 'childList') return target === body && (hasScrollbarNode(record.addedNodes) || hasScrollbarNode(record.removedNodes));
      return false;
    };
    const onMutations = (records) => {
      if (destroyed || !records) return;
      let hasRelevant = false;
      for (const record of records) {
        if (!filterMutation(record)) continue;
        hasRelevant = true;
        if (record.type === 'childList') {
          for (const node of record.addedNodes || []) if (isScrollbarNode(node)) watchBarAttributes(node);
        }
      }
      if (hasRelevant) scheduleSync();
    };
    const bindEvents = (attach) => {
      toggleListener(scrollTarget, attach, 'scroll', onScroll, SCROLL_EVT_OPTS);
      toggleListener(win, attach, 'resize', onResize, RESIZE_EVT_OPTS);
    };
    const destroy = () => {
      if (destroyed) return;
      destroyed = true;
      cancelPendingFrame();
      if (unsubscribeBus) safeCall(unsubscribeBus);
      if (attrObserver) safeCall(() => attrObserver.disconnect());
      if (fallbackObserver) safeCall(() => fallbackObserver.disconnect());
      unsubscribeBus = attrObserver = fallbackObserver = lastScroll = null;
      bindEvents(false);
      cleanupAll(doc);
      clippedCount = trackedCount = 0;
      if (api.__activeGuard === guard) api.__activeGuard = null;
    };

    const bus = opts.useDomBus !== false && (opts.domBus || win?.__agPrismDomBus || root.__agPrismDomBus);
    if (isFn(bus?.subscribe)) {
      safeCall(() => {
        unsubscribeBus = bus.subscribe('overlay-scrollbar-clip', onMutations, {
          doc, win, priority: 'high', filter: filterMutation, observeOptions: { childList: true, subtree: true },
        });
        usingDomBus = true;
      });
    }
    if (!usingDomBus) {
      const MutationObserverCtor = win?.MutationObserver || root.MutationObserver;
      if (isFn(MutationObserverCtor)) {
        safeCall(() => { fallbackObserver = new MutationObserverCtor(onMutations); observeBody(); });
      }
    }
    bindEvents(true);
    const guard = { sync, getStats, destroy };
    return guard;
  }

  const wrapHostEnhancer = (mod) => {
    const origCreate = mod?.createHostEnhancerController;
    if (!isFn(origCreate) || origCreate.__sbW) return;
    const wrappedCreate = function (opts) {
      const controller = origCreate.call(this, opts);
      if (!controller || typeof controller !== 'object') return controller;
      let guard;
      safeCall(() => { api.__activeGuard?.destroy(); guard = api.__activeGuard = createOverlayScrollbarClipGuard(opts); });
      const { sync: origSync, destroy: origDestroy, getDebugState: origGetDebugState } = controller;
      controller.sync = (...args) => { const res = origSync?.apply(controller, args); safeCall(() => guard?.sync()); return res; };
      controller.destroy = (...args) => { safeCall(() => guard?.destroy()); guard = null; return origDestroy?.apply(controller, args); };
      controller.getDebugState = () => ({ ...origGetDebugState?.call(controller), clippedScrollbars: guard ? guard.getStats().clippedScrollbars : 0 });
      return controller;
    };
    wrappedCreate.__sbW = 1;
    mod.createHostEnhancerController = wrappedCreate;
  };

  const api = { ATTR_CLIP, POPUP_BAR_SEL, isFixedBar, createOverlayScrollbarClipGuard, c: cleanupAll, w: wrapHostEnhancer, __activeGuard: null };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.__agPrismScrollbarClip = api;
  if (root.window && root.window !== root) root.window.__agPrismScrollbarClip = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
