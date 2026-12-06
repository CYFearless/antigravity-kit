// Obsidian Prism — Ch23 Prompt Enhancer Preview Panel & Styles
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const NO_TR_KEYS = ['translate:no', 'data-no-translate:true', 'data-ag-localization-skip:true', 'data-agy-no-translate:true', 'data-antigravity-zh-skip:1', 'data-ag-no-i18n:', 'data-ag-owned:1', 'data-ag-prism-pe-owned:1'];
  const ENHANCER_CSS = [
    '.ag-pe-ctl,.ag-pe-c,.ag-pe-bg{--b1:var(--ag-cs-border-1,rgba(128,128,128,.28));--b2:var(--ag-cs-border-2,rgba(128,128,128,.46));--pbg:var(--ag-cs-pill-bg,rgba(128,128,128,.08));--hv:var(--secondary,rgba(128,128,128,.16))}',
    '.ag-pe-ctl,.ag-pe-c{display:inline-flex;align-items:center;gap:6px;margin-left:6px;vertical-align:middle;z-index:4}.ag-pe-ctl.is-float,.ag-pe-c.is-f{position:absolute;right:10px;bottom:8px;margin-left:0}',
    '.ag-pe-btn,.ag-pe-rst,.ag-pe-act,.ag-pe-b,.ag-pe-r{display:inline-flex;align-items:center;gap:5px;border-radius:7px;border:1px solid var(--b1);background:var(--pbg);color:var(--foreground,inherit);font:500 12px/1 inherit;cursor:pointer;transition:background-color 140ms ease,border-color 140ms ease,opacity 140ms ease}',
    '.ag-pe-btn,.ag-pe-rst,.ag-pe-b,.ag-pe-r{height:26px;padding:0 9px}.ag-pe-act{height:30px;padding:0 12px;border-radius:8px;font-size:12.5px}',
    '.ag-pe-btn:hover,.ag-pe-rst:hover,.ag-pe-act:hover,.ag-pe-b:hover,.ag-pe-r:hover{border-color:var(--b2);background:var(--hv)}.ag-pe-act.is-pri{border-color:rgba(99,102,241,.55);background:rgba(99,102,241,.24)}.ag-pe-btn[data-loading="1"],.ag-pe-b[data-loading="1"]{opacity:.86}',
    '.ag-pe-rst[hidden],.ag-pe-st[hidden],.ag-pe-ntc[hidden],.ag-pe-r[hidden],.ag-pe-s[hidden]{display:none!important}',
    '.ag-pe-st,.ag-pe-s{max-width:260px;font-size:11.5px;line-height:1.3;color:var(--muted-foreground,rgba(128,128,128,.9));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ag-pe-st[data-tone="warn"],.ag-pe-s[data-tone="warn"]{color:#e5a00d}.ag-pe-st[data-tone="error"],.ag-pe-s[data-tone="error"]{color:#ef4444}.ag-pe-st[data-tone="ok"],.ag-pe-s[data-tone="ok"]{color:#22c55e}',
    '.ag-pe-bg{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(8,10,16,.48);backdrop-filter:blur(10px)}',
    '.ag-pe-dlg{width:min(680px,92vw);max-height:82vh;display:flex;flex-direction:column;border-radius:14px;border:1px solid var(--b2);background:var(--background,#14161c);color:var(--foreground,#f2f4f8);box-shadow:0 18px 48px rgba(0,0,0,.42);overflow:hidden}',
    '.ag-pe-hd,.ag-pe-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px}.ag-pe-hd{border-bottom:1px solid var(--b1)}.ag-pe-ft{flex-wrap:wrap;border-top:1px solid var(--b1)}.ag-pe-ttl{margin:0;font-size:14px;font-weight:600}',
    '.ag-pe-cls{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer}.ag-pe-cls:hover{background:var(--hv)}',
    '.ag-pe-ntc{margin:10px 16px 0;padding:8px 10px;border-radius:8px;border:1px solid rgba(229,160,13,.42);background:rgba(229,160,13,.12);font-size:12px;line-height:1.45}',
    '.ag-pe-tabs{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px 0}.ag-pe-tgrp,.ag-pe-acts{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '.ag-pe-tab{padding:5px 10px;border-radius:7px;border:1px solid var(--b1);background:transparent;color:inherit;font-size:12px;font-weight:500;cursor:pointer}.ag-pe-tab[aria-selected="true"]{background:var(--hv);border-color:var(--b2)}',
    '.ag-pe-meta{font-size:11.5px;color:var(--muted-foreground,rgba(128,128,128,.88))}.ag-pe-bd{padding:12px 16px;overflow:auto;flex:1 1 auto}',
    '.ag-pe-pre,.ag-pe-ed{width:100%;min-height:160px;max-height:46vh;margin:0;padding:12px;box-sizing:border-box;border-radius:10px;border:1px solid var(--b1);background:var(--pbg);color:inherit;font:400 13px/1.55 inherit;white-space:pre-wrap;word-break:break-word;overflow:auto;resize:vertical}',
    'html[data-ag-cs-perf-mode="performance"] .ag-pe-bg,html[data-ag-cs-motion="off"] .ag-pe-bg{backdrop-filter:none!important}',
    'html[data-ag-cs-motion="off"] .ag-pe-btn,html[data-ag-cs-motion="off"] .ag-pe-rst,html[data-ag-cs-motion="off"] .ag-pe-act,html[data-ag-cs-motion="off"] .ag-pe-b,html[data-ag-cs-motion="off"] .ag-pe-r{transition:none!important}',
  ].join('\n');

  const T = (fn) => { try { return fn(); } catch {} };
  const isFn = (v) => typeof v === 'function';
  const isStr = (v) => typeof v === 'string';

  function sanitizeEnhancedText(raw) {
    if (!isStr(raw)) return '';
    let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```$/.exec(text);
    if (m && !m[1].includes('\n```')) text = m[1].trim();
    return text;
  }

  function setHidden(el, hide) {
    if (!el) return;
    el.hidden = Boolean(hide);
    hide ? el.setAttribute?.('hidden', '') : el.removeAttribute?.('hidden');
  }

  function markOwned(el) {
    if (isFn(el?.setAttribute)) {
      for (let i = 0; i < NO_TR_KEYS.length; i++) {
        const idx = NO_TR_KEYS[i].indexOf(':');
        el.setAttribute(NO_TR_KEYS[i].slice(0, idx), NO_TR_KEYS[i].slice(idx + 1));
      }
    }
    return el;
  }

  function mkEl(doc, tag, cls, attrs, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'type' && tag === 'button') n.type = v;
        else n.setAttribute(k, v);
      }
    }
    if (isStr(text)) n.textContent = text;
    return n;
  }

  function createSvgIcon(doc, kind) {
    if (!isFn(doc?.createElementNS)) return null;
    return T(() => {
      const svg = doc.createElementNS(SVG_NS, 'svg');
      const a = { viewBox: '0 0 16 16', width: '13', height: '13', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
      for (const [k, v] of Object.entries(a)) svg.setAttribute(k, v);
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', kind === 'restore' ? 'M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6.5M3.5 6.5L6 4M3.5 6.5L6 9' : kind === 'close' ? 'M4 4l8 8M12 4l-8 8' : 'M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z');
      svg.appendChild(p);
      return svg;
    }) || null;
  }

  function createPanel(ctx) {
    const {
      doc, win, entry, data, getLabels, getPanelState, setPanelState,
      isDestroyed, closePanel, trackListener, panelCleanups,
      applyEnhancedToEntry, triggerEnhancement,
    } = ctx;
    closePanel();
    if (isDestroyed() || !ctx.isEnabled() || (!doc.body && !doc.documentElement)) return null;
    const l = getLabels();
    const st = { entry, original: String(data.original || ''), enhanced: String(data.enhanced || ''), tab: 'enhanced', editing: false, notice: String(data.notice || ''), copyTimer: null, backdropEl: null };

    const backdrop = markOwned(mkEl(doc, 'div', 'ag-pe-bg', { 'data-testid': 'prism-prompt-enhancer-panel-backdrop' }));
    const panel = markOwned(mkEl(doc, 'div', 'ag-pe-dlg', { role: 'dialog', 'aria-modal': 'true', 'data-testid': 'prism-prompt-enhancer-panel' }));
    const head = mkEl(doc, 'div', 'ag-pe-hd'), titleEl = mkEl(doc, 'h3', 'ag-pe-ttl', null, l.panelTitle);
    const closeBtn = mkEl(doc, 'button', 'ag-pe-cls', { type: 'button', 'data-testid': 'prism-prompt-enhancer-close', 'aria-label': l.close, title: l.close });
    const closeIcon = createSvgIcon(doc, 'close');
    closeIcon ? closeBtn.appendChild(closeIcon) : (closeBtn.textContent = 'x');
    head.appendChild(titleEl); head.appendChild(closeBtn);

    const noticeEl = mkEl(doc, 'div', 'ag-pe-ntc', { 'data-testid': 'prism-prompt-enhancer-notice' }, st.notice);
    setHidden(noticeEl, !st.notice);

    const tabsRow = mkEl(doc, 'div', 'ag-pe-tabs'), tabGroup = mkEl(doc, 'div', 'ag-pe-tgrp', { role: 'tablist' }), metaEl = mkEl(doc, 'span', 'ag-pe-meta');
    const tabEnh = mkEl(doc, 'button', 'ag-pe-tab', { type: 'button', role: 'tab', 'data-testid': 'prism-prompt-enhancer-tab-enhanced' }, l.tabEnhanced);
    const tabOrig = mkEl(doc, 'button', 'ag-pe-tab', { type: 'button', role: 'tab', 'data-testid': 'prism-prompt-enhancer-tab-original' }, l.tabOriginal);
    tabGroup.appendChild(tabEnh); tabGroup.appendChild(tabOrig); tabsRow.appendChild(tabGroup); tabsRow.appendChild(metaEl);

    const body = mkEl(doc, 'div', 'ag-pe-bd');
    const preEl = mkEl(doc, 'pre', 'ag-pe-pre', { 'data-testid': 'prism-prompt-enhancer-content' });
    const editEl = mkEl(doc, 'textarea', 'ag-pe-ed', { 'data-testid': 'prism-prompt-enhancer-edit-input' });
    setHidden(editEl, true); body.appendChild(preEl); body.appendChild(editEl);

    const foot = mkEl(doc, 'div', 'ag-pe-ft'), leftActs = mkEl(doc, 'div', 'ag-pe-acts'), rightActs = mkEl(doc, 'div', 'ag-pe-acts'), btns = {};
    for (const [k, pri, host] of [['copy', 0, leftActs], ['edit', 0, leftActs], ['retry', 0, leftActs], ['cancel', 0, rightActs], ['replace', 1, rightActs]]) {
      btns[k] = mkEl(doc, 'button', pri ? 'ag-pe-act is-pri' : 'ag-pe-act', { type: 'button', 'data-testid': `prism-prompt-enhancer-${k}` }, l[k]);
      host.appendChild(btns[k]);
    }
    foot.appendChild(leftActs); foot.appendChild(rightActs);
    for (const part of [head, noticeEl, tabsRow, body, foot]) panel.appendChild(part);
    backdrop.appendChild(panel);

    const renderBody = () => {
      const tx = getLabels(), isOrig = st.tab === 'original', txt = isOrig ? st.original : st.enhanced;
      tabEnh.setAttribute('aria-selected', isOrig ? 'false' : 'true'); tabOrig.setAttribute('aria-selected', isOrig ? 'true' : 'false');
      metaEl.textContent = `${txt.length} ${tx.charCount}`;
      if (st.editing && !isOrig) { setHidden(preEl, true); setHidden(editEl, false); editEl.value = st.enhanced; btns.edit.textContent = tx.doneEdit; }
      else { st.editing = false; setHidden(editEl, true); setHidden(preEl, false); preEl.textContent = txt; btns.edit.textContent = tx.edit; }
      btns.edit.disabled = isOrig;
    };

    const onBackdropClick = (ev) => { if (ev.target === backdrop) closePanel(); };
    const onCloseClick = () => { closePanel(); };
    const onTabEnhClick = () => { st.tab = 'enhanced'; renderBody(); };
    const onTabOrigClick = () => { if (st.editing) st.enhanced = editEl.value; st.tab = 'original'; st.editing = false; renderBody(); };
    const onEditInput = () => { st.enhanced = editEl.value; metaEl.textContent = `${st.enhanced.length} ${getLabels().charCount}`; };
    const onEditClick = () => { if (st.tab === 'enhanced') { if (st.editing) st.enhanced = editEl.value; st.editing = !st.editing; renderBody(); } };
    const onCopyClick = () => {
      if (st.editing) st.enhanced = editEl.value;
      const nav = win?.navigator || (typeof navigator !== 'undefined' ? navigator : null);
      if (isFn(nav?.clipboard?.writeText)) void Promise.resolve(nav.clipboard.writeText(st.tab === 'original' ? st.original : st.enhanced)).catch(() => {});
      btns.copy.textContent = getLabels().copied;
      if (st.copyTimer) clearTimeout(st.copyTimer);
      st.copyTimer = setTimeout(() => { st.copyTimer = null; if (!isDestroyed() && getPanelState() === st) btns.copy.textContent = getLabels().copy; }, 1600);
      st.copyTimer?.unref?.();
    };
    const onRetryClick = () => { const te = st.entry; closePanel(); void triggerEnhancement({ entry: te, preview: true }); };
    const onReplaceClick = () => {
      if (st.editing) st.enhanced = editEl.value;
      const finalText = sanitizeEnhancedText(st.enhanced) || st.enhanced, te = st.entry, orig = st.original;
      closePanel(); applyEnhancedToEntry(te, orig, finalText, { force: true });
    };

    for (const [el, ev, fn] of [
      [backdrop, 'click', onBackdropClick], [closeBtn, 'click', onCloseClick], [btns.cancel, 'click', onCloseClick],
      [tabEnh, 'click', onTabEnhClick], [tabOrig, 'click', onTabOrigClick], [editEl, 'input', onEditInput],
      [btns.edit, 'click', onEditClick], [btns.copy, 'click', onCopyClick], [btns.retry, 'click', onRetryClick], [btns.replace, 'click', onReplaceClick],
    ]) trackListener(panelCleanups, el, ev, fn);

    st.backdropEl = backdrop;
    st.renderLabels = () => {
      const tx = getLabels();
      titleEl.textContent = tx.panelTitle; closeBtn.setAttribute('aria-label', tx.close); closeBtn.setAttribute('title', tx.close);
      tabEnh.textContent = tx.tabEnhanced; tabOrig.textContent = tx.tabOriginal;
      for (const k of ['copy', 'retry', 'cancel', 'replace']) btns[k].textContent = tx[k];
      renderBody();
    };
    renderBody();
    (doc.body || doc.documentElement).appendChild(backdrop);
    setPanelState(st);
    return panel;
  }

  const api = Object.freeze({
    ENHANCER_CSS, createPanel, sanitizeEnhancedText, setHidden, markOwned, mkEl, createSvgIcon,
  });
  G.__agPrismPromptEnhancerPanelFactory = api;
  if (typeof window !== 'undefined' && window && window !== G) window.__agPrismPromptEnhancerPanelFactory = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
