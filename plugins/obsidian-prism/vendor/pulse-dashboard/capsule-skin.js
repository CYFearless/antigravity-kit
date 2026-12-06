(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agPrismCapsuleSkin = factory();
})(globalThis, function () {
  'use strict';

  const C = {
    mono: ['475569 94a3b8 cbd5e1', '334155 475569 64748b'],
    iris: ['5b21b6 8b5cf6 c084fc', '5b21b6 7c3aed a855f7'],
    amber: ['92400e f59e0b fcd34d', '92400e d97706 ea580c'],
    cobalt: ['1b49b2 3186ff 5cc6fc', '1d4ed8 2563eb 0284c7'],
    critical: ['c75714 f59e0b ffdb47', '7c3aed ea580c f59e0b'],
  };

  const WP_EVENT = 'ag-prism-wp-vars-updated';
  const WP_ATTRS = Object.freeze(['data-ag-wp-live', 'data-ag-wp-tint']);
  const OFF = Object.freeze({ on: false, sig: 'off', base: null, glow: null, hex: null, f32: null });
  const cache = new WeakMap();
  const cl = (n) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (c) => '#' + c.map((n) => cl(n).toString(16).padStart(2, '0')).join('');
  const toF32 = (c) => new Float32Array([cl(c[0]) / 255, cl(c[1]) / 255, cl(c[2]) / 255]);

  function parseRgb(raw) {
    if (typeof raw !== 'string') return null;
    const s = raw.trim();
    if (!s) return null;
    if (s[0] === '#') {
      const h = s.slice(1), n = h.length;
      const x = n === 3 || n === 4 ? h.replace(/./g, '$&$&') : n === 6 || n === 8 ? h : '';
      const v = x ? parseInt(x.slice(0, 6), 16) : NaN;
      return Number.isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : null;
    }
    const m = s.match(/^(?:rgba?\s*\(\s*)?(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i);
    return m ? [cl(+m[1]), cl(+m[2]), cl(+m[3])] : null;
  }

  const liveOf = (h) => (h && (typeof h.hasAttribute === 'function' ? h.hasAttribute(WP_ATTRS[0]) : h.getAttribute?.(WP_ATTRS[0]) != null) ? (h.getAttribute?.(WP_ATTRS[0]) || '1') : '');
  const isWpActive = (d) => Boolean(liveOf(d?.documentElement) && d?.documentElement?.getAttribute?.(WP_ATTRS[1]) !== '0');
  const invalidateWpCache = (d) => { const r = cache.get(d || (typeof document !== 'undefined' ? document : null)); if (r) r.d = 1; };

  const SPECS = ['prism-0,vibrant,vibrant-hex', 'prism-1,prism-0,vibrant', 'glow-0,prism-2,prism-0', 'glow-1,prism-1', 'glow-2,prism-2'];
  const pick = (st, spec) => {
    if (!st) return null;
    const gp = typeof st.getPropertyValue === 'function';
    for (const k of spec.split(',')) {
      for (const sfx of k.endsWith('-hex') ? [''] : ['-rgb', '']) {
        try { const p = parseRgb(gp ? st.getPropertyValue('--ag-wp-' + k + sfx) : st['--ag-wp-' + k + sfx]); if (p) return p; } catch {}
      }
    }
    return null;
  };

  function readWpVialState(doc, win) {
    const d = doc || (typeof document !== 'undefined' ? document : null), h = d?.documentElement;
    if (!h) return OFF;
    const lv = liveOf(h), tt = h.getAttribute?.(WP_ATTRS[1]) ?? '';
    let r = cache.get(d);
    if (r && !r.d && r.lv === lv && r.tt === tt) return r.v;
    if (!r) cache.set(d, r = { d: 1, lv: '', tt: '', v: OFF });
    r.lv = lv; r.tt = tt; r.d = 0;
    if (!lv || tt === '0') return (r.v = OFF);

    const o = SPECS.map((sp) => pick(h.style, sp));
    if (o.some((x) => !x)) {
      const gcs = (win || d.defaultView || (typeof window !== 'undefined' ? window : null))?.getComputedStyle || (typeof getComputedStyle === 'function' ? getComputedStyle : null);
      if (typeof gcs === 'function') {
        try { const cs = gcs(h); for (let i = 0; i < 5; i++) if (!o[i]) o[i] = pick(cs, SPECS[i]); } catch {}
      }
    }
    const base = o[0] || o[2], g0 = o[2] || base;
    if (!base || !g0) return (r.v = OFF);
    const b1 = o[1] || base, g1 = o[3] || g0, g2 = o[4] || g1, hex = [toHex(base), toHex(b1), toHex(g0)];
    return (r.v = Object.freeze({
      on: true, sig: hex.join('') + toHex(g1) + toHex(g2), base, glow: [g0, g1, g2], hex,
      f32: { base: toF32(base), g0: toF32(g0), g1: toF32(g1), g2: toF32(g2) },
    }));
  }

  function palette(dark, theme, accent, critical, doc, win) {
    if (doc) { const wp = readWpVialState(doc, win); if (wp.on) return wp.hex.slice(); }
    const tone = critical ? 'critical' : accent === 'follow' ? (theme === 'warm' ? 'amber' : 'cobalt') : accent;
    return (C[tone] || C.cobalt)[dark ? 0 : 1].split(' ').map((x) => '#' + x);
  }

  function hostPal(dark, theme, accent, critical, fill, doc, win) {
    const wp = readWpVialState(doc, win);
    const k1 = wp.on ? wp.hex : palette(dark, theme, accent, 0);
    const cs = wp.on ? wp.hex : (critical ? palette(dark, theme, accent, 1) : k1);
    const ti = wp.on ? 0 : 1;
    return [cs, [k1[0], k1[1], k1[2], k1[ti] + (dark ? '29' : '1f'), cs[ti], Math.max(0, Math.min(100, (fill || 0) * 100)).toFixed(1) + '%'], wp.on];
  }

  function bindWp(win, doc, fn) {
    if (!win?.addEventListener) return () => {};
    const h = () => { invalidateWpCache(doc); fn(); };
    win.addEventListener(WP_EVENT, h);
    return () => { try { win.removeEventListener(WP_EVENT, h); } catch {} };
  }

  function isDark(host, doc) {
    const s = host?.getAttribute?.('data-pulse-theme') || doc?.documentElement?.getAttribute?.('data-ag-cs-theme') || host?.style?.getPropertyValue?.('--pulse-scheme')?.trim?.();
    if (s === 'light' || s === 'dark') return s === 'dark';
    return !/(?:^|\s)(?:theme-light|light-theme|light)(?:\s|$)/.test([doc?.body, doc?.documentElement].map((e) => e?.getAttribute?.('class')).join(' '));
  }

  const DIAG = 'linear-gradient(-45deg,rgba(8,10,16,.44) 25%,$t 25% 50%,rgba(8,10,16,.44) 50% 75%,$t 75%)';
  const wpCss = ('@keyframes pv-wp-pulse{0%,100%{$b0 0 0 1px var(--w1),0 0 8px -2px var(--w2)}50%{$b0 0 0 1.25px $mvar(--em) 88%,#fff),0 0 15px -1px var(--w2)}}$w{--w1:$mvar(--em) 74%,#fff);--w2:$mvar(--em) 62%,$t);--w3:$mvar(--em) 42%,$t);--wg:linear-gradient(90deg,var(--g0),var(--ac) 58%,var(--em));--wd:' + DIAG + '}$w .pv-cb>i{background:var(--wg)}$w .pv-btn::before{background:var(--em);$b0 0 6px var(--w2)}$w .pv-btn[data-mode="bar"]::before{background:var(--g0)}$w :is(.pv-btn:hover,.pv-btn[data-mode="bar"],.group-trigger:hover,select:hover){border-color:var(--w3)}$w :is(.pv-btn:hover,.pv-btn[data-mode="bar"]){background:$mvar(--g0) 18%,$t)}$w .pv-th{background:var(--w1);$b0 0 5px var(--w2)}$w .pv-cmp{border-color:var(--w1);background:var(--wd) 0 0/8px 8px,$mvar(--g0) 24%,$t);color:var(--w1);$b0 0 10px -2px var(--w2)}$w .pv-cmp:hover{background:var(--wd) 0 0/8px 8px,var(--w3)}$c #context-percent,$w .pv-hd strong[data-warn="1"]{color:var(--w1);text-shadow:0 0 10px var(--w2)}$c :is(#context-ring,.pv-cb,.pv-cmp,.pv-well),$w .pv-bw[data-warn="1"] .pv-trk{$b0 0 0 1px var(--w1),0 0 10px -1px var(--w2);animation:pv-wp-pulse 1.5s ease-in-out infinite}$c .pv-cb>i{background:var(--wd) 0 0/7px 7px,var(--wg)}$w .pv-bw[data-warn="1"] .pv-seg{background-image:var(--wd),linear-gradient(#fff4,$t 78%);background-size:8px 8px,100% 100%}$c .pv-well{border:1px solid var(--w3);border-radius:calc(var(--cr,10px) - 2px)}:host(:is([data-pv-motion="off"],[data-pv-motion="subtle"])) $s{animation:none!important}@media (prefers-reduced-motion:reduce){:host(:not([data-pv-ignore-rm="1"])) $s{animation:none!important}}')
    .replace(/\$m/g, 'color-mix(in srgb,')
    .replace(/\$t/g, 'transparent')
    .replace(/\$b/g, 'box-shadow:')
    .replace(/\$w/g, ':host([data-pv-wp="1"])')
    .replace(/\$c/g, ':host([data-pv-wp="1"][data-pv-crit="1"])')
    .replace(/\$s/g, ':is(.pv-trk,.pv-cmp,.pv-well,#context-ring,.pv-cb)');

  const CAP = '#context-ring{display:inline-block!important;position:relative;width:18px!important;height:5px!important;flex:none;border-radius:999px!important;overflow:hidden;box-shadow:inset 0 1px 1.5px #0006;transform:none!important;transition:none!important;will-change:auto!important;background:var(--pulse-track,#94a3b840)!important}#context-ring::after{content:"";position:absolute;inset:0 auto 0 0;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--capsule-base),var(--capsule-tint))!important;width:var(--capsule-fill)}';
  const WCAP = '#context-ring{box-shadow:0 0 0 1px var(--capsule-em),0 0 8px -1px var(--capsule-tint)!important}#context-ring::after{background:' + DIAG.replace(/\$t/g, 'transparent') + ' 0 0/7px 7px,linear-gradient(90deg,var(--capsule-base),var(--capsule-tint),var(--capsule-em))!important}';

  function createStaticSkins(doc, theme, accent) {
    const m = new Map();
    const remove = (h) => { const e = m.get(h); e?.s?.remove?.(); m.delete(h); return e; };
    function paint(h, frac, warn) {
      const rt = h?.shadowRoot;
      if (!rt) return;
      const lb = (rt.getElementById?.('context-percent') || rt.querySelector?.('#context-percent'))?.textContent;
      let k = m.get(h);
      if (!k) {
        if (!doc?.createElement) return;
        const s = doc.createElement('style'); s.setAttribute('data-pv-static', '1'); rt.appendChild(s);
        m.set(h, k = { s, f: 0 });
      }
      if (frac != null) k.f = frac; else if (lb !== k.l) k.f = (parseFloat(lb) || 0) / 100;
      k.l = lb; k.w = warn ?? (k.w ? k.f > .78 : k.f >= .8);
      const wp = readWpVialState(doc).on, [b, t, e] = palette(isDark(h, doc), theme(), accent(), k.w, doc);
      const css = CAP + (wp && k.w ? WCAP : '') + `#context-ring{--capsule-base:${b};--capsule-tint:${t}${e ? ';--capsule-em:' + e : ''};--capsule-fill:${Math.max(0, Math.min(100, k.f * 100)).toFixed(1)}%}`;
      if (k.s.textContent !== css) k.s.textContent = css;
    }
    return {
      paint, remove,
      clear() { for (const h of m.keys()) remove(h); },
      refresh() { for (const h of m.keys()) h.isConnected === false ? remove(h) : paint(h); },
      reconcile(hs, sel, prev, vis) {
        const ls = Array.isArray(hs) ? hs : [];
        for (const h of m.keys()) if (!ls.includes(h) || !vis(h)) remove(h);
        for (const h of ls) if (h !== sel && h !== prev && vis(h)) paint(h);
      },
    };
  }

  return { WP_EVENT, WP_ATTRS, wpCss, parseRgb, isWpActive, invalidateWpCache, readWpVialState, palette, hostPal, bindWp, isDark, createStaticSkins };
});
