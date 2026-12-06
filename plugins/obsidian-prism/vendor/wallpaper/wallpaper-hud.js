// Obsidian Prism — L2 单条极轻 Fresnel 光学悬浮胶囊 HUD（开关 + 4 档导演气质 + 透视 + 工坊 + 还原 + 按需暗房微控，纯 DOM）
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const loadOpt = (gk, rel) => G[gk] || (typeof require === 'function' ? (() => { try { return require(rel); } catch { return null; } })() : null);
  const i18nMod = loadOpt('__agPrismWallpaperHudI18n', './hud-i18n.js');
  const styleMod = loadOpt('__agPrismWallpaperHudStyles', './hud-styles.js');

  const HUD_ROOT_ID = styleMod?.HUD_ROOT_ID || 'ag-prism-wp-hud';
  const HUD_STYLE_ID = styleMod?.HUD_STYLE_ID || 'ag-prism-wp-hud-css';
  const HUD_CSS = styleMod?.HUD_CSS || '';
  const HUD_I18N = i18nMod?.HUD_I18N || { en: {} };
  const resolveLang = i18nMod?.resolveLang || (() => 'en');
  const markOwned = styleMod?.markNoTrOwned || ((el) => el);
  const svgIcon = styleMod?.makeSvgIcon || ((doc, k) => { const s = doc.createElement('span'); s.textContent = k; return s; });

  const MOODS = [
    ['auto', 'moodAuto'],
    ['editorial', 'moodEditorial'],
    ['focus', 'moodFocus'],
    ['immersive', 'moodImmersive'],
  ];
  const CURATOR_SW = [
    ['brandResonance', 'brand-resonance', 'advBrand', 'advBrandTip'],
    ['ambilight', 'ambilight', 'advAmbilight', 'advAmbilightTip'],
    ['homePlaque', 'home-plaque', 'advHomePlaque', 'advHomePlaqueTip'],
  ];
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const isSafeKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 512 && !BAD_KEYS.has(k);

  function mediaKeyOf(slot, slotKey) {
    const src = slot?.source && typeof slot.source === 'object' ? slot.source : {};
    if (src.kind === 'steam' && src.steamId) return `steam:${src.steamId}`;
    if (src.kind === 'local') { if (src.assetId) return `local:${src.assetId}`; if (src.path) return `path:${String(src.path).toLowerCase()}`; }
    return `builtin:${src.builtinId || (slotKey === 'light' ? 'daylight-blinds' : 'obsidian-caustics')}`;
  }

  function swatchColor(sw, fb) {
    if (sw && typeof sw === 'object' && !Array.isArray(sw)) {
      if (typeof sw.hex === 'string' && sw.hex) return sw.hex;
      if (Array.isArray(sw.rgb) && sw.rgb.length >= 3) {
        return `rgb(${Math.round(clamp(Number(sw.rgb[0]) || 0, 0, 255))},${Math.round(clamp(Number(sw.rgb[1]) || 0, 0, 255))},${Math.round(clamp(Number(sw.rgb[2]) || 0, 0, 255))})`;
      }
    }
    return typeof sw === 'string' && sw ? sw : (fb || '#5b89d6');
  }

  function createWallpaperHud(opts = {}) {
    const win = opts.window || (typeof window !== 'undefined' ? window : G);
    const doc = opts.document || win?.document || (typeof document !== 'undefined' ? document : null);
    if (!win || !doc) return null;

    const getC = () => opts.client || win.__agPrismWallpaper || G.__agPrismWallpaper || null;
    const getB = () => getC()?.bridge || win.__agPrismWallpaperBridge || G.__agPrismWallpaperBridge || null;

    let destroyed = false, opened = false, collapsed = false, advOpen = false, patchSeq = 0;
    let hudEl = null, unsub = null, langObs = null, commitTm = null, toastTm = null;
    let lang = resolveLang(doc, win), pack = HUD_I18N[lang] || HUD_I18N.en || {}, refs = null, dragPos = null;

    const clrTm = (id) => { if (id) { try { clearTimeout(id); } catch {} } return null; };
    function showToast(msg) {
      if (!refs?.toastEl || !msg) return;
      refs.toastEl.textContent = String(msg);
      refs.toastEl.setAttribute('data-show', '1');
      toastTm = clrTm(toastTm);
      toastTm = setTimeout(() => { toastTm = null; refs?.toastEl?.setAttribute('data-show', '0'); }, 2200);
    }

    function ensureStyle() {
      if (destroyed || !doc.head) return;
      let st = doc.getElementById?.(HUD_STYLE_ID);
      if (!st) { st = doc.createElement('style'); st.id = HUD_STYLE_ID; markOwned(st); st.textContent = HUD_CSS; doc.head.appendChild(st); }
      else if (st.textContent !== HUD_CSS) st.textContent = HUD_CSS;
    }

    function buildPatch(sk, slUp, topUp, rec) {
      const st = getC()?.getState?.() || {}, cs = st.slots?.[sk] || st.activeSlot || {};
      const adv = slUp.advanced ? { ...(cs.advanced || {}), ...slUp.advanced } : cs.advanced;
      const ns = { ...cs, ...slUp, ...(adv ? { advanced: adv } : {}) }, top = { ...(topUp || {}) };
      if (rec) {
        const mk = st.curator?.mediaKey || mediaKeyOf(ns, sk);
        if (isSafeKey(mk)) {
          const am = ns.advanced || {}, fm = am.focalMode;
          const dm = ['auto', 'editorial', 'focus', 'immersive'].includes(ns.directorMood) ? ns.directorMood : 'auto';
          top.mediaRecipes = {
            ...(top.mediaRecipes && typeof top.mediaRecipes === 'object' ? top.mediaRecipes : {}),
            [mk]: {
              stage: ns.stage === 'island' || ns.stage === 'aperture' ? ns.stage : 'melt',
              directorMood: dm,
              depthSandwich: am.depthSandwich === 'off' || am.depthSandwich === false ? 'off' : 'auto',
              exposure: Number(clamp(Number(ns.exposure ?? st.opacity ?? 0.36), 0.05, 0.95).toFixed(2)),
              blurPx: Math.round(clamp(Number(ns.blurPx ?? st.blurPx ?? 0), 0, 24)),
              focalMode: fm === 'left' || fm === 'center' || fm === 'right' ? fm : 'auto',
              selectedSwatchIndex: Math.round(clamp(Number(am.selectedSwatchIndex ?? 0), 0, 3)),
              customized: true,
              updatedAt: Date.now(),
            },
          };
        }
      }
      return { ...top, slot: sk, slots: { [sk]: ns } };
    }

    function persistPatch(slUp, topUp, imm, optsArg) {
      const rec = Boolean(optsArg?.recordRecipe), c = getC();
      if (slUp && Object.keys(slUp).length) c?.previewVisualVars?.(slUp);
      const st = c?.getState?.() || {}, sk = st.activeSlotKey || 'dark';
      if (topUp && (topUp.enabled !== undefined || topUp.syncLightDarkSlot !== undefined) && c?.applyConfig) {
        c.applyConfig({ ...st, ...topUp });
      }
      const seq = ++patchSeq;
      const send = () => {
        commitTm = null;
        if (seq !== patchSeq || destroyed) return;
        const b = getB();
        if (!b?.isOnline?.()) return;
        const fn = typeof b.setConfig === 'function' ? b.setConfig : b.saveConfig;
        void fn(buildPatch(sk, slUp || {}, topUp, rec)).then((r) => {
          if (seq === patchSeq && !destroyed && r?.ok && r.config) getC()?.applyConfig?.(r.config);
        });
      };
      commitTm = clrTm(commitTm);
      if (imm) send(); else commitTm = setTimeout(send, 48);
    }

    function selectSwatch(idx) {
      const i = Math.round(clamp(Number(idx) || 0, 0, 3));
      getC()?.handleCommand?.({ command: 'select-swatch', index: i });
      persistPatch({ advanced: { selectedSwatchIndex: i } }, { enabled: true }, true, { recordRecipe: true });
      syncFromClient();
    }

    function resetCurator() {
      commitTm = clrTm(commitTm);
      const seq = ++patchSeq;
      const c = getC(), cmdRes = c?.handleCommand?.({ command: 'reset-curator' }) || {};
      const st = c?.getState?.() || {}, sk = st.activeSlotKey || cmdRes.slot || 'dark', sl = st.slots?.[sk] || st.activeSlot || {};
      const cur = (cmdRes.curator && typeof cmdRes.curator === 'object' ? cmdRes.curator : null) || st.curator || {};
      const mk = (typeof cmdRes.mediaKey === 'string' && cmdRes.mediaKey) || (typeof cur.mediaKey === 'string' && cur.mediaKey) || mediaKeyOf(sl, sk);
      const pkStg = (v) => (v === 'melt' || v === 'island' || v === 'aperture' ? v : '');
      const stage = pkStg(cmdRes.stage) || pkStg(sl.stage) || pkStg(cur.recommendedStage) || 'melt';
      const rawExp = cmdRes.exposure !== undefined ? cmdRes.exposure : sl.exposure !== undefined ? sl.exposure : cur.recommendedExposure;
      const exposure = Number(clamp(Number(rawExp ?? st.opacity ?? 0.36), 0.05, 0.95).toFixed(2));
      const rf = cmdRes.focalMode || sl.advanced?.focalMode || cur.recommendedFocal || 'auto';
      const focalMode = rf === 'left' || rf === 'center' || rf === 'right' ? rf : 'auto';

      const b = getB(), fn = b?.isOnline?.() && isSafeKey(mk) ? (typeof b.setConfig === 'function' ? b.setConfig : b.saveConfig) : null;
      if (typeof fn === 'function') {
        const slPatch = { stage, directorMood: 'auto', exposure, blurPx: 0, advanced: { depthSandwich: 'auto', focalMode, selectedSwatchIndex: 0 } };
        const topPatch = {
          resetRecipeKey: mk,
          resetSlotValues: { stage, directorMood: 'auto', depthSandwich: 'auto', exposure, blurPx: 0, focalMode, selectedSwatchIndex: 0 },
        };
        void fn(buildPatch(sk, slPatch, topPatch, false)).then((r) => {
          if (seq === patchSeq && !destroyed && r?.ok && r.config) getC()?.applyConfig?.(r.config);
        });
      }
      showToast(pack.curatorResetDone);
      syncFromClient();
    }

    const C = 'ag-wp-hud-', T = 'prism-wp-hud-';
    const el = (tag, cls, attrs, kids) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (kids) for (const k of kids) if (k) n.appendChild(k);
      return n;
    };
    const btn = (cls, tid, ico) => {
      const b = el('button', cls, { 'data-prism-ignore': '1', ...(tid ? { 'data-testid': tid } : {}) });
      b.type = 'button';
      if (ico) b.appendChild(svgIcon(doc, ico));
      return b;
    };
    const dragCleanups = new Set();
    const bindPtr = (onM, onU, on) => {
      const m = on ? 'addEventListener' : 'removeEventListener';
      try { for (const ev of ['pointermove', 'pointerup', 'pointercancel']) win[m]?.(ev, ev === 'pointermove' ? onM : onU); } catch {}
    };

    function bindDrag(hEl) {
      let drag = false, ox = 0, oy = 0;
      const onM = (ev) => {
        if (!drag || !hudEl) return;
        const vw = Math.max(360, Number(win.innerWidth) || 1280), vh = Math.max(300, Number(win.innerHeight) || 720);
        const r = hudEl.getBoundingClientRect ? hudEl.getBoundingClientRect() : { width: 380, height: 42 };
        const left = clamp(Number(ev.clientX) - ox, 8, Math.max(8, vw - (r.width || 380) - 8));
        const top = clamp(Number(ev.clientY) - oy, 8, Math.max(8, vh - (r.height || 42) - 8));
        dragPos = { left, top };
        hudEl.style.left = `${Math.round(left)}px`;
        hudEl.style.top = `${Math.round(top)}px`;
        hudEl.style.right = 'auto';
        hudEl.style.bottom = 'auto';
      };
      const stopDrag = () => { if (!drag) return; drag = false; bindPtr(onM, onU, false); };
      const onU = () => stopDrag();
      dragCleanups.add(stopDrag);
      hEl.addEventListener('pointerdown', (ev) => {
        if (ev.target?.closest?.('button')) return;
        const r = hudEl.getBoundingClientRect ? hudEl.getBoundingClientRect() : { left: 820, top: 640 };
        drag = true; ox = Number(ev.clientX) - r.left; oy = Number(ev.clientY) - r.top;
        bindPtr(onM, onU, true);
      });
    }

    function applyLocale() {
      if (!refs) return;
      hudEl.setAttribute('data-ag-cs-lang', lang);
      for (const [n, k] of [
        [refs.powerBtn, 'powerTip'], [refs.peekBtn, 'peekTip'], [refs.miniPeekBtn, 'peekTip'],
        [refs.studioBtn, 'studioTip'], [refs.geneResetBtn, 'curatorResetTip'],
        [refs.advToggleBtn, 'advToggle'], [refs.foldBtn, 'foldTip'], [refs.expandBtn, 'expandTip'], [refs.closeBtn, 'closeTip'],
      ]) {
        n.title = pack[k];
        n.setAttribute('aria-label', pack[k]);
      }
      refs.miniLbl.textContent = pack.pillLabel;
      refs.studioLbl.textContent = pack.studioLabel;
      for (const [mk, lk] of MOODS) refs.moodBtns[mk].textContent = pack[lk];
      for (const [sk, lk] of [['melt', 'stageMelt'], ['island', 'stageIsland'], ['aperture', 'stageAperture']]) {
        refs.stageBtns[sk].textContent = pack[lk];
      }
      refs.depthBtn.textContent = pack.advDepth;
      refs.depthBtn.title = pack.advDepthTip;
      for (const [advKey, , lblKey, tipKey] of CURATOR_SW) {
        const b = refs.featureChips[advKey];
        if (!b) continue;
        b.textContent = pack[lblKey];
        b.title = pack[tipKey];
        b.setAttribute('aria-label', `${pack[lblKey]}: ${pack[tipKey]}`);
      }
    }

    function syncFromClient(stOv) {
      if (!refs || !opened || destroyed) return;
      const st = stOv || getC()?.getState?.() || {}, sl = st.activeSlot || {}, adv = sl.advanced || {};
      const en = Boolean(st.enabled);
      refs.powerBtn.setAttribute('data-active', en ? '1' : '0');
      refs.powerBtn.setAttribute('aria-pressed', en ? 'true' : 'false');
      refs.peekBtn.setAttribute('data-active', st.peekActive ? '1' : '0');

      const curMood = ['auto', 'editorial', 'focus', 'immersive'].includes(sl.directorMood) ? sl.directorMood : 'auto';
      for (const [mk] of MOODS) {
        const act = curMood === mk;
        refs.moodBtns[mk].setAttribute('data-active', act ? '1' : '0');
        refs.moodBtns[mk].setAttribute('aria-pressed', act ? 'true' : 'false');
      }

      const curStg = sl.stage === 'island' || sl.stage === 'aperture' ? sl.stage : 'melt';
      for (const [sk, b] of Object.entries(refs.stageBtns)) b.setAttribute('data-active', curStg === sk ? '1' : '0');

      const depthOn = adv.depthSandwich !== 'off' && adv.depthSandwich !== false;
      refs.depthBtn.setAttribute('data-active', depthOn ? '1' : '0');
      refs.depthBtn.setAttribute('aria-pressed', depthOn ? 'true' : 'false');

      const sws = Array.isArray(st.swatches) && st.swatches.length ? st.swatches : [{ hex: '#5b89d6' }, { hex: '#8d73d1' }, { hex: '#d97757' }, { hex: '#50a37b' }];
      const si = clamp(Number(adv.selectedSwatchIndex) || 0, 0, 3);
      for (let i = 0; i < 4; i++) {
        const sc = swatchColor(sws[i] || sws[0], '#5b89d6');
        const swLbl = `${pack.swatchLabel || 'Artwork Accent'} ${i + 1} (${sc})`;
        refs.geneSwatchBtns[i].style.backgroundColor = sc;
        refs.geneSwatchBtns[i].title = swLbl;
        refs.geneSwatchBtns[i].setAttribute('aria-label', swLbl);
        refs.geneSwatchBtns[i].setAttribute('data-active', i === si ? '1' : '0');
      }

      for (const [advKey] of CURATOR_SW) {
        const on = adv[advKey] !== false;
        refs.featureChips[advKey].setAttribute('data-active', on ? '1' : '0');
        refs.featureChips[advKey].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function buildDom() {
      const miniLbl = el('span', `${C}mini-lbl`), miniPeekBtn = btn(`${C}ico`, `${T}pill-peek`, 'eye'), expandBtn = btn(`${C}ico`, `${T}expand`, 'expand');
      const miniBar = el('div', `${C}mini`, null, [svgIcon(doc, 'prism'), miniLbl, miniPeekBtn, expandBtn]);

      const powerBtn = btn(`${C}ico`, `${T}power`, 'power');
      powerBtn.addEventListener('click', () => {
        const curOn = Boolean(getC()?.getState?.()?.enabled);
        persistPatch({}, { enabled: !curOn }, true);
        syncFromClient();
      });

      const moodWrap = el('div', `${C}moods`, { role: 'group' }), moodBtns = {};
      for (const [mk] of MOODS) {
        const b = btn(`${C}chip`, `${T}mood-${mk}`);
        b.addEventListener('click', () => {
          persistPatch({ directorMood: mk }, { enabled: true }, true, { recordRecipe: true });
          syncFromClient();
        });
        moodBtns[mk] = b;
        moodWrap.appendChild(b);
      }

      const peekBtn = btn(`${C}ico`, `${T}peek`, 'eye');
      const studioLbl = el('span'), studioBtn = btn(`${C}chip`, `${T}studio`, 'studio');
      studioBtn.appendChild(studioLbl);
      studioBtn.addEventListener('click', () => {
        let openedDock = false;
        const dock = win?.__agPrismDock || G?.__agPrismDock;
        if (dock && typeof dock.open === 'function') {
          try { dock.open({ tab: 'wallpaper' }); openedDock = true; } catch {}
        }
        if (!openedDock) {
          const hasDock = Boolean(
            doc?.querySelector?.('[data-testid="ag-prism-dock-trigger"], [data-testid="ag-prism-dock-root"]')
            || win?.__agPrismDockModules || G?.__agPrismDockModules
          );
          const CE = win?.CustomEvent || G?.CustomEvent;
          if (typeof win?.dispatchEvent === 'function') {
            try {
              win.dispatchEvent(CE
                ? new CE('ag-prism-open-dock', { detail: { tab: 'wallpaper' } })
                : { type: 'ag-prism-open-dock', detail: { tab: 'wallpaper' } });
              if (hasDock) openedDock = true;
            } catch {}
          }
        }
        if (!openedDock) showToast(pack.studioHintToast);
      });

      const geneResetBtn = btn(`${C}ico`, `${T}gene-reset`, 'reset');
      geneResetBtn.addEventListener('click', resetCurator);

      const advToggleBtn = btn(`${C}ico`, `${T}adv-toggle`, 'tune');
      const foldBtn = btn(`${C}ico`, `${T}fold`, 'fold');
      const closeBtn = btn(`${C}ico`, `${T}close`, 'close');

      const pillBar = el('div', 'hud-fresnel-pill', { role: 'toolbar', 'aria-label': pack.title }, [
        powerBtn, moodWrap, el('span', `${C}sep`, { 'aria-hidden': 'true' }),
        peekBtn, studioBtn, geneResetBtn, advToggleBtn, foldBtn, closeBtn,
      ]);

      // On-demand single-surface micro-darkroom drawer (collapsed & hidden by default)
      const stageSeg = el('div', `${C}seg`, { role: 'group' }), stageBtns = {};
      for (const sk of ['melt', 'island', 'aperture']) {
        const b = btn(`${C}seg-btn`, `${T}stage-${sk}`);
        b.addEventListener('click', () => {
          const sl = getC()?.getState?.()?.activeSlot || {};
          persistPatch({ stage: sk, ...(sl.stage !== sk || Number(sl.blurPx) > 0 ? { blurPx: 0 } : {}) }, { enabled: true }, true, { recordRecipe: true });
          syncFromClient();
        });
        stageBtns[sk] = b;
        stageSeg.appendChild(b);
      }

      const swWrap = el('div', `${C}sw`), geneSwatchBtns = [];
      for (let i = 0; i < 4; i++) {
        const d = btn(`${C}gdot`, `${T}gene-swatch-${i}`);
        d.setAttribute('aria-label', `${pack.swatchLabel || 'Artwork Accent'} ${i + 1}`);
        d.addEventListener('click', () => selectSwatch(i));
        geneSwatchBtns.push(d);
        swWrap.appendChild(d);
      }

      const featureGrid = el('div', `${C}tgrid`), featureChips = {};
      const depthBtn = btn(`${C}tchip`, `${T}depth-sandwich`);
      depthBtn.setAttribute('aria-pressed', 'true');
      depthBtn.addEventListener('click', () => {
        const cur = getC()?.getState?.()?.activeSlot?.advanced?.depthSandwich;
        const next = cur === 'off' || cur === false ? 'auto' : 'off';
        persistPatch({ advanced: { depthSandwich: next } }, null, true, { recordRecipe: true });
        syncFromClient();
      });
      featureGrid.appendChild(depthBtn);

      for (const [advKey, tid] of CURATOR_SW) {
        const b = btn(`${C}tchip`, `${T}${tid}`);
        b.setAttribute('aria-pressed', 'true');
        b.setAttribute('data-active', '1');
        b.addEventListener('click', () => {
          const on = getC()?.getState?.()?.activeSlot?.advanced?.[advKey] !== false;
          persistPatch({ advanced: { [advKey]: !on } }, null, true);
          syncFromClient();
        });
        featureChips[advKey] = b;
        featureGrid.appendChild(b);
      }

      const advBox = el('div', `${C}adv`, { 'data-open': '0' }, [
        el('div', `${C}adv-row`, null, [stageSeg, swWrap]),
        featureGrid,
      ]);
      advBox.hidden = true;

      const toastEl = el('div', `${C}toast`, { 'data-testid': `${T}toast`, 'data-show': '0', role: 'status', 'aria-live': 'polite' });
      const rootDiv = markOwned(el('div', null, {
        id: HUD_ROOT_ID, 'data-testid': 'prism-wallpaper-hud', 'data-prism-ignore': '1',
        'data-collapsed': collapsed ? '1' : '0', 'data-adv-open': '0',
      }, [advBox, toastEl, pillBar, miniBar]));

      advToggleBtn.addEventListener('click', () => {
        advOpen = !advOpen;
        advBox.setAttribute('data-open', advOpen ? '1' : '0');
        advBox.hidden = !advOpen;
        advToggleBtn.setAttribute('data-active', advOpen ? '1' : '0');
        rootDiv.setAttribute('data-adv-open', advOpen ? '1' : '0');
      });

      const bindPeek = (b) => {
        const s = (ev) => { ev.preventDefault?.(); getC()?.setPeek?.(true); };
        const e = () => getC()?.setPeek?.(false);
        b.addEventListener('pointerdown', s);
        for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, e);
      };
      bindPeek(peekBtn);
      bindPeek(miniPeekBtn);
      foldBtn.addEventListener('click', () => { collapsed = true; rootDiv.setAttribute('data-collapsed', '1'); });
      expandBtn.addEventListener('click', () => { collapsed = false; rootDiv.setAttribute('data-collapsed', '0'); syncFromClient(); });
      closeBtn.addEventListener('click', close);
      bindDrag(pillBar);
      bindDrag(miniBar);

      refs = {
        miniLbl, miniPeekBtn, expandBtn, powerBtn, moodBtns, peekBtn, studioBtn, studioLbl,
        geneResetBtn, advToggleBtn, foldBtn, closeBtn, stageBtns, geneSwatchBtns, depthBtn, featureChips, toastEl,
      };
      return rootDiv;
    }

    function open() {
      if (destroyed || !doc.body) return;
      ensureStyle();
      if (!hudEl || hudEl.parentElement !== doc.body) {
        doc.getElementById?.(HUD_ROOT_ID)?.remove?.();
        hudEl = buildDom();
        doc.body.appendChild(hudEl);
        if (dragPos) {
          hudEl.style.left = `${Math.round(dragPos.left)}px`;
          hudEl.style.top = `${Math.round(dragPos.top)}px`;
          hudEl.style.right = 'auto';
          hudEl.style.bottom = 'auto';
        }
      }
      opened = true;
      hudEl.hidden = false;
      lang = resolveLang(doc, win);
      pack = HUD_I18N[lang] || HUD_I18N.en || {};
      applyLocale();
      if (!unsub) { const c = getC(); if (c?.subscribe) unsub = c.subscribe((st) => syncFromClient(st)); }
      if (!langObs) {
        const MO = win.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
        if (typeof MO === 'function' && doc.documentElement) {
          langObs = new MO(() => {
            if (destroyed || !opened) return;
            const nl = resolveLang(doc, win);
            if (nl !== lang) { lang = nl; pack = HUD_I18N[lang] || HUD_I18N.en || {}; applyLocale(); }
            syncFromClient();
          });
          try { langObs.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-ag-cs-lang', 'data-ag-prism-lang', 'data-ag-cs-theme', 'data-ag-cs-palette'] }); } catch {}
        }
      }
      syncFromClient();
    }

    function close() {
      for (const fn of dragCleanups) { try { fn(); } catch {} }
      dragCleanups.clear();
      opened = false;
      advOpen = false;
      commitTm = clrTm(commitTm);
      toastTm = clrTm(toastTm);
      try { unsub?.(); } catch {} unsub = null;
      try { langObs?.disconnect?.(); } catch {} langObs = null;
      if (hudEl) { try { hudEl.remove?.(); } catch {} hudEl = null; }
      refs = null;
    }

    return {
      open, close,
      toggle() { if (opened) close(); else open(); return opened; },
      isOpen: () => opened,
      setCollapsed(v) { collapsed = Boolean(v); hudEl?.setAttribute('data-collapsed', collapsed ? '1' : '0'); if (!collapsed) syncFromClient(); },
      destroy() { if (destroyed) return; destroyed = true; close(); try { doc.getElementById?.(HUD_STYLE_ID)?.remove?.(); } catch {} },
    };
  }

  const exported = { HUD_ROOT_ID, HUD_STYLE_ID, HUD_CSS, HUD_I18N, createWallpaperHud };
  G.__agPrismWallpaperHudFactory = createWallpaperHud;
  if (typeof window !== 'undefined') window.__agPrismWallpaperHudFactory = createWallpaperHud;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
