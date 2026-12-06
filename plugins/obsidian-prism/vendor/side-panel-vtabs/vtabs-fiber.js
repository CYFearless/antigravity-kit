// Obsidian Prism - Right Side Panel Vertical Tabs Read-Only Fiber/Redux/AgentState (vtabs-fiber.js)
// @host-compat: 选择器统一收口至 src/compat/host-selectors.cjs (HOST_INTERACTION_SELECTORS)
(function (G) {
  'use strict';

  const HOST_SEL = (() => {
    try {
      if (typeof require === 'function') {
        const mod = require('../../src/compat/host-selectors.cjs');
        if (mod && mod.HOST_INTERACTION_SELECTORS) return mod.HOST_INTERACTION_SELECTORS;
      }
    } catch {}
    return (G && G.__agPrismHostSelectors) || {};
  })();
  const SEL_AUX_SPLIT = HOST_SEL.auxPaneSplit || '[data-testid="aux-pane-split"]';
  const SEL_CONV_VIEW = '[data-testid="conversation-view"]';
  const SEL_TILING_FOCUSED = HOST_SEL.tilingFocusedCascade || '[data-tiling-pane][data-focused="true"] [data-cascade-id]';
  const SEL_SQ_PANEL = HOST_SEL.sideQuestionPanel || '[data-testid="side-question-panel"]';
  const SEL_SQ_CONV = HOST_SEL.sideQuestionConversation || '[data-testid="side-question-conversation"]';
  const SEL_STATUS_SPIN = (HOST_SEL.statusLoadingSpinner || '[data-testid="status-loading-spinner"], [data-testid="status-task-running"]') + ', .animate-spin';
  const SEL_CANCEL_OR_SPIN = (HOST_SEL.inputCancelButton || '[data-testid="input-cancel-button"]') + ', [data-testid="status-loading-spinner"]';
  const MAX_FIBER_VISIT_BUDGET = 2500;

  function init(ns) {
    const { REDUX_MISS_COOLDOWN_MS, safe, isFn, ga, qs, qa, isTreeVisible, isOwnNode, getTabId } = ns;
    const CASCADE_RUNNING_STR_RE = /running|canceling|busy|streaming|in_progress|loading/i;

    const isReduxStoreLike = (s) => Boolean(s && typeof s === 'object' && safe(() => isFn(s.getState)));
    // 严格只读：仅校验只读方法 getAgentStates 与 peek，绝不要求或调用 subscribe
    const isAgentStateMgr = (v) =>
      Boolean(v && typeof v === 'object' && safe(() => isFn(v.getAgentStates) && isFn(v.peek)));

    function inspectFiberHostTargets(obj, needStore, needAgentMgr) {
      let store = null;
      let agentMgr = null;
      if (!obj || typeof obj !== 'object') return { store, agentMgr };
      safe(() => {
        const mp = safe(() => obj.memoizedProps);
        const pp = safe(() => obj.pendingProps);
        const mpVal = safe(() => mp?.value);
        const ppVal = safe(() => pp?.value);
        const objVal = safe(() => obj.value);
        if (needStore) {
          const sCands = [safe(() => mpVal?.store), safe(() => ppVal?.store), safe(() => mp?.store), safe(() => pp?.store), safe(() => objVal?.store), safe(() => obj.store)];
          for (let i = 0; i < sCands.length; i++) if (isReduxStoreLike(sCands[i])) { store = sCands[i]; break; }
        }
        if (needAgentMgr) {
          const aCands = [mpVal, safe(() => mpVal?.agentStateManager), ppVal, safe(() => ppVal?.agentStateManager), safe(() => mp?.agentStateManager), safe(() => pp?.agentStateManager), objVal, safe(() => objVal?.agentStateManager), safe(() => obj.agentStateManager), obj];
          for (let i = 0; i < aCands.length; i++) if (isAgentStateMgr(aCands[i])) { agentMgr = aCands[i]; break; }
        }
      });
      return { store, agentMgr };
    }

    function findReadOnlyHostContext(doc, strip, needStore, needAgentMgr) {
      const empty = { store: null, agentMgr: null };
      if (!doc || (!needStore && !needAgentMgr)) return empty;
      return safe(() => {
        let foundStore = null;
        let foundAgentMgr = null;
        const done = () => (!needStore || Boolean(foundStore)) && (!needAgentMgr || Boolean(foundAgentMgr));
        const probe = (node) => {
          const hit = inspectFiberHostTargets(node, needStore && !foundStore, needAgentMgr && !foundAgentMgr);
          if (hit.store && !foundStore) foundStore = hit.store;
          if (hit.agentMgr && !foundAgentMgr) foundAgentMgr = hit.agentMgr;
          return done();
        };
        const seen = new WeakSet();
        const queue = [];
        let visitCount = 0;
        const enqueue = (n) => { if (visitCount + queue.length < MAX_FIBER_VISIT_BUDGET && n && typeof n === 'object' && !seen.has(n)) { seen.add(n); queue.push(n); } };
        const roots = [strip, strip?.parentElement, qs(doc, SEL_AUX_SPLIT), qs(doc, SEL_CONV_VIEW), doc.getElementById?.('root'), doc.body?.firstElementChild, doc.body];
        for (let rIdx = 0; rIdx < roots.length && visitCount < MAX_FIBER_VISIT_BUDGET; rIdx++) {
          const r = roots[rIdx];
          if (!r || typeof r !== 'object') continue;
          const keys = safe(() => Object.keys(r)) || [];
          for (let kIdx = 0; kIdx < keys.length && visitCount < MAX_FIBER_VISIT_BUDGET; kIdx++) {
            const k = keys[kIdx];
            if (k.startsWith('__reactProps$')) {
              visitCount += 1;
              if (probe(safe(() => r[k]))) return { store: foundStore, agentMgr: foundAgentMgr };
              continue;
            }
            if (!k.startsWith('__reactFiber$') && !k.startsWith('__reactContainer$')) continue;
            const val = safe(() => r[k]);
            if (!val || typeof val !== 'object') continue;
            const starts = [safe(() => val.current), safe(() => val.stateNode?.current), val];
            for (let sIdx = 0; sIdx < starts.length && visitCount < MAX_FIBER_VISIT_BUDGET; sIdx++) {
              const s0 = starts[sIdx];
              if (!s0 || typeof s0 !== 'object') continue;
              let cur = s0;
              for (let depth = 0; cur && typeof cur === 'object' && depth < 256 && visitCount < MAX_FIBER_VISIT_BUDGET && !seen.has(cur); depth++) {
                seen.add(cur);
                visitCount += 1;
                if (probe(cur)) return { store: foundStore, agentMgr: foundAgentMgr };
                if (cur === s0) { enqueue(safe(() => cur.child)); enqueue(safe(() => cur.sibling)); }
                cur = safe(() => cur.return);
              }
            }
          }
        }
        for (let qIdx = 0; qIdx < queue.length && visitCount < MAX_FIBER_VISIT_BUDGET; qIdx++) {
          const f = queue[qIdx];
          visitCount += 1;
          if (probe(f)) return { store: foundStore, agentMgr: foundAgentMgr };
          enqueue(safe(() => f.child));
          enqueue(safe(() => f.sibling));
        }
        return { store: foundStore, agentMgr: foundAgentMgr };
      }) || empty;
    }

    function findFocusedCascadeFromLayout(layoutState) {
      return safe(() => {
        if (!layoutState || typeof layoutState !== 'object') return '';
        const focusedId = layoutState.focusedPaneId;
        if (!layoutState.rootNode) return typeof focusedId === 'string' && focusedId ? focusedId : '';
        const panes = [];
        const visited = new WeakSet();
        let nodeCount = 0;
        const walk = (node, depth) => {
          if (!node || typeof node !== 'object' || depth > 32 || nodeCount >= 512 || visited.has(node)) return;
          visited.add(node);
          nodeCount += 1;
          const nodeType = safe(() => node.type);
          const kids = safe(() => node.children);
          const hasKids = Array.isArray(kids) && kids.length > 0;
          if (nodeType === 'pane' || nodeType === 'leaf' || (!hasKids && typeof safe(() => node.cascadeId) === 'string' && node.cascadeId)) {
            panes.push(node);
            return;
          }
          if (hasKids) for (let i = 0; i < kids.length && nodeCount < 512; i++) walk(kids[i], depth + 1);
        };
        walk(layoutState.rootNode, 0);
        const hit = panes.find((p) => safe(() => p.id === focusedId || p.cascadeId === focusedId)) || panes[0] || null;
        const hitCid = safe(() => hit?.cascadeId);
        if (typeof hitCid === 'string' && hitCid) return hitCid;
        return typeof focusedId === 'string' && focusedId ? focusedId : '';
      }) || '';
    }

    function resolveReadOnlyReduxContext(doc, win, strip, store) {
      const state = store ? safe(() => store.getState()) || null : null;
      let cascadeId = state ? findFocusedCascadeFromLayout(safe(() => state.multiConvoLayout)) : '';
      if (!cascadeId) {
        const pathname = String(safe(() => win?.location?.pathname || G.location?.pathname) || '');
        const m = pathname.match(/\/c\/([^/?#]+)/);
        if (m?.[1]) cascadeId = safe(() => decodeURIComponent(m[1])) || m[1];
      }
      if (!cascadeId && doc) {
        const activePane = qs(doc, SEL_TILING_FOCUSED) || qs(doc, `${SEL_CONV_VIEW}[data-cascade-id]`) || qs(doc, '[data-cascade-id]');
        cascadeId = String(ga(activePane, 'data-cascade-id') || '').trim();
      }
      const search = String(safe(() => win?.location?.search || G.location?.search) || '');
      const projectId = search ? safe(() => new URLSearchParams(search).get('project') || '') || '' : '';

      const pane = safe(() => {
        const sliceObj = state?.sidePanelV2 || state?.sidePanel || null;
        if (!sliceObj || typeof sliceObj !== 'object') return null;
        const convPanes = sliceObj.conversationPanes;
        if (cascadeId && convPanes && typeof convPanes === 'object' && convPanes[cascadeId]) return convPanes[cascadeId];
        const newConvPanes = sliceObj.newConversationPanes;
        if (projectId && newConvPanes && typeof newConvPanes === 'object' && newConvPanes[projectId]) return newConvPanes[projectId];
        if (sliceObj.homePane && (!cascadeId || !convPanes)) return sliceObj.homePane;
        if (convPanes && typeof convPanes === 'object') {
          const paneKeys = Object.keys(convPanes);
          if (paneKeys.length === 1) return convPanes[paneKeys[0]];
        }
        if (Array.isArray(sliceObj.tabs)) return sliceObj;
        return sliceObj.homePane || null;
      }) || null;

      const rawTabs = safe(() => pane?.tabs);
      return { state, cascadeId, pane, reduxTabs: Array.isArray(rawTabs) ? rawTabs : [] };
    }

    function matchReduxTab(tab, idx, visibleText, domCount, reduxTabs, claimed, tabId, closeBtn) {
      if (!reduxTabs || !reduxTabs.length) return null;
      return safe(() => {
        const isFree = (rt) => Boolean(rt && typeof rt === 'object' && (!claimed || !claimed.has(rt)));
        const claim = (rt) => { if (claimed && rt) claimed.add(rt); return rt; };
        const domId = String(tabId || getTabId(tab, closeBtn) || '').trim();
        if (domId) {
          for (let i = 0; i < reduxTabs.length; i++) {
            const rt = reduxTabs[i];
            if (!isFree(rt)) continue;
            const rid = String(safe(() => rt.id || rt.tabId) || '').trim();
            if (rid && rid === domId) return claim(rt);
          }
        }
        const normTitle = String(visibleText || '').trim().toLowerCase();
        const titleOf = (rt) => String(safe(() => rt.title || rt.label || rt.content?.title) || '').trim().toLowerCase();
        if (normTitle && domCount === reduxTabs.length && idx < reduxTabs.length) {
          const atIdx = reduxTabs[idx];
          if (isFree(atIdx) && titleOf(atIdx) === normTitle) return claim(atIdx);
        }
        if (normTitle) {
          for (let i = 0; i < reduxTabs.length; i++) {
            const rt = reduxTabs[i];
            if (isFree(rt) && titleOf(rt) === normTitle) return claim(rt);
          }
        }
        if (domCount === reduxTabs.length && idx < reduxTabs.length && isFree(reduxTabs[idx])) return claim(reduxTabs[idx]);
        return null;
      }) || null;
    }

    function classifyFromReduxTab(rt) {
      if (!rt || typeof rt !== 'object') return '';
      return safe(() => {
        const content = rt.content && typeof rt.content === 'object' ? rt.content : {};
        const cType = String(content.type || rt.type || '');
        const customKey = String(content.customView?.customPaneKey || content.customPaneKey || rt.customPaneKey || '');
        const tid = String(rt.id || rt.tabId || '');
        if (cType === 'sideQuestionView' || /^side[_-]?question/i.test(tid)) return 'btw';
        if ((cType === 'customView' && /^browser$/i.test(customKey)) || /^browser/i.test(tid) || /browser/i.test(cType)) return 'browser';
        if (/diff|review|changes/i.test(cType) || /diff|review|changes/i.test(customKey)) return 'diff';
        if (/terminal|pty|shell/i.test(cType) || /terminal|pty|shell/i.test(customKey)) return 'term';
        if (/artifact|file|editor|document|markdown|pdf|preview/i.test(cType) || /artifact|file|editor|document|markdown|pdf|preview/i.test(customKey)) return 'doc';
        if (/subagent|customView|plugin|mcp|swarm/i.test(cType) || /subagent|plugin|mcp|swarm/i.test(customKey)) return 'plugin';
        return '';
      }) || '';
    }

    function isStatusValueRunning(v) {
      if (v === 2 || v === 3 || v === 4) return true;
      if (v === 0 || v === 1 || v === null || v === undefined || v === false) return false;
      return typeof v === 'string' && CASCADE_RUNNING_STR_RE.test(v);
    }

    function isCascadeStatusRunning(st) {
      if (st === null || st === undefined) return false;
      if (typeof st === 'number' || typeof st === 'string') return isStatusValueRunning(st);
      if (typeof st !== 'object') return false;
      return Boolean(safe(() => isStatusValueRunning(st.status) || isStatusValueRunning(st.executorLoopStatus)));
    }

    function extractSideQuestionCascadeId(matchedRedux, tabId) {
      const raw = String(
        safe(() => matchedRedux?.content?.sideQuestionView?.cascadeId || matchedRedux?.sideQuestionView?.cascadeId) ||
        (tabId && tabId.startsWith('side_question__') ? tabId.slice('side_question__'.length) : '') || ''
      ).trim();
      return !raw || raw.toLowerCase() === 'draft' ? '' : raw;
    }

    function readEphemeralForkQueryData(reduxState, sqCascadeId) {
      if (!sqCascadeId || !reduxState) return null;
      return safe(() => {
        const queries = reduxState.ephemeralForkTrajectoriesApi?.queries;
        if (!queries || typeof queries !== 'object') return null;
        const direct = queries[sqCascadeId];
        if (direct && typeof direct === 'object') return direct.data ?? null;
        const keys = Object.keys(queries);
        for (let i = 0; i < keys.length && i < 64; i++) {
          const k = keys[i];
          const q = queries[k];
          if (!q || typeof q !== 'object') continue;
          const arg = q.originalArgs;
          if (arg === sqCascadeId || arg?.cascadeId === sqCascadeId || k.includes(sqCascadeId)) return q.data ?? null;
        }
        return null;
      }) || null;
    }

    function isObjRunningFlag(obj) {
      if (!obj || typeof obj !== 'object') return false;
      return Boolean(safe(() =>
        obj.running === true || obj.isRunning === true || obj.streaming === true ||
        obj.isStreaming === true || obj.inProgress === true || obj.loading === true ||
        isCascadeStatusRunning(obj)
      ));
    }

    function hasVisibleSelector(scope, sel, doc) {
      if (!scope) return false;
      const list = qa(scope, sel);
      for (let i = 0; i < list.length; i++) if (!isOwnNode(list[i]) && isTreeVisible(list[i], doc)) return true;
      return false;
    }

    function detectBtwRunning(tab, matchedReduxTab, reduxState, active, bodyEl, doc, agentMgr, sqCascadeId, subProvider) {
      if (sqCascadeId && (agentMgr || subProvider)) {
        const prov = safe(() => agentMgr?.peek?.(sqCascadeId)) || subProvider || null;
        if (isCascadeStatusRunning(safe(() => prov?.getState?.()))) return { running: true, scope: 'tab' };
      }
      if (sqCascadeId && reduxState) {
        if (isCascadeStatusRunning(readEphemeralForkQueryData(reduxState, sqCascadeId))) return { running: true, scope: 'tab' };
        const tsRunning = Boolean(safe(() => {
          const ts = reduxState.trajectorySummaries;
          if (!ts || typeof ts !== 'object') return false;
          return Boolean(ts.indexes?.active?.[sqCascadeId] || isCascadeStatusRunning(ts.summaries?.[sqCascadeId]));
        }));
        if (tsRunning) return { running: true, scope: 'tab' };
      }
      const tabReduxRunning = Boolean(safe(() => {
        if (!matchedReduxTab) return false;
        if (isObjRunningFlag(matchedReduxTab) || isObjRunningFlag(matchedReduxTab.content) || isObjRunningFlag(matchedReduxTab.content?.sideQuestionView)) return true;
        const sqId = sqCascadeId || matchedReduxTab.content?.sideQuestionView?.cascadeId || matchedReduxTab.content?.sideQuestionView?.id || matchedReduxTab.sideQuestionId || matchedReduxTab.cascadeId || matchedReduxTab.id || matchedReduxTab.tabId || '';
        if (sqId && reduxState) {
          const hit = reduxState.sideQuestion?.byId?.[sqId] || reduxState.sideQuestion?.sessions?.[sqId] || reduxState.sideQuestions?.[sqId] || reduxState.cascades?.[sqId] || null;
          if (isObjRunningFlag(hit)) return true;
        }
        return false;
      }));
      if (tabReduxRunning) return { running: true, scope: 'tab' };
      if (hasVisibleSelector(tab, SEL_STATUS_SPIN, doc)) {
        return { running: true, scope: 'tab' };
      }
      if (active) {
        if (safe(() => isObjRunningFlag(reduxState?.sideQuestion))) return { running: true, scope: 'active' };
        if (bodyEl) {
          const sqScopes = qa(bodyEl, `${SEL_SQ_CONV}, ${SEL_SQ_PANEL}`);
          for (let i = 0; i < sqScopes.length; i++) {
            if (!isTreeVisible(sqScopes[i], doc)) continue;
            if (hasVisibleSelector(sqScopes[i], SEL_CANCEL_OR_SPIN, doc)) {
              return { running: true, scope: 'active' };
            }
          }
        }
      }
      return { running: false, scope: 'none' };
    }

    function extractUnsubFn(sub) {
      if (isFn(sub?.unsubscribe)) return () => sub.unsubscribe();
      if (isFn(sub?.dispose)) return () => sub.dispose();
      return isFn(sub) ? sub : null;
    }

    function createHostSubscriptionManager(ctx) {
      let cachedReduxStore = null;
      let cachedAgentMgr = null;
      let lastStoreMissAt = 0;
      let lastAgentMissAt = 0;
      const btwAgentSubs = new Map();
      let syncingSubs = false;
      let agentDidChangeUnsupported = false;
      let throttleTimer = null;
      let throttleIsRaf = false;
      let lastSyncAt = 0;
      const THROTTLE_MIN_MS = 16;

      function cancelThrottle() {
        if (throttleTimer === null) return;
        const id = throttleTimer;
        const wasRaf = throttleIsRaf;
        throttleTimer = null;
        throttleIsRaf = false;
        const win = ctx.win || ctx.doc?.defaultView || G;
        if (wasRaf && isFn(win?.cancelAnimationFrame)) safe(() => win.cancelAnimationFrame(id));
        else if (isFn(win?.clearTimeout)) safe(() => win.clearTimeout(id));
        else safe(() => clearTimeout(id));
      }

      function scheduleThrottledSync() {
        if (!ctx.isActive() || throttleTimer !== null) return;
        const win = ctx.win || ctx.doc?.defaultView || G;
        const now = Date.now();
        const raf = isFn(win?.requestAnimationFrame) ? (fn) => win.requestAnimationFrame(fn) : null;
        const fire = () => {
          throttleTimer = null;
          throttleIsRaf = false;
          if (!ctx.isActive()) return;
          lastSyncAt = Date.now();
          ctx.scheduleSync();
        };
        if (raf && now - lastSyncAt >= THROTTLE_MIN_MS) {
          throttleIsRaf = true;
          throttleTimer = safe(() => raf(fire)) ?? null;
          if (throttleTimer !== null) return;
          throttleIsRaf = false;
        }
        const waitMs = Math.max(0, THROTTLE_MIN_MS - (now - lastSyncAt));
        const st = isFn(win?.setTimeout) ? (fn, ms) => win.setTimeout(fn, ms) : setTimeout;
        throttleTimer = safe(() => st(fire, waitMs || 0)) ?? null;
      }

      function invalidate() {
        cachedReduxStore = null; cachedAgentMgr = null;
        lastStoreMissAt = 0; lastAgentMissAt = 0;
        agentDidChangeUnsupported = false;
      }

      function getCachedHostContext(strip) {
        if (cachedReduxStore && !isReduxStoreLike(cachedReduxStore)) cachedReduxStore = null;
        if (cachedAgentMgr && !isAgentStateMgr(cachedAgentMgr)) cachedAgentMgr = null;
        const now = Date.now();
        const wantStore = !cachedReduxStore && !(lastStoreMissAt > 0 && now - lastStoreMissAt < REDUX_MISS_COOLDOWN_MS);
        const wantAgent = !cachedAgentMgr && !(lastAgentMissAt > 0 && now - lastAgentMissAt < REDUX_MISS_COOLDOWN_MS);
        if (wantStore || wantAgent) {
          const found = findReadOnlyHostContext(ctx.doc, strip, wantStore, wantAgent);
          if (wantStore) { if (found.store) { cachedReduxStore = found.store; lastStoreMissAt = 0; } else lastStoreMissAt = now; }
          if (wantAgent) { if (found.agentMgr) { cachedAgentMgr = found.agentMgr; lastAgentMissAt = 0; } else lastAgentMissAt = now; }
        }
        return { store: cachedReduxStore, agentMgr: cachedAgentMgr };
      }

      function disposeEntry(entry) {
        if (!entry) return;
        const d = entry.dispose;
        entry.dispose = null;
        if (d) safe(d);
      }

      function teardownAll() {
        cancelThrottle();
        for (const entry of btwAgentSubs.values()) disposeEntry(entry);
        btwAgentSubs.clear();
      }

      function attachProviderDidChange(entry, prov) {
        if (!entry || !prov || !isFn(prov.onDidChange) || entry.dispose || agentDidChangeUnsupported) return;
        let ret = null;
        try {
          ret = prov.onDidChange(() => {
            if (syncingSubs || !ctx.isActive()) return;
            scheduleThrottledSync();
          });
        } catch {
          agentDidChangeUnsupported = true;
          return;
        }
        const disp = extractUnsubFn(ret);
        if (!disp) {
          // 返回值既非函数亦无 .unsubscribe/.dispose：立即置位硬熔断锁并退回纯 DOM 模式
          agentDidChangeUnsupported = true;
          return;
        }
        entry.dispose = disp;
      }

      function syncBtwLiveSubscriptions(agentMgr, _reduxStore, _reduxState, activeBtwSqIds) {
        const prevSyncing = syncingSubs;
        syncingSubs = true;
        try {
          for (const [sqId, entry] of Array.from(btwAgentSubs.entries())) {
            if (!activeBtwSqIds || !activeBtwSqIds.has(sqId) || !agentMgr || agentDidChangeUnsupported) {
              disposeEntry(entry);
              btwAgentSubs.delete(sqId);
            }
          }
          // 严守宪章 §四-1 红线：绝不主动订阅宿主内部状态，仅通过只读 peek() 观察已有 provider
          if (agentMgr && !agentDidChangeUnsupported && activeBtwSqIds && activeBtwSqIds.size > 0) {
            for (const sqId of activeBtwSqIds) {
              const prov = safe(() => agentMgr.peek?.(sqId)) || null;
              let entry = btwAgentSubs.get(sqId) || null;
              if (!prov) {
                if (entry) { disposeEntry(entry); btwAgentSubs.delete(sqId); }
                continue;
              }
              if (entry && entry.provider && entry.provider !== prov) {
                disposeEntry(entry);
                btwAgentSubs.delete(sqId);
                entry = null;
              }
              if (!entry) { entry = { provider: prov, dispose: null }; btwAgentSubs.set(sqId, entry); }
              else entry.provider = prov;
              attachProviderDidChange(entry, prov);
            }
          }
        } finally { syncingSubs = prevSyncing; }
      }

      return {
        invalidate, getCachedHostContext,
        getBtwSubProvider: (sqId) => (sqId ? btwAgentSubs.get(sqId)?.provider || null : null),
        syncBtwLiveSubscriptions,
        hasActiveSubscriptions: () => btwAgentSubs.size > 0,
        isSubscriptionCircuitBroken: () => ({ agentDidChangeUnsupported, reduxSubUnsupported: false }),
        teardownAll,
      };
    }

    Object.assign(ns, {
      isReduxStoreLike, isAgentStateMgr, inspectFiberHostTargets, findReadOnlyHostContext,
      findFocusedCascadeFromLayout, resolveReadOnlyReduxContext, matchReduxTab,
      classifyFromReduxTab, isStatusValueRunning, isCascadeStatusRunning,
      extractSideQuestionCascadeId, readEphemeralForkQueryData, isObjRunningFlag,
      hasVisibleSelector, detectBtwRunning, createHostSubscriptionManager,
    });
  }

  if (typeof __vtabsInit === 'function') __vtabsInit(init);
  else if (typeof module === 'object' && module && module.exports) module.exports = init;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
