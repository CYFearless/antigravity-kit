// Obsidian Prism Dock on-demand Star Tavern stage panel (loaded only when user opens stage).
// Zero HTML-sink writes, zero external deps, LF / no-BOM.
(function (root, factory) {
  const api = factory();
  root.__agStarTavernPanel = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agStarTavernPanel = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const STAGE_W = 640, STAGE_H = 360, FRAME_GAP_MS = 33;
  const BD = 'var(--hairline-strong,rgba(148,163,184,.26))';
  const SLOTS = [
    { key: 'c', kind: 'clawd', cx: 72, lk: 'masRoleCrab', hex: '#d97757', rayA: '249,115,22', pose: 'happy', sym: 'spark' },
    { key: 'k', kind: 'cat', cx: 196, lk: 'masRoleCat', hex: '#947fd6', rayA: '139,92,246', pose: 'happy', sym: 'heart' },
    { key: 'd', kind: 'dragon', cx: 320, lk: 'masRoleDragon', hex: '#d7dfef', rayA: '226,232,240', pose: 'dragonFlame', sym: 'spark' },
    { key: 'w', kind: 'whale', cx: 444, lk: 'masRoleWhale', hex: '#4e6fff', rayA: '59,130,246', pose: 'whaleSpout', sym: 'spark' },
    { key: 'm', kind: 'minis', cx: 566, lk: 'masRoleMinis', hex: '#fb923c', rayA: '251,146,60', pose: 'trick', sym: 'spark' },
  ];

  const getWin = (ctx) => ctx?.win || (typeof window !== 'undefined' ? window : null);
  const getDoc = (ctx) => ctx?.doc || getWin(ctx)?.document || (typeof document !== 'undefined' ? document : null);
  const getCfg = (ctx) => (ctx && ctx.state ? ctx.state.config || ctx.state.cfg || {} : {});
  const css = (el, obj) => { if (el && el.style) Object.assign(el.style, obj); return el; };

  function mk(ctx, tag, cls, text, attrs) {
    const doc = getDoc(ctx);
    const n = (ctx && typeof ctx.el === 'function') ? ctx.el(tag) : doc.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, String(v));
    return n;
  }

  function clearNode(n) {
    if (!n) return;
    if (typeof n.replaceChildren === 'function') { n.replaceChildren(); return; }
    while (n.firstChild) n.removeChild(n.firstChild);
  }

  const LITE_ART = {
    source: 'dock-lite',
    drawMainActor(g, kind, pose, tick, ox, oy, px) {
      if (!g) return 0;
      const body = { clawd: '#d97757', cat: '#947fd6', dragon: '#d7dfef', whale: '#4e6fff' };
      const hi = { clawd: '#f1cbbb', cat: '#d9cff6', dragon: '#edf1fc', whale: '#c7d6ff' };
      const slp = pose === 'sleep', bob = (pose === 'happy' || pose === 'dragonFlame' || pose === 'whaleSpout') && (tick % 2) ? -1 : 0;
      const x = ox * px, y = (oy + (slp ? 2 : 0) + bob) * px;
      g.fillStyle = body[kind] || '#d97757'; g.fillRect(x + 2 * px, y + px, 12 * px, (slp ? 6 : 7) * px);
      if (kind === 'cat' || kind === 'dragon') { g.fillRect(x + 2 * px, y - px, 2 * px, 2 * px); g.fillRect(x + 12 * px, y - px, 2 * px, 2 * px); }
      if (kind === 'clawd') { const cy = pose === 'happy' ? y - px : y + 4 * px; g.fillRect(x, cy, 2 * px, 2 * px); g.fillRect(x + 14 * px, cy, 2 * px, 2 * px); }
      g.fillStyle = hi[kind] || '#fff'; g.fillRect(x + 4 * px, y + 5 * px, 8 * px, 2 * px);
      g.fillStyle = '#141413'; const ey = y + (slp ? 4 : 3) * px, eh = slp ? px : 2 * px;
      g.fillRect(x + 4 * px, ey, 2 * px, eh); g.fillRect(x + 10 * px, ey, 2 * px, eh);
      return 1;
    },
    drawMiniCrab(g, id, _f, ox, oy, px) {
      if (!g) return 0;
      const x = ox * px, y = oy * px;
      g.fillStyle = id === 'wizard' ? '#8a74cf' : '#d97757'; g.fillRect(x + 2 * px, y + 2 * px, 12 * px, 5 * px);
      g.fillStyle = '#141413'; g.fillRect(x + 4 * px, y + 3 * px, 2 * px, 2 * px); g.fillRect(x + 10 * px, y + 3 * px, 2 * px, 2 * px);
      return 1;
    },
  };

  function resolveMascotArt(ctx) {
    const win = getWin(ctx), g = typeof globalThis !== 'undefined' ? globalThis : null;
    return g?.__agPrismMascotArt || win?.__agPrismMascotArt || g?.__agDualMascotRig?.mascotArt || win?.__agDualMascotRig?.mascotArt || LITE_ART;
  }

  function resolveStageEngine(ctx) {
    const win = getWin(ctx), g = typeof globalThis !== 'undefined' ? globalThis : null;
    const eng = win?.__agStarTavernStage || g?.__agStarTavernStage || null;
    return eng && typeof eng.createStage === 'function' ? eng : null;
  }

  function draw2dFallback(canvas, win, tickIdx, light, reduced, ptrInside, ptrNormX, art, slotInfos) {
    const dpr = Math.min((win?.devicePixelRatio) || 1, 1.5);
    const tw = Math.round(STAGE_W * dpr), th = Math.round(STAGE_H * dpr);
    if (canvas.width !== tw || canvas.height !== th) { canvas.width = tw; canvas.height = th; }
    const g = canvas.getContext?.('2d');
    if (!g) return;
    g.setTransform?.(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, STAGE_W, STAGE_H);
    const parX = reduced || !ptrInside ? 0 : Math.round(ptrNormX * 8);
    g.fillStyle = light ? '#efe6d6' : '#101628'; g.fillRect(0, 0, STAGE_W, 248);
    for (const wx of [146, 494]) {
      const x0 = wx + Math.round(parX * 0.35);
      g.fillStyle = light ? '#cbb899' : '#252d44'; g.fillRect(x0 - 36, 36, 72, 130);
      g.fillStyle = light ? '#b8d1eb' : '#112554'; g.fillRect(x0 - 30, 44, 60, 114);
      g.fillStyle = light ? '#fff8dc' : '#dceeff'; g.fillRect(x0 - 10, 62, 9, 9); g.fillRect(x0 + 11, 84, 3, 3);
    }
    const hx = 320 + Math.round(parX * 0.5);
    g.fillStyle = light ? '#a58d70' : '#2c3145'; g.fillRect(hx - 38, 154, 76, 94);
    g.fillStyle = '#181116'; g.fillRect(hx - 24, 176, 48, 70);
    g.fillStyle = '#e85d22'; g.fillRect(hx - 16, 214, 32, 28);
    g.fillStyle = '#ffbc42'; g.fillRect(hx - 9, 202 + (tickIdx % 2) * 3, 18, 32);
    g.fillStyle = light ? '#d4c09e' : '#221c29'; g.fillRect(0, 244, STAGE_W, 86);
    g.fillStyle = light ? '#8d704c' : '#120f18'; g.fillRect(0, 330, STAGE_W, 30);
    g.fillStyle = light ? '#e2d0b2' : '#312b3d'; g.fillRect(502, 232, 126, 66);
    g.fillStyle = light ? '#79a878' : '#3a7d5c'; g.fillRect(502, 232, 126, 4);
    for (let i = 0; i < slotInfos.length; i++) {
      const info = slotInfos[i], sl = info.sl, fy = sl.key === 'm' ? 276 : 292;
      if (info.light > 0.03 && typeof g.beginPath === 'function') {
        g.save?.(); g.fillStyle = `rgba(${sl.rayA},${(0.22 * info.light).toFixed(3)})`;
        g.beginPath(); g.moveTo(sl.cx - 12, 18); g.lineTo(sl.cx + 12, 18); g.lineTo(sl.cx + 56, fy + 10); g.lineTo(sl.cx - 56, fy + 10); g.closePath(); g.fill(); g.restore?.();
      }
      g.save?.();
      if (info.cnt === 0 && !info.isHov && !info.farewell) g.globalAlpha = light ? 0.56 : 0.45;
      if (sl.key !== 'm') art.drawMainActor(g, sl.kind, info.pose, tickIdx + i, Math.round(sl.cx / 4) - 8, Math.round((fy + info.jumpPx) / 4) - 10, 4, { clipTick: info.clipTick, sym: info.sym, breath: info.breath, blink: info.blink, noShadow: true });
      else for (const cd of [{ id: 'cowboy', dx: -26, dy: 0 }, { id: 'shades', dx: 26, dy: 0 }, { id: 'wizard', dx: 0, dy: info.cnt > 0 ? -14 : 2 }]) art.drawMiniCrab(g, cd.id, info.cheering || info.isHov ? 'trick' : 'idle', Math.round((sl.cx + cd.dx) / 2) - 8, Math.round((fy + cd.dy) / 2) - 8, 2);
      g.restore?.();
    }
  }

  function openStage(ctx, opts = {}) {
    const tr = opts.tr || ((k) => k);
    const parseRosterSpec = opts.parseRosterSpec;
    const encodeRosterSpec = opts.encodeRosterSpec;
    const applyMascotConfig = opts.applyMascotConfig;
    const onRosterUpdated = opts.onRosterUpdated;
    const inlineFallbackHost = opts.inlineFallbackHost;
    const onDisposeNotify = opts.onDispose;

    const doc = getDoc(ctx), win = getWin(ctx);
    const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const reqAF = (fn) => (win?.requestAnimationFrame ? win.requestAnimationFrame(fn) : typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(nowMs()), 33));
    const canAF = (id) => { if (!id) return; if (win?.cancelAnimationFrame) win.cancelAnimationFrame(id); else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else clearTimeout(id); };
    const isLight = () => (ctx?.state?.theme === 'light' || doc?.documentElement?.getAttribute?.('data-ag-cs-theme') === 'light');
    const isReduced = () => { const c = getCfg(ctx); if (c.motionLevel === 'off') return true; if (c.ignoreReducedMotion) return false; try { return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches); } catch { return false; } };

    const wrap = css(mk(ctx, 'div', 'prism-tavern-stage', null, { 'data-testid': 'prism-star-tavern-stage' }), { display: 'flex', flexDirection: 'column', gap: '10px', minWidth: '0' });
    wrap.appendChild(mk(ctx, 'div', 'prism-row-desc', tr('masTavernHint')));
    const frame = css(mk(ctx, 'div', 'prism-tavern-frame', null, { 'data-testid': 'prism-star-tavern-frame' }), { position: 'relative', width: '100%', aspectRatio: '16 / 9', borderRadius: '12px', overflow: 'hidden', border: `1px solid ${BD}`, background: '#0c1020', lineHeight: '0' });
    const makeCanvas = () => {
      const cv = css(mk(ctx, 'canvas', 'prism-tavern-canvas', null, { 'data-testid': 'prism-star-tavern-canvas', 'aria-label': tr('masTavernTitle') }), { width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated', cursor: 'pointer' });
      cv.width = STAGE_W; cv.height = STAGE_H; return cv;
    };
    let canvas = makeCanvas();
    frame.appendChild(canvas);
    const modeNote = mk(ctx, 'div', 'prism-row-desc', '', { 'data-testid': 'prism-star-tavern-mode' });
    modeNote.hidden = true;
    const slotGrid = css(mk(ctx, 'div', 'prism-tavern-slots', null, { 'data-testid': 'prism-star-tavern-slots' }), { display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: '6px' });
    const presetBar = mk(ctx, 'div', 'dock-btn-row', null, { 'data-testid': 'prism-star-tavern-presets' });
    wrap.appendChild(frame); wrap.appendChild(modeNote); wrap.appendChild(slotGrid); wrap.appendChild(presetBar);

    let disposed = false, rafId = 0, lastDrawAt = 0, lastStepAt = 0, hoveredSlot = -1;
    let ptrNormX = 0, ptrNormY = 0, ptrInside = false, webglStage = null, webglBlocked = false;
    let cRect = null, cRectAt = 0, detachObs = null, modalHandle = null;
    const countOf = (r, key) => (key === 'm' ? (r.minis ? 1 : 0) : (r[key] > 0 ? 1 : 0));
    const readCur = () => parseRosterSpec(getCfg(ctx).mascot);
    const cur0 = readCur();
    const states = SLOTS.map((sl) => ({ key: sl.key, light: countOf(cur0, sl.key) > 0 ? 1 : 0, cheerStart: 0, cheerUntil: 0, farewellUntil: 0, rippleStart: 0 }));
    const slotBtns = [], presetBtns = [];

    const syncButtons = () => {
      const r = readCur(), encoded = encodeRosterSpec(r);
      SLOTS.forEach((sl, i) => {
        const ref = slotBtns[i]; if (!ref) return;
        const on = countOf(r, sl.key) > 0;
        ref.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        ref.btn.setAttribute('data-active', on ? '1' : '0');
        ref.stateEl.textContent = on ? tr('masTavernOn') : tr('masTavernOff');
        css(ref.btn, { borderColor: on ? `rgba(${sl.rayA},.72)` : BD, background: on ? `rgba(${sl.rayA},.16)` : 'var(--recessed,rgba(148,163,184,.08))' });
      });
      for (const p of presetBtns) {
        const act = encoded === p.id;
        p.btn.setAttribute('aria-pressed', act ? 'true' : 'false');
        p.btn.classList?.toggle?.('is-primary', act);
      }
    };

    const commitRoster = (nextSpec) => {
      const prev = readCur(), encoded = encodeRosterSpec(nextSpec), clean = parseRosterSpec(encoded), now = nowMs();
      SLOTS.forEach((sl, i) => {
        const b = countOf(prev, sl.key), a = countOf(clean, sl.key);
        if (a > b) { states[i].cheerStart = now; states[i].cheerUntil = now + 1150; states[i].farewellUntil = 0; states[i].rippleStart = now; }
        else if (a === 0 && b > 0) { states[i].farewellUntil = now + 520; states[i].cheerUntil = 0; }
      });
      applyMascotConfig(ctx, encoded, { rerender: false });
      syncButtons();
      onRosterUpdated?.(encoded);
      drawFrame(now, true);
    };

    const toggleSlot = (idx) => {
      const sl = SLOTS[idx]; if (!sl || disposed) return;
      const next = { ...readCur() };
      if (sl.key === 'm') next.minis = !next.minis;
      else next[sl.key] = next[sl.key] > 0 ? 0 : 1;
      commitRoster(next);
    };

    SLOTS.forEach((sl, idx) => {
      const btn = css(mk(ctx, 'button', 'dock-btn', null, { type: 'button', 'data-testid': `prism-tavern-slot-${sl.key}`, 'data-tavern-slot': sl.key }), { height: 'auto', padding: '6px 4px', flexDirection: 'column', gap: '3px', border: `1px solid ${BD}`, borderRadius: '9px', minWidth: '0' });
      const head = css(mk(ctx, 'span'), { display: 'inline-flex', alignItems: 'center', gap: '4px', maxWidth: '100%' });
      head.appendChild(css(mk(ctx, 'span', null, null, { 'aria-hidden': 'true' }), { width: '7px', height: '7px', borderRadius: '2px', background: sl.hex, flexShrink: '0' }));
      head.appendChild(css(mk(ctx, 'span', null, tr(sl.lk)), { fontSize: '11px', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis' }));
      const stateEl = mk(ctx, 'span', 'prism-row-desc', '');
      btn.appendChild(head); btn.appendChild(stateEl);
      btn.addEventListener('pointerenter', () => { hoveredSlot = idx; if (isReduced()) drawFrame(nowMs(), true); });
      btn.addEventListener('pointerleave', () => { if (hoveredSlot === idx) hoveredSlot = -1; if (isReduced()) drawFrame(nowMs(), true); });
      btn.addEventListener('click', (ev) => { ev?.stopPropagation?.(); toggleSlot(idx); });
      slotBtns.push({ btn, stateEl });
      slotGrid.appendChild(btn);
    });

    for (const [pid, tk] of [['crab', 'masCrab'], ['quad', 'masQuad'], ['quad-minis', 'masQuadMinis'], ['off', 'masOff']]) {
      const pb = css(mk(ctx, 'button', 'dock-btn is-sm', tr(tk), { type: 'button', 'data-tavern-preset': pid }), { whiteSpace: 'nowrap', flexShrink: '0' });
      pb.addEventListener('click', (ev) => { ev?.stopPropagation?.(); commitRoster(parseRosterSpec(pid)); });
      presetBtns.push({ id: pid, btn: pb });
      presetBar.appendChild(pb);
    }

    const clrRect = () => { cRect = null; cRectAt = 0; };
    const getRect = () => {
      if (typeof canvas.getBoundingClientRect !== 'function') return null;
      const t = nowMs();
      if (cRect && t - cRectAt < 250 && cRect.width > 0 && cRect.height > 0) return cRect;
      const r = canvas.getBoundingClientRect();
      if (!r || !r.width || !r.height) return null;
      cRect = r; cRectAt = t; return r;
    };
    const toNdc = (ev) => {
      const r = ev ? getRect() : null; if (!r) return null;
      const u = (ev.clientX - r.left) / r.width, v = (ev.clientY - r.top) / r.height;
      return u < 0 || u > 1 || v < 0 || v > 1 ? null : { u, v, nx: u * 2 - 1, ny: 1 - v * 2 };
    };
    const pickSlot = (ev, prePt) => {
      const pt = prePt || toNdc(ev); if (!pt) return -1;
      if (webglStage && typeof webglStage.pickSlot === 'function') { const h = webglStage.pickSlot(pt.nx, pt.ny); if (h >= 0) return h; }
      return pt.v < 0.08 ? -1 : Math.max(0, Math.min(4, Math.floor(pt.u * 5)));
    };
    const onMove = (ev) => {
      if (disposed) return;
      const pt = toNdc(ev);
      if (pt) { ptrNormX = pt.nx; ptrNormY = pt.ny; ptrInside = true; webglStage?.setPointer?.(pt.nx, pt.ny, true); }
      const h = pt ? pickSlot(ev, pt) : -1;
      if (h !== hoveredSlot) { hoveredSlot = h; if (isReduced()) drawFrame(nowMs(), true); }
    };
    const onLeave = () => { hoveredSlot = -1; ptrInside = false; ptrNormX = ptrNormY = 0; webglStage?.setPointer?.(0, 0, false); if (!disposed && isReduced()) drawFrame(nowMs(), true); };
    const onClick = (ev) => { ev?.stopPropagation?.(); if (disposed) return; clrRect(); const h = pickSlot(ev, null); if (h >= 0) toggleSlot(h); };
    const bindCv = (cv) => { cv.addEventListener('pointermove', onMove, { passive: true }); cv.addEventListener('pointerleave', onLeave, { passive: true }); cv.addEventListener('click', onClick); };
    const unbindCv = (cv) => { cv.removeEventListener?.('pointermove', onMove); cv.removeEventListener?.('pointerleave', onLeave); cv.removeEventListener?.('click', onClick); };
    bindCv(canvas);

    const fallbackTo2d = () => {
      webglBlocked = true;
      if (webglStage) { try { webglStage.dispose(); } catch {} webglStage = null; }
      clrRect(); unbindCv(canvas);
      const nextCv = makeCanvas();
      if (canvas.parentNode && typeof canvas.parentNode.insertBefore === 'function') { canvas.parentNode.insertBefore(nextCv, canvas); canvas.remove?.(); }
      else { clearNode(frame); frame.appendChild(nextCv); }
      canvas = nextCv; bindCv(canvas);
      modeNote.textContent = tr('masTavern2dNote'); modeNote.hidden = false;
      if (!disposed) drawFrame(nowMs(), true);
    };

    const ensureGl = () => {
      if (webglStage || webglBlocked || disposed) return webglStage;
      const eng = resolveStageEngine(ctx); if (!eng) return null;
      try {
        const inst = eng.createStage({ canvas, doc, onContextLost: fallbackTo2d, onAtlasReady: () => { if (!disposed && !doc?.hidden) drawFrame(nowMs(), true); } });
        if (inst) { webglStage = inst; webglStage.setPointer?.(ptrNormX, ptrNormY, ptrInside); modeNote.hidden = true; return webglStage; }
      } catch {}
      webglBlocked = true; modeNote.textContent = tr('masTavern2dNote'); modeNote.hidden = false;
      return null;
    };

    const drawFrame = (now, force = false) => {
      if (disposed || doc?.hidden || wrap.isConnected === false) { if (wrap.isConnected === false) dispose(false); return; }
      if (!force && now - lastDrawAt < FRAME_GAP_MS) return;
      const dt = lastStepAt ? Math.min(80, Math.max(8, now - lastStepAt)) : 33;
      lastStepAt = now; lastDrawAt = now;
      const tickIdx = Math.floor(now / 150), light = isLight(), reduced = isReduced(), r = readCur(), art = resolveMascotArt(ctx);
      const smoothK = Math.min(1, dt / 110), slotInfos = [];
      for (let i = 0; i < SLOTS.length; i++) {
        const sl = SLOTS[i], st = states[i], cnt = countOf(r, sl.key), isHov = hoveredSlot === i;
        const target = cnt > 0 ? 1 : (isHov ? 0.45 : 0);
        st.light += (target - st.light) * (reduced ? 1 : smoothK);
        if (Math.abs(target - st.light) < 0.01) st.light = target;
        const cheering = st.cheerUntil > now, farewell = !cheering && st.farewellUntil > now;
        const cheerProg = cheering ? Math.max(0, Math.min(1, (now - st.cheerStart) / 1150)) : 0;
        const rippleProg = st.rippleStart && now - st.rippleStart < 780 ? (now - st.rippleStart) / 780 : 0;
        let pose = 'idle', jumpPx = 0, jumpWorld = 0, sym = null;
        if (cheering) { pose = sl.pose; sym = sl.sym; const arc = Math.abs(Math.sin(cheerProg * Math.PI * 2)); jumpPx = -Math.round(arc * 16); jumpWorld = arc * 0.36; }
        else if (farewell) pose = 'wave';
        else if (cnt === 0) { pose = isHov ? 'tilt' : 'sleep'; if (pose === 'sleep') sym = (tickIdx + i) % 6 < 3 ? 'z1' : 'z2'; }
        else pose = isHov ? 'tilt' : 'idle';
        slotInfos.push({ sl, st, cnt, isHov, light: st.light, cheering, farewell, cheerProg, rippleProg, kind: sl.kind, pose, sym, jumpPx, jumpWorld, breath: pose === 'idle' && (tickIdx + i * 3) % 14 === 0, blink: pose === 'idle' && (tickIdx + i * 5) % 22 === 0, animTick: tickIdx + i, clipTick: cheering ? Math.floor((now - st.cheerStart) / 120) : tickIdx + i });
      }
      const glInst = ensureGl();
      if (glInst && !glInst.isContextLost?.()) { if (glInst.render(now, { dt, light, reducedMotion: reduced, art, tickIdx, slotInfos })) return; fallbackTo2d(); return; }
      draw2dFallback(canvas, win, tickIdx, light, reduced, ptrInside, ptrNormX, art, slotInfos);
    };

    const stepLoop = (ts) => {
      rafId = 0;
      if (disposed || wrap.isConnected === false) { dispose(false); return; }
      if (doc?.hidden) return;
      drawFrame(ts || nowMs(), false);
      if (!disposed && !doc?.hidden && !isReduced()) rafId = reqAF(stepLoop);
    };
    const onVisChange = () => {
      if (disposed) return;
      if (doc?.hidden) { if (rafId) { canAF(rafId); rafId = 0; } }
      else { drawFrame(nowMs(), true); if (!rafId && !isReduced()) rafId = reqAF(stepLoop); }
    };

    const dispose = (closeModalToo = false) => {
      if (disposed) return;
      disposed = true;
      if (rafId) { canAF(rafId); rafId = 0; }
      win?.removeEventListener?.('resize', clrRect);
      doc?.removeEventListener?.('visibilitychange', onVisChange);
      if (detachObs) { try { detachObs.disconnect(); } catch {} detachObs = null; }
      unbindCv(canvas);
      if (webglStage) { try { webglStage.dispose(); } catch {} webglStage = null; }
      canvas.width = 0; canvas.height = 0;
      if (closeModalToo && modalHandle && typeof modalHandle.close === 'function') { const mh = modalHandle; modalHandle = null; try { mh.close(); } catch {} }
      if (inlineFallbackHost && wrap.parentNode === inlineFallbackHost) try { wrap.remove?.(); } catch {}
      onDisposeNotify?.(dispose);
    };

    syncButtons();
    if (typeof ctx?.openModal === 'function') {
      modalHandle = ctx.openModal({
        title: tr('masTavernTitle'), content: wrap,
        actions: [{ label: tr('masTavernClose'), variant: 'primary', onClick: (closeFn) => { closeFn(true); } }],
        onClose: () => dispose(false), onCancel: () => dispose(false),
      });
      if (wrap.parentElement?.style) wrap.parentElement.style.width = 'min(700px, 94vw)';
      if (modalHandle && typeof modalHandle.finally === 'function') modalHandle.finally(() => dispose(false));
    } else if (inlineFallbackHost) {
      clearNode(inlineFallbackHost); inlineFallbackHost.appendChild(wrap); inlineFallbackHost.hidden = false;
    }

    win?.addEventListener?.('resize', clrRect, { passive: true });
    doc?.addEventListener?.('visibilitychange', onVisChange);
    const MO = win?.MutationObserver || (typeof MutationObserver === 'function' ? MutationObserver : null);
    if (MO && wrap.parentNode) { try { detachObs = new MO(() => { if (!disposed && wrap.isConnected === false) dispose(false); }); detachObs.observe(wrap.parentNode, { childList: true }); } catch {} }
    if (!doc?.hidden) { drawFrame(nowMs(), true); if (!isReduced()) rafId = reqAF(stepLoop); }
    return { wrap, dispose };
  }

  return { openStage };
});
