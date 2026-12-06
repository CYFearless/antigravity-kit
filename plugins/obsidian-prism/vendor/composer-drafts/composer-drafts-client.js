// Obsidian Prism -- Ch25 Composer Draft Persistence Client
// 纯文本草稿跨重启保存：多框隔离、冻结快照防串台、取消发送保护、多行保留与零焦点劫持、失败重试与零泄漏销毁。
(function (root) {
  'use strict';
  var G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  var BINDING_NAME = '__agPrismComposerDraftsRpc';
  var RPC_TIMEOUT_MS = 6000;
  var DEBOUNCE_MS = 250;
  var MAX_CLIENT_TEXT = 32768;
  var SCOPE_RE = /^[A-Za-z0-9._:@+%\/-]{1,256}$/;
  var ZERO = '\u200B';

  // @host-compat composerEditor
  var ROOT_SEL = '[id="antigravity.agentSidePanelInputBox"],[data-testid="agent-input-box"]';
  var ED_SEL = '[data-lexical-editor="true"],[contenteditable="true"],textarea';
  var PANE_SEL = '[data-testid="conversation-view"],.conversation-view,.agy-conversation,[data-testid="chat-panel"],[data-tiling-pane]';
  var EXCL_SEL = '[data-side-panel-focus-scope="true"],[data-testid="side-question-panel"],[data-testid="subagent-tab-conversation"],[role="dialog"],[aria-modal="true"],[data-testid="ag-prism-dock-host"],[data-ag-owned="1"]';
  var SEND_SEL = '[data-testid="input-send-button"],[data-testid="send-button"],button[aria-label*="Send" i],button[type="submit"]';
  var CASCADE_SEL = '[data-cascade-id]';
  var PROJECT_ATTRS = ['data-project-id', 'data-workspace-id'];
  var BLOCK_TAGS = { P: 1, DIV: 1, LI: 1, BLOCKQUOTE: 1, PRE: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1 };

  var isFn = function (v) { return typeof v === 'function'; };
  var isStr = function (v) { return typeof v === 'string'; };
  var T = function (fn, ms) { try { return typeof setTimeout === 'function' ? setTimeout(fn, ms) : 0; } catch { return 0; } };
  var CT = function (id) { try { if (id) clearTimeout(id); } catch {} };
  var isExcluded = function (el) { return Boolean(el && el.closest && el.closest(EXCL_SEL)); };
  var ga = function (el, k) { return String((el && el.getAttribute && el.getAttribute(k)) || '').trim(); };

  function isVisible(el) {
    if (!el || el.hidden === true || el.isConnected === false) return false;
    var st = el.style;
    if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return false;
    return !el.closest || !el.closest('[hidden],.hidden');
  }

  function extractBlockPlainText(rootNode) {
    var out = '';
    var walk = function (node) {
      if (!node) return;
      if (node.nodeType === 3) {
        out += String(node.textContent || node.nodeValue || '');
        return;
      }
      var tag = String(node.tagName || '').toUpperCase();
      if (tag === 'BR') {
        out += '\n';
        return;
      }
      var kids = node.childNodes;
      if (!kids || !kids.length) return;
      for (var i = 0; i < kids.length; i++) {
        var child = kids[i];
        var cTag = String((child && child.tagName) || '').toUpperCase();
        var isBlk = Boolean(child && child.nodeType !== 3 && BLOCK_TAGS[cTag]);
        if (isBlk && out.length > 0 && out.charAt(out.length - 1) !== '\n') out += '\n';
        walk(child);
        if (isBlk && i + 1 < kids.length && out.charAt(out.length - 1) !== '\n') out += '\n';
      }
    };
    walk(rootNode);
    return out;
  }

  function readEditorPlainText(ed) {
    if (!ed) return '';
    if (isStr(ed.value)) return ed.value.replace(/\r\n?/g, '\n');
    if (isStr(ed.innerText)) return ed.innerText.replace(/\r\n?/g, '\n');
    if (isStr(ed.__lexicalTextContent)) return ed.__lexicalTextContent.replace(/\r\n?/g, '\n');
    if (ed.childNodes && ed.childNodes.length) {
      var walked = extractBlockPlainText(ed);
      if (walked || ed.childNodes.length > 0) return walked.replace(/\r\n?/g, '\n');
    }
    return String(ed.textContent || '').replace(/\r\n?/g, '\n');
  }

  function stripForSave(text) {
    var s = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
    if (s.length > MAX_CLIENT_TEXT) s = s.slice(0, MAX_CLIENT_TEXT);
    return s;
  }

  function isEmptyText(text) {
    return String(text || '').split(ZERO).join('').trim() === '';
  }

  function sanitizeScopeId(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s.length > 256 || /[\u0000\r\n]/.test(s) || !SCOPE_RE.test(s)) return '';
    return s;
  }

  function safeLocation(win, doc) {
    var loc = (win && win.location) || (doc && doc.location) || null;
    if (!loc) return null;
    return { pathname: String(loc.pathname || ''), hash: String(loc.hash || ''), search: String(loc.search || '') };
  }

  function parseQuery(raw) {
    try {
      var s = String(raw || '');
      if (!s) return null;
      if (s.charAt(0) === '#') s = s.slice(1);
      var idx = s.indexOf('?');
      if (idx >= 0) s = s.slice(idx + 1);
      if (!s) return null;
      return typeof URLSearchParams === 'function' ? new URLSearchParams(s) : null;
    } catch { return null; }
  }

  function pickLocalAttr(el, rootEl, attr) {
    var v = ga(el, attr) || ga(el && el.closest && el.closest('[' + attr + ']'), attr) ||
      ga(rootEl, attr) || ga(rootEl && rootEl.closest && rootEl.closest('[' + attr + ']'), attr);
    if (v) return v;
    var pane = (el && el.closest && el.closest(PANE_SEL)) || (rootEl && rootEl.closest && rootEl.closest(PANE_SEL)) || null;
    if (!pane || isExcluded(pane)) return '';
    var pv = ga(pane, attr);
    if (pv) return pv;
    if (isFn(pane.querySelectorAll)) {
      var list = pane.querySelectorAll('[' + attr + ']');
      var uniq = '';
      for (var i = 0; i < list.length; i++) {
        if (isExcluded(list[i])) continue;
        var cur = ga(list[i], attr);
        if (!cur) continue;
        if (!uniq) uniq = cur;
        else if (uniq !== cur) return '';
      }
      return uniq;
    }
    return '';
  }

  function resolveDraftScopeKey(doc, win, rootEl, edEl, totalCount) {
    var count = typeof totalCount === 'number' ? totalCount : 1;
    var localCascade = pickLocalAttr(edEl, rootEl, 'data-cascade-id');
    if (localCascade) {
      var cidLocal = sanitizeScopeId(localCascade);
      if (cidLocal) return 'c:' + cidLocal;
    }
    for (var pIdx = 0; pIdx < PROJECT_ATTRS.length; pIdx++) {
      var localProj = pickLocalAttr(edEl, rootEl, PROJECT_ATTRS[pIdx]);
      if (localProj) {
        var pidLocal = sanitizeScopeId(localProj);
        if (pidLocal) return 'home:' + pidLocal;
      }
    }
    if (count !== 1) return '';

    var loc = safeLocation(win, doc);
    if (loc) {
      var m = /\/c\/([a-zA-Z0-9_-]+)/.exec(loc.pathname + loc.hash);
      if (m) {
        var cidUrl = sanitizeScopeId(m[1]);
        if (cidUrl) return 'c:' + cidUrl;
      }
    }
    if (doc && isFn(doc.querySelectorAll)) {
      var allCids = doc.querySelectorAll(CASCADE_SEL);
      var docCid = '';
      for (var i = 0; i < allCids.length; i++) {
        if (isExcluded(allCids[i])) continue;
        var val = ga(allCids[i], 'data-cascade-id');
        if (!val) continue;
        if (!docCid) docCid = val;
        else if (docCid !== val) { docCid = ''; break; }
      }
      if (docCid) {
        var cidDoc = sanitizeScopeId(docCid);
        if (cidDoc) return 'c:' + cidDoc;
      }
    }
    var project = '';
    if (loc) {
      for (var qi = 0; qi < 2; qi++) {
        var q = parseQuery(qi === 0 ? loc.search : loc.hash);
        if (q) {
          project = q.get('project') || q.get('workspace') || q.get('folder') || '';
          if (project) break;
        }
      }
    }
    if (!project && doc && isFn(doc.querySelector)) {
      for (var j = 0; j < PROJECT_ATTRS.length; j++) {
        var host = doc.querySelector('[' + PROJECT_ATTRS[j] + ']');
        if (host && !isExcluded(host)) {
          project = ga(host, PROJECT_ATTRS[j]);
          if (project) break;
        }
      }
    }
    if (project) {
      var pid = sanitizeScopeId(project);
      if (pid) return 'home:' + pid;
    }
    return '';
  }

  function findComposers(doc) {
    var out = [], seen = new Set();
    if (!doc || !isFn(doc.querySelectorAll)) return out;
    var roots = doc.querySelectorAll(ROOT_SEL);
    for (var i = 0; i < roots.length; i++) {
      var rootEl = roots[i];
      if (!rootEl || isExcluded(rootEl)) continue;
      var eds = rootEl.querySelectorAll(ED_SEL);
      for (var k = 0; k < eds.length; k++) {
        var ed = eds[k];
        if (ed && !seen.has(ed) && !isExcluded(ed) && (isVisible(ed) || ed === doc.activeElement)) {
          seen.add(ed);
          out.push({ rootEl: rootEl, editor: ed });
        }
      }
    }
    return out;
  }

  function findComposer(doc) {
    var list = findComposers(doc);
    return list.length ? list[0] : null;
  }

  function writeMultilineDom(doc, ed, text) {
    while (ed.firstChild) ed.removeChild(ed.firstChild);
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var p = doc.createElement('p');
      if (lines[i] === '') p.appendChild(doc.createElement('br'));
      else p.appendChild(doc.createTextNode(lines[i]));
      ed.appendChild(p);
    }
  }

  function writeEditorPlainText(win, doc, ed, text) {
    if (!ed || !isStr(text)) return false;
    try {
      if (isStr(ed.value)) {
        ed.value = text;
        try { ed.selectionStart = ed.selectionEnd = text.length; } catch {}
        var Ev = (win && win.Event) || (typeof Event !== 'undefined' ? Event : null);
        if (isFn(Ev) && isFn(ed.dispatchEvent)) ed.dispatchEvent(new Ev('input', { bubbles: true }));
        return true;
      }
      var prevActive = doc.activeElement || null;
      var otherFocused = Boolean(prevActive && prevActive !== ed && prevActive !== doc.body && prevActive !== doc.documentElement);
      var ok = false;
      if (!otherFocused) {
        try {
          if (isFn(doc.execCommand) && isFn(doc.createRange) && isFn(doc.getSelection)) {
            if (prevActive !== ed && isFn(ed.focus)) {
              try { ed.focus({ preventScroll: true }); } catch { try { ed.focus(); } catch {} }
            }
            var sel = doc.getSelection();
            if (sel && isFn(sel.removeAllRanges) && isFn(sel.addRange)) {
              var r = doc.createRange();
              r.selectNodeContents(ed);
              sel.removeAllRanges();
              sel.addRange(r);
              if (doc.execCommand('insertText', false, text)) ok = true;
            }
            if (prevActive !== ed && doc.activeElement === ed) {
              if (prevActive && isFn(prevActive.focus)) {
                try { prevActive.focus({ preventScroll: true }); } catch { try { prevActive.focus(); } catch {} }
              } else if (isFn(ed.blur)) {
                try { ed.blur(); } catch {}
              }
            }
          }
        } catch {}
      }
      if (!ok) {
        if (text.indexOf('\n') >= 0 && isFn(doc.createElement) && isFn(doc.createTextNode) && isFn(ed.appendChild) && isFn(ed.removeChild)) {
          writeMultilineDom(doc, ed, text);
        } else {
          ed.textContent = text;
        }
        if ('__lexicalTextContent' in ed) { try { ed.__lexicalTextContent = text; } catch {} }
        var IEv = (win && win.InputEvent) || (win && win.Event) || (typeof InputEvent !== 'undefined' ? InputEvent : typeof Event !== 'undefined' ? Event : null);
        if (isFn(IEv) && isFn(ed.dispatchEvent)) ed.dispatchEvent(new IEv('input', { bubbles: true, data: text, inputType: 'insertReplacementText' }));
      }
      return true;
    } catch { return false; }
  }

  function createBridge(win) {
    var seq = 0, disposed = false, pending = new Map();
    var resolve = function (id, res) {
      var e = pending.get(Number(id));
      if (!e) return false;
      pending.delete(Number(id));
      CT(e.timer);
      e.resolve(res);
      return true;
    };
    var call = function (action, payload, timeoutMs) {
      if (disposed) return Promise.resolve({ ok: false, error: 'bridge_disposed' });
      var fn = (win && isFn(win[BINDING_NAME])) ? win[BINDING_NAME] : (typeof G[BINDING_NAME] === 'function' ? G[BINDING_NAME] : null);
      if (!isFn(fn)) return Promise.resolve({ ok: false, error: 'bridge_offline' });
      var id = ++seq, ms = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : RPC_TIMEOUT_MS;
      return new Promise(function (resFn) {
        var timer = T(function () { pending.delete(id); resFn({ ok: false, error: 'rpc_timeout' }); }, ms);
        if (timer && timer.unref) timer.unref();
        pending.set(id, { resolve: resFn, timer: timer });
        try { fn(JSON.stringify({ id: id, action: action, payload: payload || {} })); }
        catch (err) { CT(timer); pending.delete(id); resFn({ ok: false, error: 'rpc_throw', message: String((err && err.message) || err) }); }
      });
    };
    var clearPending = function (reason) {
      pending.forEach(function (e) { CT(e.timer); try { e.resolve({ ok: false, error: reason || 'cancelled' }); } catch {} });
      pending.clear();
    };
    return { call: call, resolve: resolve, clearPending: clearPending, dispose: function () { disposed = true; clearPending('bridge_disposed'); }, isDisposed: function () { return disposed; } };
  }

  function createRuntime(env) {
    var opts = env && typeof env === 'object' ? env : {};
    var win = opts.window || opts.win || G;
    var doc = opts.document || opts.doc || (win && win.document) || null;
    if (!doc) return null;

    var nowMs = isFn(opts.now) ? opts.now : function () { return Date.now(); };
    var ownedBridge = (!opts.bridge && !isFn(opts.call)) ? createBridge(win) : null;
    if (ownedBridge) {
      [win, G].forEach(function (tg) {
        if (!tg) return;
        try { tg.__agPrismComposerDraftsBridge = ownedBridge; } catch {}
        try { tg.__agPrismComposerDraftsResolve = ownedBridge.resolve; } catch {}
      });
    }
    var callBridge = function (action, payload, ms) {
      if (isFn(opts.bridge && opts.bridge.call)) return Promise.resolve(opts.bridge.call(action, payload, ms));
      if (isFn(opts.call)) return Promise.resolve(opts.call(action, payload, ms));
      return ownedBridge.call(action, payload, ms);
    };

    var destroyed = false, active = false;
    var instances = new Map();
    var globalCleanups = [], mo = null, domBusUnsub = null, routeTimer = 0, patchedHistory = null, nextBindGen = 1, routeEpoch = 0, lastRouteUrl = '';
    function readRouteUrl() {
      var loc = safeLocation(win, doc);
      return loc ? (loc.pathname + loc.search + loc.hash) : '';
    }
    function syncUrlEpoch() {
      var curUrl = readRouteUrl();
      if (curUrl !== lastRouteUrl) {
        lastRouteUrl = curUrl;
        routeEpoch += 1;
        return true;
      }
      return false;
    }

    var cfgOn = function (c) { return Boolean(c && (c.composerDrafts === 'on' || c.composerDrafts === true)); };
    function track(bucket, el, type, handler, capture) {
      if (!el || !isFn(el.addEventListener)) return;
      el.addEventListener(type, handler, Boolean(capture));
      bucket.push(function () { try { el.removeEventListener(type, handler, Boolean(capture)); } catch {} });
    }
    function flushCleanups(bucket) {
      while (bucket.length) { try { bucket.pop()(); } catch {} }
    }

    function commitSnapshot(inst, snap) {
      if (!snap || !snap.scopeKey || snap.consumed || destroyed) return;
      if (!snap.empty && snap.text === inst.lastConfirmedText && !inst.dirty) return;
      if (snap.empty && inst.lastConfirmedText === '' && !inst.dirty) return;
      snap.consumed = true;
      var action = snap.empty ? 'drafts-delete' : 'drafts-upsert';
      var payload = snap.empty ? { scopeKey: snap.scopeKey } : { scopeKey: snap.scopeKey, text: snap.text, updatedAt: snap.updatedAt || nowMs() };
      Promise.resolve(callBridge(action, payload)).then(function (res) {
        if (res && res.ok !== false) {
          inst.lastConfirmedText = snap.empty ? '' : snap.text;
          if (inst.dirtySnapshot === snap) inst.dirty = false;
        } else {
          snap.consumed = false;
          if (!inst.dirtySnapshot || inst.dirtySnapshot === snap) {
            inst.dirty = true;
            inst.dirtySnapshot = snap;
          }
        }
      }).catch(function () {
        snap.consumed = false;
        if (!inst.dirtySnapshot || inst.dirtySnapshot === snap) {
          inst.dirty = true;
          inst.dirtySnapshot = snap;
        }
      });
    }

    function flushInstance(inst) {
      if (!inst) return;
      CT(inst.debounceTimer);
      inst.debounceTimer = 0;
      if (!inst.dirty || !inst.dirtySnapshot || inst.dirtySnapshot.scopeKey !== inst.boundScopeKey) return;
      commitSnapshot(inst, inst.dirtySnapshot);
    }

    function getLiveScope(inst) {
      if (!inst || !inst.editor) return null;
      return resolveDraftScopeKey(doc, win, inst.rootEl, inst.editor, instances.size || 1);
    }

    function ensureFreshBinding(inst) {
      if (!inst || destroyed || !active) return null;
      var curLive = getLiveScope(inst);
      if (curLive && curLive !== inst.boundScopeKey) {
        refreshTargets();
        return instances.get(inst.editor) || null;
      }
      return inst;
    }

    function scheduleInstanceSave(inst) {
      inst = ensureFreshBinding(inst);
      if (destroyed || !active || !inst || inst.disposed || inst.isApplying) return;
      var text = stripForSave(readEditorPlainText(inst.editor));
      var snap = { scopeKey: inst.boundScopeKey, text: text, empty: isEmptyText(text), updatedAt: nowMs(), consumed: false };
      inst.dirty = true;
      inst.dirtySnapshot = snap;
      CT(inst.debounceTimer);
      inst.debounceTimer = T(function () {
        inst.debounceTimer = 0;
        commitSnapshot(inst, snap);
      }, DEBOUNCE_MS);
    }

    function verifySubmitCleared(inst, expectedScope, expectedGen) {
      if (destroyed || !active || !inst || inst.disposed) return;
      if (inst.boundScopeKey !== expectedScope || (expectedGen && inst.bindGen !== expectedGen)) return;
      var curLive = getLiveScope(inst);
      if (curLive && curLive !== expectedScope) { refreshTargets(); return; }
      if (!isEmptyText(readEditorPlainText(inst.editor))) return;
      CT(inst.debounceTimer);
      inst.debounceTimer = 0;
      var snap = { scopeKey: expectedScope, text: '', empty: true, updatedAt: nowMs(), consumed: false };
      inst.dirty = true;
      inst.dirtySnapshot = snap;
      commitSnapshot(inst, snap);
    }

    function onSubmitIntent(inst, ev) {
      if (!ev || ev.defaultPrevented || !inst || inst.disposed) return;
      if (ev.type === 'keydown') {
        if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229) return;
        if (ev.target && ev.target !== inst.editor && !(inst.editor.contains && inst.editor.contains(ev.target))) return;
      }
      inst = ensureFreshBinding(inst);
      if (!inst || inst.disposed) return;
      var expectedScope = inst.boundScopeKey;
      var expectedGen = inst.bindGen;
      CT(inst.submitTimer);
      Promise.resolve().then(function () { verifySubmitCleared(inst, expectedScope, expectedGen); });
      inst.submitTimer = T(function () {
        inst.submitTimer = 0;
        verifySubmitCleared(inst, expectedScope, expectedGen);
      }, 30);
    }

    function loadInstanceDraft(inst) {
      if (!inst || !inst.boundScopeKey || destroyed || !active || inst.disposed) return;
      if (inst.loadState === 'loading') return;
      var reqScope = inst.boundScopeKey;
      var reqGen = inst.bindGen;
      var reqEpoch = routeEpoch;
      inst.loadState = 'loading';
      Promise.resolve(callBridge('drafts-load', { scopeKey: reqScope })).then(function (res) {
        if (destroyed || !active || inst.disposed || inst.bindGen !== reqGen) return;
        var curLive = getLiveScope(inst);
        if (routeEpoch !== reqEpoch || (curLive && curLive !== reqScope)) {
          inst.loadState = 'idle';
          refreshTargets();
          return;
        }
        if (!res || res.ok === false) { inst.loadState = 'failed'; return; }
        inst.loadState = 'loaded';
        var text = isStr(res.text) ? res.text : '';
        if (!text || inst.boundScopeKey !== reqScope || inst.dirty || inst.isApplying) return;
        if (!isEmptyText(readEditorPlainText(inst.editor))) return;
        inst.lastConfirmedText = text;
        inst.isApplying = true;
        try { writeEditorPlainText(win, doc, inst.editor, text); } catch {} finally { inst.isApplying = false; }
      }).catch(function () {
        if (!inst.disposed && inst.bindGen === reqGen) inst.loadState = 'failed';
      });
    }

    function unbindInstance(inst, flush) {
      if (!inst) return;
      if (flush) flushInstance(inst);
      inst.disposed = true;
      CT(inst.debounceTimer);
      CT(inst.submitTimer);
      inst.debounceTimer = 0;
      inst.submitTimer = 0;
      flushCleanups(inst.cleanups);
      instances.delete(inst.editor);
    }

    function mountInstance(rootEl, ed, scopeKey) {
      var inst = {
        rootEl: rootEl,
        editor: ed,
        boundScopeKey: scopeKey,
        bindGen: nextBindGen++,
        loadState: 'idle',
        dirty: false,
        dirtySnapshot: null,
        lastConfirmedText: '',
        debounceTimer: 0,
        submitTimer: 0,
        isApplying: false,
        disposed: false,
        cleanups: [],
      };
      var onInput = function () { if (!inst.isApplying) scheduleInstanceSave(inst); };
      track(inst.cleanups, ed, 'input', onInput);
      track(inst.cleanups, ed, 'compositionend', onInput);
      track(inst.cleanups, ed, 'paste', onInput);
      track(inst.cleanups, ed, 'cut', onInput);
      track(inst.cleanups, ed, 'blur', function () { flushInstance(inst); });
      track(inst.cleanups, ed, 'keydown', function (ev) { onSubmitIntent(inst, ev); });
      if (rootEl) {
        track(inst.cleanups, rootEl, 'click', function (ev) {
          var t = ev && ev.target;
          if (t && t.closest && t.closest(SEND_SEL)) onSubmitIntent(inst, ev);
        }, true);
        track(inst.cleanups, rootEl, 'submit', function (ev) { onSubmitIntent(inst, ev); }, true);
      }
      instances.set(ed, inst);
      loadInstanceDraft(inst);
      return inst;
    }

    function refreshTargets() {
      if (destroyed || !active) return;
      syncUrlEpoch();
      var pairs = findComposers(doc);
      var nextMap = new Map();
      for (var i = 0; i < pairs.length; i++) {
        var sk = resolveDraftScopeKey(doc, win, pairs[i].rootEl, pairs[i].editor, pairs.length);
        if (sk) nextMap.set(pairs[i].editor, { rootEl: pairs[i].rootEl, scopeKey: sk });
      }
      var scopeChanged = false;
      instances.forEach(function (inst, ed) {
        var next = nextMap.get(ed);
        if (!next || next.scopeKey !== inst.boundScopeKey || ed.isConnected === false) {
          if (next && next.scopeKey !== inst.boundScopeKey) scopeChanged = true;
          unbindInstance(inst, true);
        } else {
          inst.rootEl = next.rootEl;
        }
      });
      if (scopeChanged) routeEpoch += 1;
      nextMap.forEach(function (info, ed) {
        var existing = instances.get(ed);
        if (!existing) {
          mountInstance(info.rootEl, ed, info.scopeKey);
        } else if (existing.boundScopeKey && existing.loadState === 'idle' && !existing.dirty && !existing.isApplying && isEmptyText(readEditorPlainText(ed))) {
          loadInstanceDraft(existing);
        }
      });
    }

    function flushAllDirty() {
      instances.forEach(function (inst) { flushInstance(inst); });
    }

    function onVisibility() {
      try { if (doc.visibilityState === 'hidden' || doc.hidden === true) flushAllDirty(); } catch {}
    }

    function scheduleDomRefresh() {
      CT(routeTimer);
      routeTimer = T(function () {
        routeTimer = 0;
        if (!destroyed && active) refreshTargets();
      }, 30);
    }

    function onRouteChange() {
      syncUrlEpoch();
      scheduleDomRefresh();
    }

    function patchHistory() {
      if (patchedHistory) return;
      var H = (win && win.history) || null;
      if (!H) return;
      var orig = { pushState: H.pushState, replaceState: H.replaceState };
      var wrapped = {};
      var rec = { history: H, orig: orig, wrapped: wrapped, active: true };
      ['pushState', 'replaceState'].forEach(function (name) {
        var fn = H[name];
        if (!isFn(fn)) return;
        var w = function () {
          var r = fn.apply(H, arguments);
          if (rec.active && !destroyed && active) onRouteChange();
          return r;
        };
        try {
          H[name] = w;
          if (H[name] === w) wrapped[name] = w;
        } catch {}
      });
      patchedHistory = rec;
    }

    function restoreHistory() {
      try {
        if (patchedHistory && patchedHistory.history) {
          patchedHistory.active = false;
          var H = patchedHistory.history;
          if (patchedHistory.wrapped.pushState && H.pushState === patchedHistory.wrapped.pushState) {
            H.pushState = patchedHistory.orig.pushState;
          }
          if (patchedHistory.wrapped.replaceState && H.replaceState === patchedHistory.wrapped.replaceState) {
            H.replaceState = patchedHistory.orig.replaceState;
          }
        }
      } catch {}
      patchedHistory = null;
    }

    function subscribeDom() {
      if (destroyed || domBusUnsub) return;
      var bus = (win && (win.__agPrismDomBus || win.__agDomBus)) || G.__agPrismDomBus || null;
      if (bus && isFn(bus.subscribe)) {
        try {
          domBusUnsub = bus.subscribe('composer-drafts-dom', function () { scheduleDomRefresh(); }, {
            doc: doc, win: win, priority: 'low', throttleMs: 120, ignoreEditor: true,
            observeOptions: { childList: true, subtree: true },
          });
          return;
        } catch { domBusUnsub = null; }
      }
      var MO = (win && win.MutationObserver) || G.MutationObserver || null;
      if (!MO) return;
      try {
        mo = new MO(function () { scheduleDomRefresh(); });
        mo.observe((doc.documentElement || doc.body), { childList: true, subtree: true });
        domBusUnsub = function () { try { mo && mo.disconnect(); } catch {}; mo = null; };
      } catch { mo = null; }
    }

    function retryPendingLoad() {
      if (destroyed || !active) return 0;
      refreshTargets();
      var retried = 0;
      instances.forEach(function (inst) {
        if (inst.boundScopeKey && (inst.loadState === 'idle' || inst.loadState === 'failed') && !inst.dirty && isEmptyText(readEditorPlainText(inst.editor))) {
          retried += 1;
          loadInstanceDraft(inst);
        }
      });
      return retried;
    }

    function start() {
      active = true;
      lastRouteUrl = readRouteUrl();
      track(globalCleanups, win, 'pagehide', flushAllDirty);
      track(globalCleanups, win, 'beforeunload', flushAllDirty);
      track(globalCleanups, doc, 'visibilitychange', onVisibility);
      track(globalCleanups, win, 'popstate', onRouteChange);
      track(globalCleanups, win, 'hashchange', onRouteChange);
      subscribeDom();
      patchHistory();
      refreshTargets();
    }

    function stop() {
      active = false;
      instances.forEach(function (inst) { unbindInstance(inst, true); });
      flushCleanups(globalCleanups);
      if (domBusUnsub) { try { domBusUnsub(); } catch {} domBusUnsub = null; }
      if (mo) { try { mo.disconnect(); } catch {} mo = null; }
      CT(routeTimer);
      routeTimer = 0;
      restoreHistory();
    }

    function sync(nextCfg) {
      if (destroyed) return getStatus();
      var cfg = nextCfg || opts.config || null;
      if (cfg && !cfgOn(cfg)) { stop(); return getStatus(); }
      if (!active) start();
      else retryPendingLoad();
      return getStatus();
    }

    function getStatus() { return { status: destroyed ? 'destroyed' : (active ? 'active' : 'idle') }; }
    function getDebugState() {
      var keys = [];
      instances.forEach(function (inst) { keys.push(inst.boundScopeKey); });
      return { destroyed: destroyed, status: getStatus().status, active: active, scopeKey: keys[0] || '', scopeKeys: keys, hasTarget: instances.size > 0, instanceCount: instances.size };
    }

    function destroy() {
      if (destroyed) return;
      stop();
      destroyed = true;
      if (ownedBridge) ownedBridge.dispose();
    }

    if ((opts.config && cfgOn(opts.config)) || opts.enabled) start();

    return {
      sync: sync,
      destroy: destroy,
      retryPendingLoad: retryPendingLoad,
      getStatus: getStatus,
      getDebugState: getDebugState,
      refreshTarget: function () { if (!destroyed && active) refreshTargets(); return getDebugState(); },
      __prismCodeHash: '',
    };
  }

  createRuntime.mountComposerDrafts = createRuntime;
  G.__agPrismComposerDraftsFactory = createRuntime;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismComposerDraftsFactory = createRuntime;
  if (typeof module === 'object' && module.exports) {
    module.exports = {
      createRuntime: createRuntime,
      resolveDraftScopeKey: resolveDraftScopeKey,
      readEditorPlainText: readEditorPlainText,
      writeEditorPlainText: writeEditorPlainText,
      findComposer: findComposer,
      findComposers: findComposers,
      isEmptyText: isEmptyText,
      sanitizeScopeId: sanitizeScopeId,
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
