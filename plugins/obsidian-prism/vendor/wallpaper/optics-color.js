// Obsidian Prism - Ch7 v4 Optical Color Science & OKLCH Calibration Module (0 deps, IIFE + CJS)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const { min, max, abs, cbrt, sqrt, pow, round, cos, sin, atan2, exp, hypot, PI } = Math;
  const STAGE_MODES = ['melt', 'island', 'aperture'];
  const OPTICAL_PRESETS = {
    focus: { exposure: 0.22, blurPx: 0, zonalReadingMask: 0.94, zonalSidebarTrans: 0.44, dimOverlay: 0.56 },
    balanced: { exposure: 0.40, blurPx: 0, zonalReadingMask: 0.90, zonalSidebarTrans: 0.64, dimOverlay: 0.42 },
    airy: { exposure: 0.62, blurPx: 0, zonalReadingMask: 0.86, zonalSidebarTrans: 0.78, dimOverlay: 0.26 },
  };
  const DEFAULT_THEME_PROFILES = {
    'obsidian-dark': { isLight: false, isWarm: false, scrimRgb: [11, 11, 14], sidebarRgb: [9, 9, 11], fgRgb: [236, 236, 239], accentRgb: [91, 137, 214] },
    'warm-dark': { isLight: false, isWarm: true, scrimRgb: [20, 20, 19], sidebarRgb: [16, 16, 15], fgRgb: [238, 236, 230], accentRgb: [217, 119, 87] },
    'crystal-light': { isLight: true, isWarm: false, scrimRgb: [244, 247, 251], sidebarRgb: [232, 238, 246], fgRgb: [15, 23, 42], accentRgb: [37, 99, 235] },
    'alabaster-light': { isLight: true, isWarm: true, scrimRgb: [246, 244, 238], sidebarRgb: [235, 230, 220], fgRgb: [30, 27, 24], accentRgb: [201, 100, 66] },
  };

  function clampNum(v, lo, hi, fb) { const n = Number(v); return Number.isFinite(n) ? min(hi, max(lo, n)) : fb; }
  const cl = clampNum, r2 = (v) => Number(v.toFixed(2)), r4 = (v) => Number(v.toFixed(4));
  const RAD = 180 / PI, DEG = PI / 180, _ok = new Float64Array(5);

  const APCA_VERSION = '0.0.98G-4g';
  const PRISM_PERSONAS = Object.freeze(['achromatic-silver', 'muted-pastel', 'monochrome-jewel', 'duotone-contrast', 'polychrome-prism']);
  const PRISM_PERSONA_SET = new Set(PRISM_PERSONAS);
  const APCA_LUT = new Float64Array(256), SRGB_LUT = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    APCA_LUT[i] = pow(c, 2.4);
    SRGB_LUT[i] = c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  }

  function parseRgb(rgb, fb) {
    if (Array.isArray(rgb) && rgb.length >= 3) return [cl(rgb[0], 0, 255, 0), cl(rgb[1], 0, 255, 0), cl(rgb[2], 0, 255, 0)];
    if (typeof rgb === 'string') {
      const m = /^#?([0-9a-f]{6})$/i.exec(rgb.trim());
      if (m) { const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
    }
    if (rgb && typeof rgb === 'object' && 'r' in rgb) return [cl(rgb.r, 0, 255, 0), cl(rgb.g, 0, 255, 0), cl(rgb.b, 0, 255, 0)];
    return fb ? fb.slice() : [0, 0, 0];
  }
  function srgbToLinear(c255) {
    const n = cl(c255, 0, 255, 0), i = n | 0;
    if (i === n) return SRGB_LUT[i];
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
  }
  function linearToSrgb255(lin) {
    const c = cl(lin, 0, 1, 0), s = c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1 / 2.4) - 0.055;
    return round(cl(s * 255, 0, 255, 0));
  }
  const relativeLuminance = (rgb) => 0.2126 * srgbToLinear(rgb[0]) + 0.7152 * srgbToLinear(rgb[1]) + 0.0722 * srgbToLinear(rgb[2]);

  // Unified OKLab/OKLCH core: writes [okL, okA, okB, okC, okH] into caller's out buffer (0 heap allocs)
  function linToOklabLch(rl, gl, bl, out) {
    const lm = 0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl;
    const mm = 0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl;
    const sm = 0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl;
    const l_ = lm > 0 ? cbrt(lm) : 0, m_ = mm > 0 ? cbrt(mm) : 0, s_ = sm > 0 ? cbrt(sm) : 0;
    const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
    const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
    let H = atan2(B, A) * RAD;
    if (H < 0) H += 360;
    out[0] = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
    out[1] = A; out[2] = B; out[3] = sqrt(A * A + B * B); out[4] = H;
    return out;
  }
  const rgbBytesToOklabLch = (r, g, b, out) => linToOklabLch(SRGB_LUT[r], SRGB_LUT[g], SRGB_LUT[b], out || _ok);

  function rgbToOklch(rgb) {
    linToOklabLch(srgbToLinear(rgb[0]), srgbToLinear(rgb[1]), srgbToLinear(rgb[2]), _ok);
    return { L: cl(_ok[0], 0, 1, 0.5), C: cl(_ok[3], 0, 0.4, 0), H: round(_ok[4]) % 360 };
  }
  function srgbToOklch(rgb) {
    const c = parseRgb(rgb, [128, 128, 128]);
    const rl = SRGB_LUT[round(c[0])], gl = SRGB_LUT[round(c[1])], bl = SRGB_LUT[round(c[2])];
    linToOklabLch(rl, gl, bl, _ok);
    const yn = 0.2126729 * rl + 0.7151522 * gl + 0.0721750 * bl;
    const fy = yn > 216 / 24389 ? cbrt(yn) : ((24389 / 27) * yn + 16) / 116;
    return { L: r4(cl(_ok[0], 0, 1, 0.5)), C: r4(cl(_ok[3], 0, 0.4, 0)), H: r2(_ok[4] % 360), tone: r2(cl(116 * fy - 16, 0, 100, 50)) };
  }
  function oklchToLinearRgb(L, C, Hdeg) {
    const hr = Hdeg * DEG, A = C * cos(hr), B = C * sin(hr);
    const l_ = L + 0.3963377774 * A + 0.2158037573 * B, m_ = L - 0.1055613458 * A - 0.0638541728 * B, s_ = L - 0.0894841775 * A - 1.291485548 * B;
    const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  }
  function oklchToRgb(L, C, Hdeg) {
    const lin = oklchToLinearRgb(L, C, Hdeg);
    return [linearToSrgb255(lin[0]), linearToSrgb255(lin[1]), linearToSrgb255(lin[2])];
  }
  const normHue = (h) => { const n = Number(h); return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0; };
  const hueDistance = (a, b) => { const d = abs(normHue(a) - normHue(b)); return d > 180 ? 360 - d : d; };
  function lerpHue(a, b, t) {
    let d = normHue(b) - normHue(a);
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return normHue(a + d * cl(t, 0, 1, 0));
  }
  function maxSrgbC(L, H) {
    const lc = cl(L, 0, 1, 0.5), hn = normHue(H);
    let lo = 0, hi = 0.34;
    for (let i = 0; i < 13; i++) {
      const m = (lo + hi) * 0.5, q = oklchToLinearRgb(lc, m, hn);
      if (q[0] >= -5e-4 && q[0] <= 1.0005 && q[1] >= -5e-4 && q[1] <= 1.0005 && q[2] >= -5e-4 && q[2] <= 1.0005) lo = m;
      else hi = m;
    }
    return lo;
  }
  function oklchToRgbGamutSafe(L, C, Hdeg) {
    const lc = cl(L, 0, 1, 0.5), cc = cl(C, 0, 0.4, 0), H = normHue(Hdeg);
    return oklchToRgb(lc, min(cc, maxSrgbC(lc, H)), H);
  }

  // Narrow 2-zone chromatic scalpel: muddy olive/dark ochre (H 72..122) & toxic neon green (H 125..150)
  function fixDislikedOklch(L, C, H, opts) {
    const h = normHue(H), lc = cl(L, 0, 1, 0.5), cc = cl(C, 0, 0.4, 0);
    const light = Boolean(opts && opts.light), strict = Boolean(opts && opts.strict);
    if (opts && (opts.achromatic || opts.persona === 'achromatic-silver')) return { L: lc, C: cc, H: h, fixed: false };
    if (h >= 72 && h < 92 && cc > 0.045 && lc < (strict ? 0.72 : 0.68)) {
      return { L: light ? lc : max(lc, 0.75), C: min(cc, light ? 0.135 : 0.180), H: light ? 72 : 70, fixed: true };
    }
    if (h >= 92 && h <= 122 && cc > 0.045 && (lc < 0.74 || (strict && lc < 0.90))) {
      const tg = h >= 107;
      return { L: light ? lc : max(lc, 0.75), C: min(cc, light ? 0.130 : (tg ? 0.168 : 0.180)), H: tg ? 152 : (light ? 72 : 70), fixed: true };
    }
    if (h >= 125 && h <= 150 && cc > 0.165) return { L: lc, C: min(cc, 0.168), H: max(h + 6, 152), fixed: true };
    return { L: lc, C: cc, H: h, fixed: false };
  }

  function oklabDeltaE(a, b) {
    const o1 = Array.isArray(a) ? srgbToOklch(a) : a, o2 = Array.isArray(b) ? srgbToOklch(b) : b;
    if (!o1 || !o2) return 0;
    const r1 = normHue(o1.H) * DEG, r2h = normHue(o2.H) * DEG;
    const dL = (o1.L || 0) - (o2.L || 0), dA = (o1.C || 0) * cos(r1) - (o2.C || 0) * cos(r2h), dB = (o1.C || 0) * sin(r1) - (o2.C || 0) * sin(r2h);
    return r4(sqrt(dL * dL + dA * dA + dB * dB));
  }

  const _isR = (h) => h >= 342 || h <= 34, _isG = (h) => h >= 115 && h <= 168;
  const _isBl = (h) => h >= 205 && h <= 285, _isDy = (h) => h >= 72 && h <= 132, _isCoolB = (h) => h >= 195 && h <= 275;
  const _cineBlueB = (h) => ((h >= 42 && h <= 76) || h >= 332 || h <= 24 ? 1.45 : (h >= 282 && h <= 315 ? 0.95 : 0));
  const isGlowPairBad = (a, b) => (_isR(a) && _isG(b)) || (_isG(a) && _isR(b)) || (_isBl(a) && _isDy(b)) || (_isBl(b) && _isDy(a));

  function evaluateUglyColorPenalty(L, C, H, groundH) {
    const h = normHue(H), lc = cl(L, 0, 1, 0.5), cc = cl(C, 0, 0.4, 0);
    if (cc < 0.025) return 0;
    let pen = 0;
    if (h >= 78 && h <= 126) pen += h >= 86 ? 2.4 : (lc < 0.76 ? 1.8 : 0.9);
    if (h >= 44 && h <= 92 && lc < 0.68 && cc > 0.04) pen += (0.68 - lc) * 6.5;
    if (h >= 120 && h <= 152 && (cc > 0.145 || h < 146)) pen += 1.9 + max(0, cc - 0.145) * 12;
    if (Number.isFinite(groundH)) {
      const gh = normHue(groundH);
      if ((_isR(h) && _isG(gh)) || (_isG(h) && _isR(gh))) pen += 4.2;
      if (_isBl(gh) && _isDy(h)) pen += 3.6;
      if (_isCoolB(gh) && h >= 135 && h <= 200) pen += 2.2;
      if (_isBl(h) && gh >= 78 && gh <= 128 && lc < 0.64) pen += 1.2;
    }
    return r4(pen);
  }

  function solveGlowStop(H, tL, tC, gOk, gHRef, minDe, hero) {
    const h = fixDislikedOklch(tL, tC, H, { strict: true }).H, br = gOk.L > 0.65;
    const lLo = hero ? (br ? 0.56 : 0.68) : (br ? 0.62 : 0.70), lHi = br ? 0.84 : 0.83;
    const cLim = hero ? (br ? 0.256 : 0.222) : 0.198, aimL = hero && br ? 0.63 : tL;
    let best = null, bestS = -1e9;
    for (let k = 0; k <= 12; k++) {
      const cL = lLo + (lHi - lLo) * (k / 12), rgb = oklchToRgb(cL, min(maxSrgbC(cL, h), hero && br ? cLim : tC), h), ok = srgbToOklch(rgb);
      const dE = oklabDeltaE(ok, gOk), ugly = evaluateUglyColorPenalty(ok.L, ok.C, ok.H, gHRef);
      const sc = min(ok.C, cLim) * 3.8 - abs(ok.L - aimL) * (dE >= minDe ? 0.5 : 0.12) - ugly * 6.5 + (dE >= minDe ? min(dE, 0.56) * 0.8 : -(minDe - dE) * 38);
      if (sc > bestS) { bestS = sc; best = { rgb, ok, dE, ugly }; }
    }
    return best;
  }

  function pickGlowWing(cands, used, gOk, gHRef, tL, tC, aimRef, aimGap, h0) {
    const coolB = gHRef !== null && _isCoolB(gHRef);
    let best = null, bestS = -1e9;
    for (let i = 0; i < cands.length; i++) {
      const c = solveGlowStop(cands[i], tL, tC, gOk, gHRef, 0.18, false), h = c.ok.H;
      let sc = min(0.20, c.ok.C) * 2.6 - c.ugly * 14, minG = 360;
      if (coolB && used.length >= 2) sc += _cineBlueB(h) * 0.9;
      for (let j = 0; j < used.length; j++) {
        const uh = used[j].ok.H, g = hueDistance(h, uh);
        if (g < minG) minG = g;
        if (isGlowPairBad(h, uh)) sc -= 20;
      }
      if (minG < 28) sc -= 10 + (28 - minG) * 0.8;
      sc += 1.8 * exp(-pow((hueDistance(h, aimRef) - aimGap) / 30, 2));
      if (used.length >= 3 && max(hueDistance(h0, used[1].ok.H), hueDistance(h0, h), hueDistance(used[1].ok.H, h)) >= 62) sc += 1.4;
      if (sc > bestS) { bestS = sc; best = c; }
    }
    return best;
  }

  function solveGlowHero(gH, gOk, gRef, faList) {
    const gCh = gRef !== null, wG = cos((gH - 42) * DEG), coolB = gCh && _isCoolB(gH);
    for (let i = 0; i < faList.length; i++) {
      const f = faList[i], ok = f?.oklch || (f?.rgb ? srgbToOklch(f.rgb) : null);
      if (!ok || ok.C < 0.055 || (Number.isFinite(f.areaRatio) && f.areaRatio < 0.006)) continue;
      if (coolB && ok.H >= 135 && ok.H <= 215) continue;
      if ((gCh && hueDistance(ok.H, gH) < 45) || evaluateUglyColorPenalty(ok.L, ok.C, ok.H, gRef) >= 0.5) continue;
      const c = solveGlowStop(ok.H, 0.77, 0.21, gOk, gRef, 0.24, true);
      if ((!gCh || hueDistance(c.ok.H, gH) >= 45) && c.dE >= 0.24 && c.ugly < 0.45) return { g0: c, mode: 'figure-accent', tpl: 'figure' };
    }
    let best = null, bestS = -1e9, tpl = 'split-comp';
    for (let off = 60; off <= 300; off += 15) {
      const c = solveGlowStop(normHue(gH + off), 0.77, 0.214, gOk, gRef, 0.28, true), dH = hueDistance(c.ok.H, gH), w0 = cos((c.ok.H - 42) * DEG);
      let sc = 2.4 * exp(-pow((dH - 142) / 54, 2)) + min(0.55, c.dE) * 2.8 + min(0.22, c.ok.C) * 3.0 - c.ugly * 16 + (wG * w0 < 0 ? 2.2 * min(1, abs(w0 - wG) * 0.75) : -0.5) + (coolB ? _cineBlueB(c.ok.H) : 0);
      if (dH < 55) sc -= 25 + (55 - dH) * 0.5;
      if (c.dE < 0.28) sc -= 35 + (0.28 - c.dE) * 90;
      if (sc > bestS) { bestS = sc; best = c; tpl = dH >= 142 ? 'split-comp' : dH >= 112 ? 'warm-cool' : dH >= 85 ? 'jewel-triad' : 'dispersion'; }
    }
    return { g0: best, mode: 'template-breakout', tpl };
  }

  function rgbToHex(rgb) {
    const a = parseRgb(rgb, [154, 161, 173]);
    return '#' + [0, 1, 2].map((i) => cl(round(a[i]), 0, 255, 0).toString(16).padStart(2, '0')).join('');
  }
  const rgbTuple = (rgb) => `${rgb[0]},${rgb[1]},${rgb[2]}`;
  const rgbCss = (rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  const mixRgb = (a, b, t) => { const k = cl(t, 0, 1, 0); return [round(a[0] * (1 - k) + b[0] * k), round(a[1] * (1 - k) + b[1] * k), round(a[2] * (1 - k) + b[2] * k)]; };
  const contrastRatioFromLuma = (l1, l2) => (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05);

  // Authoritative APCA-W3 (0.0.98G-4g)
  const apcaCh = (v) => { const c = cl(v, 0, 255, 0), i = c | 0; return i === c ? APCA_LUT[i] : pow(c / 255, 2.4); };
  function apcaY(rgb) {
    const y = 0.2126729 * apcaCh(rgb[0]) + 0.7151522 * apcaCh(rgb[1]) + 0.0721750 * apcaCh(rgb[2]);
    return y <= 0 ? pow(0.022, 1.414) : (y > 0.022 ? y : y + pow(0.022 - y, 1.414));
  }
  function apcaRaw(txt, bg) {
    const tY = apcaY(txt), bY = apcaY(bg);
    if (abs(bY - tY) < 0.0005) return 0;
    if (bY > tY) { const s = (pow(bY, 0.56) - pow(tY, 0.57)) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100; }
    const s = (pow(bY, 0.65) - pow(tY, 0.62)) * 1.14;
    return s > -0.1 ? 0 : (s + 0.027) * 100;
  }
  const computeApcaLc = (t, b) => r2(apcaRaw(parseRgb(t, [236, 236, 239]), parseRgb(b, [11, 11, 14])));

  function solveApcaSafeReaderAlpha(panelRgb, bgRgb, textRgb, targetLc) {
    const goal = cl(targetLc !== undefined ? targetLc : 85, 15, 105, 85);
    const p = parseRgb(panelRgb, [14, 14, 18]), b = parseRgb(bgRgb, [128, 128, 128]), t = parseRgb(textRgb, [236, 236, 239]);
    const pLc = apcaRaw(t, p), wantPos = pLc >= 0, enf = abs(pLc) >= 12, bl = [0, 0, 0];
    const ok = (a) => {
      const iv = 1 - a;
      bl[0] = p[0] * a + b[0] * iv; bl[1] = p[1] * a + b[1] * iv; bl[2] = p[2] * a + b[2] * iv;
      const lc = apcaRaw(t, bl);
      return (!enf || (wantPos ? lc >= 0 : lc <= 0)) && abs(lc) >= goal;
    };
    let lo = 0.06, hi = 0.98;
    if (ok(lo)) return lo;
    if (!ok(hi)) return hi;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) * 0.5; if (ok(m)) hi = m; else lo = m; }
    return r4(hi);
  }

  function computeEffectiveContrast(wallLuma, readerAlpha, blurPx, tp) {
    const br = cl(blurPx / 24, 0, 1, 0) * 0.032, ea = cl(readerAlpha + br * (1 - readerAlpha), 0, 0.99, 0.88);
    return contrastRatioFromLuma(relativeLuminance(tp.fgRgb), relativeLuminance(tp.scrimRgb) * ea + wallLuma * (1 - ea));
  }

  function solveMinSafeReaderAlpha(wallLuma, blurPx, tp, targetRatio, apcaTargetLc) {
    const goal = Number.isFinite(targetRatio) ? targetRatio : 7.0;
    const sL = Array.isArray(wallLuma) ? relativeLuminance(wallLuma) : cl(wallLuma, 0, 1, 0.5);
    let lo = 0.06, hi = 0.98, wcagA;
    if (computeEffectiveContrast(sL, lo, blurPx, tp) >= goal) wcagA = lo;
    else if (computeEffectiveContrast(sL, hi, blurPx, tp) < goal) wcagA = hi;
    else {
      for (let i = 0; i < 16; i++) { const m = (lo + hi) * 0.5; if (computeEffectiveContrast(sL, m, blurPx, tp) >= goal) hi = m; else lo = m; }
      wcagA = hi;
    }
    const apcaGoal = apcaTargetLc === 0 ? 0 : cl(apcaTargetLc !== undefined ? apcaTargetLc : 85, 0, 105, 85);
    if (apcaGoal <= 0 || !tp || !tp.scrimRgb || !tp.fgRgb) return wcagA;
    const g = Array.isArray(wallLuma) ? 0 : linearToSrgb255(sL);
    const rawA = solveApcaSafeReaderAlpha(tp.scrimRgb, Array.isArray(wallLuma) ? wallLuma : [g, g, g], tp.fgRgb, apcaGoal);
    const br = cl(blurPx / 24, 0, 1, 0) * 0.032;
    const apcaA = br > 0 ? cl((rawA - br) / (1 - br), 0.06, 0.98, rawA) : rawA;
    return cl(max(wcagA, apcaA), 0.06, 0.98, wcagA);
  }

  function enforceSurfaceApcaFloor(surfaceRgb, fgRgb, isLight, targetLc) {
    let cur = surfaceRgb.slice(), anchor = isLight ? [252, 253, 255] : [8, 8, 11];
    for (let s = 0; s < 5 && abs(computeApcaLc(fgRgb, cur)) < targetLc; s++) cur = mixRgb(cur, anchor, 0.28);
    return cur;
  }

  function deriveCohesiveSurfaceTokens(swatchRgb, tp, surfaceCohesion) {
    const coh = cl(surfaceCohesion, 0, 1, 0.75), isL = Boolean(tp && tp.isLight);
    const isW = Boolean(tp && (tp.isWarm || tp.key === 'warm-dark' || tp.key === 'alabaster-light'));
    const fg = (tp && tp.fgRgb) || (isL ? [15, 23, 42] : [236, 236, 239]);
    const ok = rgbToOklch(swatchRgb || (tp && tp.accentRgb) || [91, 137, 214]);
    const hasH = ok.C >= 0.01, hue = hasH ? ok.H : (isW ? 58 : 252), isChr = ok.C >= 0.028;
    const baseC = min(0.032, (hasH ? min(0.032, max(0.012, ok.C * 0.24)) : (isW ? 0.009 : 0.007)) * coh);
    const effC = isL ? (isChr ? cl(min(0.042, max(0.022, ok.C * 0.24)) * coh, 0.014, 0.042, 0.026) : min(0.014, baseC * 0.65)) : baseC;
    const codeC = min(0.008, effC * (isL ? 0.30 : 0.32));
    const rawGC = isL ? (isChr ? cl(0.026 + min(1, ok.C / 0.18) * 0.026, 0.026, 0.052, 0.036) : (isW ? 0.012 : 0.008)) : (hasH ? cl(0.022 + min(1, ok.C / 0.18) * 0.024, 0.022, 0.046, 0.032) : (isW ? 0.025 : 0.022));
    const gC = isL ? (isChr ? cl(0.026 + (rawGC - 0.026) * max(0.35, coh), 0.026, 0.052, 0.036) : rawGC) : cl(0.022 + (rawGC - 0.022) * max(0.35, coh), 0.022, 0.046, 0.032);
    const gL = isL ? cl((isW ? 0.948 : 0.954) + (ok.L - 0.50) * 0.024, 0.935, 0.968, 0.952) : cl((isW ? 0.184 : 0.176) + (ok.L - 0.45) * 0.024, 0.165, 0.195, 0.180);
    const glassRgb = oklchToRgb(gL, gC, hue), glassCss = `${glassRgb[0]}, ${glassRgb[1]}, ${glassRgb[2]}`;
    const bScr = (tp && tp.scrimRgb) || (isL ? (isW ? [246, 244, 238] : [244, 247, 251]) : (isW ? [20, 20, 19] : [11, 11, 14]));
    const bSid = (tp && tp.sidebarRgb) || (isL ? (isW ? [235, 230, 220] : [232, 238, 246]) : (isW ? [16, 16, 15] : [9, 9, 11]));

    const l0 = enforceSurfaceApcaFloor(mixRgb(bScr, oklchToRgb(isL ? (isW ? 0.950 : 0.956) : (isW ? 0.172 : 0.156), effC * 0.88, hue), coh), fg, isL, 85);
    const l1 = enforceSurfaceApcaFloor(mixRgb(bSid, oklchToRgb(isL ? (isW ? 0.936 : 0.944) : (isW ? 0.190 : 0.174), effC * 0.94, hue), coh), fg, isL, 82);
    const l2 = mixRgb(isL ? glassRgb : (isW ? [27, 26, 24] : [19, 20, 24]), oklchToRgb(isL ? 0.972 : (isW ? 0.220 : 0.206), isL ? effC * 0.65 : effC, hue), coh);
    const l3 = mixRgb(isL ? glassRgb : (isW ? [33, 31, 29] : [24, 25, 31]), oklchToRgb(isL ? 0.980 : (isW ? 0.248 : 0.234), isL ? effC * 0.50 : effC, hue), coh);
    const l4 = mixRgb(isL ? glassRgb : (isW ? [41, 38, 35] : [31, 33, 41]), oklchToRgb(isL ? 0.988 : (isW ? 0.280 : 0.266), isL ? effC * 0.36 : effC * 0.94, hue), coh);
    const codeRgb = oklchToRgb(isL ? 0.954 : (isW ? 0.156 : 0.144), codeC, hue);
    const codeHeadRgb = oklchToRgb(isL ? 0.928 : (isW ? 0.190 : 0.178), codeC, hue);

    const gRim = isL ? null : mixRgb([255, 255, 255], oklchToRgb(0.93, min(0.026, gC * 0.56), hue), 0.45);
    const glassRimCss = isL ? 'rgba(255,255,255,0.52)' : `rgba(${rgbTuple(gRim)},0.095)`;
    const glassBorderCss = isL ? `rgba(${rgbTuple(oklchToRgb(0.22, min(0.024, gC * 0.65), hue))},0.09)` : `rgba(${rgbTuple(gRim)},0.085)`;
    const eT = rgbTuple(oklchToRgb(isL ? 0.24 : 0.90, min(isL ? 0.024 : 0.028, effC * 1.1), hue));
    const lc0 = computeApcaLc(fg, l0), lc1 = computeApcaLc(fg, l1), lcC = computeApcaLc(fg, codeRgb);
    const minAbsLc = r2(min(abs(lc0), abs(lc1), abs(lcC)));
    return {
      l0, l1, l2, l3, l4, codeRgb, codeHeadRgb, glassRgb, glassCss, glassRimCss, glassBorderCss,
      border: `rgba(${eT},0.11)`, borderStrong: `rgba(${eT},0.16)`, divider: `rgba(${eT},${isL ? '0.13' : '0.14'})`,
      rimTop: isL ? 'rgba(255,255,255,0.85)' : `rgba(${eT},0.10)`,
      shadow: isL ? '0 2px 8px -2px rgba(15,23,42,0.08)' : '0 2px 10px -4px rgba(0,0,0,0.30)',
      islandShadow: isL ? '0 10px 28px -12px rgba(15,23,42,0.14)' : '0 14px 36px -14px rgba(0,0,0,0.42)',
      apcaLc: lc0,
      apcaDiagnostics: { l0: lc0, l1: lc1, code: lcC, minAbsLc, meetsReaderFloor: abs(lc0) >= 85, meetsAuxFloor: minAbsLc >= 62 },
    };
  }

  function computeHueDistributionStats(hueBins24, totalWeight) {
    if (!hueBins24 || totalWeight <= 1e-6) return { top2HueCoverage: 0, activeHueCount: 0 };
    const rem = new Float64Array(24), peaks = [];
    for (let i = 0; i < 24; i++) rem[i] = hueBins24[i] / totalWeight;
    for (let p = 0; p < 8; p++) {
      let best = -1, bestV = 0;
      for (let i = 0; i < 24; i++) if (rem[i] > bestV) { bestV = rem[i]; best = i; }
      if (best < 0 || bestV < 0.015) break;
      const pv = (best + 23) % 24, nx = (best + 1) % 24;
      peaks.push(rem[best] + rem[pv] + rem[nx]);
      rem[best] = rem[pv] = rem[nx] = 0;
    }
    peaks.sort((a, b) => b - a);
    let act = 0;
    for (let i = 0; i < peaks.length; i++) if (peaks[i] >= 0.08) act += 1;
    return { top2HueCoverage: r4(cl((peaks[0] || 0) + (peaks[1] || 0), 0, 1, 0)), activeHueCount: act };
  }

  function computeSwatchCircularStats(oks) {
    const bins = new Float64Array(24);
    let cosS = 0, sinS = 0, wS = 0, cSum = 0, maxC = 0;
    for (let i = 0; i < oks.length; i++) {
      const o = oks[i]; cSum += o.C; if (o.C > maxC) maxC = o.C;
      if (o.C >= 0.025) {
        const rad = normHue(o.H) * DEG;
        cosS += o.C * cos(rad); sinS += o.C * sin(rad); wS += o.C;
        bins[min(23, (normHue(o.H) / 15) | 0)] += o.C;
      }
    }
    const dist = computeHueDistributionStats(bins, wS);
    return { meanChroma: r4(cSum / max(1, oks.length)), p95Chroma: r4(maxC), hueConcentration: r4(wS > 1e-6 ? cl(hypot(cosS, sinS) / wS, 0, 1, 0) : 0), top2HueCoverage: dist.top2HueCoverage, activeHueCount: dist.activeHueCount };
  }

  const optNum = (a, b) => (a != null && a !== '' && Number.isFinite(Number(a))) ? Number(a) : (b != null && b !== '' && Number.isFinite(Number(b)) ? Number(b) : null);

  function classifyWallpaperPersona(dna, isLight, isMono) {
    if (isMono === true) return 'achromatic-silver';
    const d = dna && typeof dna === 'object' ? dna : {};
    const cp = d.chromaProfile && typeof d.chromaProfile === 'object' ? d.chromaProfile : d;
    if (typeof d.persona === 'string' && PRISM_PERSONA_SET.has(d.persona) && isMono !== false) return d.persona;
    let swStats = null;
    if (Array.isArray(d.swatches) && d.swatches.length && (!Number.isFinite(Number(cp.hueConcentration)) || !Number.isFinite(Number(cp.meanChroma)))) {
      const oks = [];
      for (let i = 0; i < d.swatches.length; i++) {
        const s = d.swatches[i], rgb = s && s.rgb ? s.rgb : (Array.isArray(s) ? s : null);
        if (rgb) oks.push(srgbToOklch(rgb));
      }
      if (oks.length) swStats = computeSwatchCircularStats(oks);
    }
    const meanC = optNum(cp.meanChroma, cp.effectiveChroma) ?? (swStats ? swStats.meanChroma : 0.08);
    const p95C = optNum(cp.p95Chroma, cp.maxChroma) ?? (swStats ? swStats.p95Chroma : meanC);
    const hueR = optNum(cp.hueConcentration, null) ?? (swStats ? swStats.hueConcentration : 0.5);
    const top2 = optNum(cp.top2HueCoverage, null) ?? (swStats ? swStats.top2HueCoverage : 0.6);
    const actH = optNum(cp.activeHueCount, null) ?? (swStats ? swStats.activeHueCount : 3);
    const achR = optNum(cp.achromaticRatio, d.achromaticRatio);
    const hsR = optNum(cp.highSatRatio, d.highSatRatio);
    const vvR = optNum(cp.vividRatio, d.vividRatio);

    if (
      (p95C < 0.035 && meanC < 0.045) ||
      (meanC < 0.028 && p95C < 0.085) ||
      (achR !== null
        ? (achR >= 0.70 && meanC < 0.044 && p95C < 0.125 && (hsR === null || hsR < 0.035) && (vvR === null || vvR < 0.010))
        : (meanC < 0.034 && p95C < 0.105 && (hsR === null || hsR < 0.035) && (vvR === null || vvR < 0.010)))
    ) return 'achromatic-silver';
    if (meanC < 0.075 && p95C < 0.115) return 'muted-pastel';
    if (hueR >= 0.72 || actH <= 1) return 'monochrome-jewel';
    if (actH === 2 || top2 >= 0.74) return 'duotone-contrast';
    return 'polychrome-prism';
  }

  function resolveDualPaletteTokens(rawOrSeed, isLight) {
    const light = Boolean(isLight);
    let raw = rawOrSeed;
    if (Array.isArray(rawOrSeed)) {
      const ok = srgbToOklch(rawOrSeed);
      raw = { effectiveChroma: ok.C, meanChroma: ok.C, p95Chroma: ok.C, isMonochrome: ok.C < 0.028, vibrantSeed: rawOrSeed, mutedSeed: rawOrSeed };
    } else if (!raw || typeof raw !== 'object') {
      raw = { effectiveChroma: 0.01, meanChroma: 0.01, p95Chroma: 0.01, isMonochrome: true, vibrantSeed: [154, 161, 173], mutedSeed: [26, 29, 36] };
    }
    const effC = cl(raw.effectiveChroma !== undefined ? raw.effectiveChroma : raw.meanChroma, 0, 0.4, 0);
    const persona = typeof raw.persona === 'string' && PRISM_PERSONA_SET.has(raw.persona) ? raw.persona : classifyWallpaperPersona(raw, light, raw.isMonochrome === true ? true : undefined);
    const isMono = persona === 'achromatic-silver', isMuted = persona === 'muted-pastel';
    const fmt = (vRgb, mRgb, sRgb, mono, tone) => {
      const vT = rgbTuple(vRgb), mT = rgbTuple(mRgb), sT = rgbTuple(sRgb);
      return {
        isMonochrome: mono, persona, effectiveChroma: r4(effC), vibrantRgb: vRgb, vibrantTuple: vT, vibrantHex: rgbToHex(vRgb),
        vibrantSoft: `rgba(${vT},${light ? (mono ? '0.10' : '0.11') : (mono ? '0.13' : '0.16')})`,
        vibrantBorder: `rgba(${vT},${light ? (mono ? '0.22' : '0.28') : (mono ? '0.30' : '0.38')})`,
        mutedRgb: mRgb, mutedTuple: mT, mutedHex: rgbToHex(mRgb), surfaceTintRgb: sRgb, surfaceTintTuple: sT,
        surfacePaperBg: light ? `rgba(${sT},${mono ? '0.58' : '0.56'})` : `rgba(${sT},${mono ? '0.78' : '0.76'})`,
        surfaceBorder: mono ? (light ? `rgba(${vT},0.14)` : 'rgba(212,216,224,0.14)') : `rgba(${vT},${light ? '0.16' : '0.22'})`,
        refractColor: mono ? (light ? `rgba(${vT},0.22)` : 'rgba(212,216,224,0.24)') : `rgba(${vT},${light ? '0.22' : '0.32'})`,
        lightTone: tone,
      };
    };
    if (isMono) return fmt(light ? [108, 118, 132] : [216, 222, 232], light ? [248, 249, 251] : [27, 30, 36], light ? [249, 250, 252] : [24, 26, 32], true, light ? 98 : 16);
    const vOk = srgbToOklch(raw.vibrantSeed || [154, 161, 173]), mOk = srgbToOklch(raw.mutedSeed || raw.vibrantSeed || [154, 161, 173]);
    const rawVH = vOk.C >= 0.015 ? vOk.H : (mOk.C >= 0.015 ? mOk.H : 220), mH = mOk.C >= 0.015 ? mOk.H : rawVH;
    const tVL = isMuted ? (light ? cl(0.54 + (vOk.L - 0.45) * 0.14, 0.52, 0.62, 0.57) : cl(0.73 + (vOk.L - 0.45) * 0.12, 0.70, 0.79, 0.75)) : (light ? cl(0.56 + (vOk.L - 0.40) * 0.16, 0.54, 0.64, 0.59) : cl(0.71 + (vOk.L - 0.45) * 0.14, 0.68, 0.78, 0.73));
    const tVC = isMuted ? (light ? cl(vOk.C * 1.25, 0.075, 0.125, 0.098) : cl(vOk.C * 1.38, 0.105, 0.148, 0.128)) : (light ? cl(vOk.C * 0.96, 0.130, 0.190, 0.160) : cl(vOk.C * 1.06, 0.140, 0.192, 0.168));
    const fxV = fixDislikedOklch(tVL, tVC, rawVH, { light }), vRgb = oklchToRgbGamutSafe(fxV.L, fxV.C, fxV.H);
    const mC = light ? cl(0.024 + min(1, mOk.C / 0.18) * 0.024, 0.024, 0.048, 0.034) : min(0.045, cl(mOk.C * 0.28, 0.018, 0.045, 0.030));
    const mL = light ? cl(0.950 + (mOk.L - 0.50) * 0.024, 0.935, 0.965, 0.952) : cl(0.182 + (mOk.L - 0.45) * 0.026, 0.168, 0.212, 0.186);
    const mRgb = oklchToRgbGamutSafe(mL, mC, mH);
    const sRgb = oklchToRgbGamutSafe(light ? cl(mL + 0.004, 0.938, 0.952, 0.948) : cl(mL - 0.008, 0.160, 0.200, 0.178), light ? cl(mC * 0.94, 0.027, 0.048, 0.032) : min(0.045, mC * 0.95), mH);
    return fmt(vRgb, mRgb, sRgb, false, srgbToOklch(sRgb).tone);
  }

  function classifyToneKey(rgb, meanChroma) {
    const ok = rgbToOklch(rgb || [91, 137, 214]);
    if (ok.C < 0.042 && (meanChroma === undefined || meanChroma < 0.036)) return 'silver';
    const h = normHue(ok.H);
    return h >= 12 && h < 42 ? 'crimson' : h >= 42 && h < 110 ? 'amber' : h >= 110 && h < 178 ? 'emerald' : h >= 178 && h < 228 ? 'cyan' : h >= 228 && h < 278 ? 'cobalt' : h >= 278 && h < 328 ? 'violet' : 'rose';
  }

  function deriveBrandAccentTokens(rgb, isLight, archOrOpts) {
    const light = Boolean(isLight), input = Array.isArray(rgb) && rgb.length >= 3 ? rgb : [91, 137, 214];
    const opts = archOrOpts && typeof archOrOpts === 'object' ? archOrOpts : null;
    const arch = opts ? opts.archetype : (typeof archOrOpts === 'string' ? archOrOpts : '');
    const sp0Ok = opts && Array.isArray(opts.sp0Rgb) && opts.sp0Rgb.length >= 3 ? srgbToOklch(opts.sp0Rgb) : null;
    const ok = srgbToOklch(input);
    const persona = opts && typeof opts.persona === 'string' && PRISM_PERSONA_SET.has(opts.persona) ? opts.persona : (ok.C < 0.028 ? 'achromatic-silver' : (ok.C < 0.075 ? 'muted-pastel' : 'monochrome-jewel'));
    const isAch = persona === 'achromatic-silver' || (ok.C < 0.028 && (!sp0Ok || sp0Ok.C < 0.028)), isMuted = !isAch && persona === 'muted-pastel';
    const rawH = sp0Ok && sp0Ok.C >= 0.015 ? sp0Ok.H : (ok.C >= 0.012 ? ok.H : 240);
    let outRgb, actOk;
    if (isAch) {
      outRgb = oklchToRgbGamutSafe(light ? 0.42 : 0.80, light ? 0.016 : 0.024, ok.C >= 0.008 && ok.H >= 25 && ok.H <= 85 ? 62 : 228);
      actOk = rgbToOklch(outRgb);
    } else if (arch === 'minimal-editorial' && !sp0Ok) {
      outRgb = oklchToRgbGamutSafe(light ? 0.46 : 0.72, light ? 0.068 : 0.016, light ? 234 : rawH);
      actOk = rgbToOklch(outRgb);
    } else {
      const lMin = light ? 0.46 : (isMuted ? 0.69 : 0.67), lMax = light ? 0.55 : 0.78;
      const cMin = isMuted ? (light ? 0.072 : 0.108) : (light ? 0.115 : 0.138), cMax = isMuted ? (light ? 0.122 : 0.156) : (light ? 0.185 : 0.194);
      let wL = cl(lMin + (ok.L - 0.30) * 0.16, lMin, lMax, (lMin + lMax) * 0.5);
      let wC = cl(cMin + min(1, ok.C / (isMuted ? 0.10 : 0.20)) * (cMax - cMin), cMin, cMax, (cMin + cMax) * 0.5);
      const fx = fixDislikedOklch(wL, wC, rawH, { light }), tH = fx.H;
      wL = cl(fx.L, lMin, lMax, wL); wC = cl(fx.C, cMin, cMax, wC);
      outRgb = oklchToRgbGamutSafe(wL, wC, tH); actOk = rgbToOklch(outRgb);
      for (let i = 0; i < 8; i++) {
        let ch = false;
        if (actOk.L < lMin) { wL = min(0.95, wL + (lMin - actOk.L) * 0.85 + 0.004); ch = true; }
        else if (actOk.L > lMax) { wL = max(0.20, wL - (actOk.L - lMax) * 0.85 - 0.004); ch = true; }
        if (actOk.C > cMax) { wC = max(cMin, wC - (actOk.C - cMax) * 0.85 - 0.003); ch = true; }
        else if (actOk.C < cMin) { wC = min(0.26, wC + (cMin - actOk.C) * 0.85 + 0.003); ch = true; }
        if (!ch) break;
        outRgb = oklchToRgbGamutSafe(wL, wC, tH); actOk = rgbToOklch(outRgb);
      }
    }
    const luma = relativeLuminance(outRgb), fg = contrastRatioFromLuma(luma, 0.008) >= contrastRatioFromLuma(luma, 1.0) ? '#0e1015' : '#ffffff';
    return { rgb: outRgb, hex: rgbToHex(outRgb), fg, oklch: actOk, soft: `rgba(${rgbTuple(outRgb)},${light ? '0.12' : '0.16'})`, border: `rgba(${rgbTuple(outRgb)},${light ? '0.32' : '0.36'})`, isMinimal: isAch || arch === 'minimal-editorial', persona };
  }

  const exported = {
    APCA_VERSION, PRISM_PERSONAS, STAGE_MODES, OPTICAL_PRESETS, DEFAULT_THEME_PROFILES, SRGB_LUT,
    clampNum, parseRgb, srgbToLinear, linearToSrgb255, relativeLuminance, rgbBytesToOklabLch, rgbToOklch, srgbToOklch,
    oklchToRgb, oklchToSrgb: oklchToRgb, oklchToRgbGamutSafe, maxSrgbC, normHue, hueDistance, lerpHue,
    fixDislikedOklch, oklabDeltaE, evaluateUglyColorPenalty, isGlowPairBad, solveGlowStop, pickGlowWing, solveGlowHero,
    computeHueDistributionStats, computeSwatchCircularStats, classifyWallpaperPersona, resolveDualPaletteTokens,
    rgbToHex, rgbTuple, rgbCss, mixRgb, contrastRatioFromLuma, computeApcaLc, solveApcaSafeReaderAlpha,
    computeEffectiveContrast, solveMinSafeReaderAlpha, deriveCohesiveSurfaceTokens, classifyToneKey, deriveBrandAccentTokens,
  };
  G.__agPrismWpOpticsColor = exported;
  if (typeof window !== 'undefined') window.__agPrismWpOpticsColor = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
