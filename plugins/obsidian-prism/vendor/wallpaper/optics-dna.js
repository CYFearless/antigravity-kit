// Obsidian Prism - Ch7 v4 64x36 Visual DNA Analyzer & 12-Grid Heatmap Module (0 deps, IIFE + CJS)
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const colorMod =
    G.__agPrismWpOpticsColor ||
    (typeof window !== 'undefined' && window.__agPrismWpOpticsColor) ||
    (typeof require === 'function' ? require('./optics-color.js') : null);

  const {
    SRGB_LUT, clampNum, linearToSrgb255, rgbBytesToOklabLch, rgbToOklch, oklchToRgbGamutSafe, rgbToHex,
    hueDistance, evaluateUglyColorPenalty, classifyToneKey, computeApcaLc, solveApcaSafeReaderAlpha,
    computeHueDistributionStats, classifyWallpaperPersona,
  } = colorMod;
  const { min, max, abs, floor, ceil, round, sqrt, pow, cos, sin, hypot, PI } = Math;
  const cl = clampNum, r2 = (v) => Number(v.toFixed(2)), r3 = (v) => Number(v.toFixed(3)), r4 = (v) => Number(v.toFixed(4));

  let _cachedVisionMod = null;
  function getVisionMod() {
    if (_cachedVisionMod) return _cachedVisionMod;
    const mod = G.__agPrismWpOpticsVision || (typeof window !== 'undefined' && window.__agPrismWpOpticsVision) || null;
    if (mod) return (_cachedVisionMod = mod);
    if (typeof require === 'function') {
      try { const m = require('./optics-vision.js'); if (m) return (_cachedVisionMod = m); } catch {}
    }
    return null;
  }

  function extractForegroundDepthMask(rgba, w, h, saliencyRes, plaqueRect) {
    const vm = getVisionMod();
    return vm && typeof vm.extractForegroundDepthMask === 'function'
      ? vm.extractForegroundDepthMask(rgba, w, h, saliencyRes, plaqueRect)
      : { eligible: false, reason: 'vision-module-unavailable', metrics: {} };
  }

  function fallbackPolarityPressure(dnaSummary, isDarkHost) {
    const vm = getVisionMod();
    if (vm && typeof vm.detectCrossPolarityPressure === 'function') return vm.detectCrossPolarityPressure(dnaSummary, isDarkHost);
    const meanL = cl(dnaSummary && dnaSummary.meanLuma, 0, 1, isDarkHost ? 0.14 : 0.78);
    const p85 = cl(dnaSummary && dnaSummary.p85Luma, 0, 1, meanL), p15 = cl(dnaSummary && dnaSummary.p15Luma, 0, 1, meanL);
    const topGlare = cl(dnaSummary && dnaSummary.topRowGlare, 0, 1, meanL);
    const sig = isDarkHost ? meanL * 0.52 + p85 * 0.36 + topGlare * 0.12 : meanL * 0.60 + p15 * 0.40;
    const r = r3(isDarkHost ? cl((sig - 0.26) / 0.68, 0, 1, 0) : cl((0.60 - sig) / 0.58, 0, 1, 0));
    const gap = r3(isDarkHost ? cl(sig - 0.16, 0, 1, 0) : cl(0.84 - sig, 0, 1, 0));
    return {
      shouldNudge: r > 0.35, requiredDimRatio: r, recommendedPolarity: isDarkHost ? 'light' : 'dark',
      toneContrastGap: gap, reason: r > 0.35 ? (isDarkHost ? 'bright-artwork-on-dark-host' : 'dark-artwork-on-light-host') : 'polarity-aligned',
    };
  }

  function computeDnaApcaDiagnostics(meanLuma, p85Luma, p15Luma, isLight) {
    const panelRgb = isLight ? [244, 247, 251] : [11, 11, 14], fgRgb = isLight ? [15, 23, 42] : [236, 236, 239];
    const effWallLuma = isLight ? meanLuma * 0.55 + p15Luma * 0.45 : meanLuma * 0.55 + p85Luma * 0.45;
    const g = typeof linearToSrgb255 === 'function' ? linearToSrgb255(effWallLuma) : round(cl(effWallLuma, 0, 1, 0.5) * 255);
    const wallRgb = [g, g, g];
    const rawWallLc = typeof computeApcaLc === 'function' ? computeApcaLc(fgRgb, wallRgb) : 0;
    const readerSurfaceLc = typeof computeApcaLc === 'function' ? computeApcaLc(fgRgb, panelRgb) : (isLight ? 98 : -96);
    const minSafeAlpha = typeof solveApcaSafeReaderAlpha === 'function' ? solveApcaSafeReaderAlpha(panelRgb, wallRgb, fgRgb, 85) : 0.82;
    return { rawWallLc, readerSurfaceLc, minSafeAlpha, targetLc: 85, meetsFloor: abs(readerSurfaceLc) >= 85 };
  }

  function selectRecommendedDirectorMood(archetype, polarityPressure, edgeDensity, isLight, smartComp) {
    if (polarityPressure && polarityPressure.shouldNudge) return 'focus';
    if (archetype === 'minimal-editorial') return 'editorial';
    if (archetype === 'dark-neon' && !isLight && edgeDensity < 0.08) return 'immersive';
    if (archetype === 'anime-vibrant' && smartComp && smartComp.confidence >= 0.42) return 'editorial';
    return 'auto';
  }

  function buildDefaultSmartComposition(focal) {
    const fx = cl(focal && focal.fx, 0.12, 0.88, 0.5), fy = cl(focal && focal.fy, 0.15, 0.85, 0.42);
    const objX = round(fx * 100), objY = round(fy * 100);
    return {
      focalX: r4(fx), focalY: r4(fy), saliencyBox: { x: 0.25, y: 0.18, w: 0.5, h: 0.56 }, confidence: 0,
      objectPositionX: objX, objectPositionY: objY, objectPositionCss: `${objX}% ${objY}%`,
      avoidanceMode: 'center-balanced', elapsedMs: 0,
    };
  }

  function computeMediaKey(slotOrSource, slotKeyOrIsLight) {
    const isLight = typeof slotKeyOrIsLight === 'string' ? slotKeyOrIsLight === 'light' : Boolean(slotKeyOrIsLight);
    const obj = slotOrSource && typeof slotOrSource === 'object' ? slotOrSource : {};
    const src = obj.source && typeof obj.source === 'object' ? obj.source : obj;
    const kind = typeof src.kind === 'string' ? src.kind : 'builtin';
    if (kind === 'steam' && typeof src.steamId === 'string' && src.steamId.trim()) return `steam:${src.steamId.trim()}`;
    if (kind === 'local') {
      const aid = typeof src.assetId === 'string' && src.assetId.trim() ? src.assetId.trim() : '';
      return aid ? `local:${aid}` : `path:${(typeof src.path === 'string' ? src.path.trim() : '').toLowerCase()}`;
    }
    if (kind === 'none') return 'none';
    const bid = typeof src.builtinId === 'string' && src.builtinId.trim() ? src.builtinId.trim() : (isLight ? 'daylight-blinds' : 'obsidian-caustics');
    return `builtin:${bid}`;
  }

  function buildFallbackPalette(accentRgb, isLight) {
    const seeds = [accentRgb || [91, 137, 214], [155, 114, 203], [217, 119, 87], [80, 163, 123]];
    return {
      meanLuma: isLight ? 0.78 : 0.12, p85Luma: isLight ? 0.88 : 0.22, p15Luma: isLight ? 0.62 : 0.04,
      swatches: seeds.map((s) => ({ rgb: s.slice(), hex: rgbToHex(s), oklch: rgbToOklch(s) })),
    };
  }

  function buildFallbackDna(accentRgb, isLight) {
    const pal = buildFallbackPalette(accentRgb, isLight), bL = pal.meanLuma;
    const gridLuma = [[bL, bL, bL, bL], [bL, bL, bL, bL], [bL, bL, bL, bL]];
    const gridSat = [[0.06, 0.06, 0.06, 0.06], [0.06, 0.06, 0.06, 0.06], [0.06, 0.06, 0.06, 0.06]];
    const archetype = isLight ? 'minimal-editorial' : 'dark-neon';
    const baseRgb = (pal.swatches[0] && pal.swatches[0].rgb) || [91, 137, 214], edgeRgb = baseRgb.slice();
    const trB = isLight ? [242, 245, 249] : [16, 19, 27];
    const topRightRgb = [0, 1, 2].map((k) => round(trB[k] * 0.85 + edgeRgb[k] * 0.15));
    const warmth = r3((edgeRgb[0] - edgeRgb[2]) / 255), focal = { fx: 0.5, fy: 0.42 };
    const smartComposition = buildDefaultSmartComposition(focal);
    const polarityPressure = fallbackPolarityPressure({ meanLuma: bL, p85Luma: pal.p85Luma, p15Luma: pal.p15Luma, topRowGlare: bL }, !isLight);
    const apcaDiagnostics = computeDnaApcaDiagnostics(bL, pal.p85Luma, pal.p15Luma, isLight);
    const baseOk = rgbToOklch(baseRgb), fbC = r4(cl(baseOk.C, 0, 0.4, 0.06)), fbAchR = fbC < 0.032 ? 1 : 0;
    const fbHueR = fbC >= 0.025 ? 0.55 : 0, fbTop2 = fbC >= 0.025 ? 0.65 : 0, fbActH = fbC >= 0.025 ? 3 : 0;
    const fbPersona = classifyWallpaperPersona({ meanChroma: fbC, p95Chroma: fbC, hueConcentration: fbHueR, top2HueCoverage: fbTop2, activeHueCount: fbActH, achromaticRatio: fbAchR, highSatRatio: 0.08, vividRatio: 0 }, isLight);
    const fbChromaProfile = {
      meanChroma: fbC, p88Chroma: fbC, p95Chroma: fbC, effChroma: fbC, maxChroma: fbC,
      hueConcentration: fbHueR, top2HueCoverage: fbTop2, activeHueCount: fbActH,
      achromaticRatio: fbAchR, highSatRatio: 0.08, vividRatio: 0, realSwatchCount: 1, persona: fbPersona,
    };
    const mkEdge = () => ({ rgb: edgeRgb.slice(), warmth });
    return {
      meanLuma: bL, p85Luma: pal.p85Luma, p15Luma: pal.p15Luma, meanChroma: fbC, p95Chroma: fbC, effChroma: fbC,
      hueConcentration: fbHueR, top2HueCoverage: fbTop2, activeHueCount: fbActH, persona: fbPersona, chromaProfile: fbChromaProfile,
      achromaticRatio: fbAchR, highSatRatio: 0.08, vividRatio: 0, edgeDensity: 0.04, pixelCount: 0, gridLuma, gridSat,
      topRowGlare: bL, colGlare: [bL, bL, bL, bL],
      edgeTemp: { top: mkEdge(), right: mkEdge(), bottom: mkEdge(), left: mkEdge() },
      edgeColors: { top: edgeRgb.slice(), right: edgeRgb.slice(), bottom: edgeRgb.slice(), left: edgeRgb.slice() },
      topRightRgb, focal, smartComposition, polarityPressure,
      recommendedDirectorMood: selectRecommendedDirectorMood(archetype, polarityPressure, 0.04, isLight, smartComposition),
      apcaDiagnostics, swatches: pal.swatches, toneKey: classifyToneKey(baseRgb, 0.06), archetype,
      groundRgb: baseRgb.slice(), groundHex: rgbToHex(baseRgb), groundOklch: baseOk, groundHue: baseOk.H, groundCoverage: 1, figureAccents: [],
      recommendedStage: 'melt', recommendedExposure: isLight ? 0.34 : 0.40, recommendedFocal: 'auto', recommendedTopSpanPx: isLight ? 96 : 82, isFallbackDna: true,
    };
  }

  function analyzeImageSaliency(rgbaData, width, height) {
    const w = max(1, floor(Number(width) || 0)), h = max(1, floor(Number(height) || 0));
    if (!rgbaData || rgbaData.length < 16) return { fx: 0.5, fy: 0.42 };
    const tot = min(w * h, floor(rgbaData.length / 4));
    if (tot < 4) return { fx: 0.5, fy: 0.42 };
    const ew = min(w, tot), eh = max(1, floor(tot / ew)), n = ew * eh;
    const luma = new Float32Array(n), sat = new Float32Array(n), skin = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const o = i * 4; if (rgbaData[o + 3] < 20) continue;
      const r = rgbaData[o], g = rgbaData[o + 1], b = rgbaData[o + 2];
      luma[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      sat[i] = ((r > g ? (r > b ? r : b) : (g > b ? g : b)) - (r < g ? (r < b ? r : b) : (g < b ? g : b))) / 255;
      const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
      skin[i] = cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 ? 1.25 : 1.0;
    }
    let sumW = 0, sumWX = 0, sumWY = 0;
    for (let y = 0; y < eh; y++) {
      const ro = y * ew, nro = y + 1 < eh ? ro + ew : ro;
      for (let x = 0; x < ew; x++) {
        const cur = ro + x, sal = ((abs(luma[x + 1 < ew ? cur + 1 : cur] - luma[cur]) + abs(luma[nro + x] - luma[cur])) * 1.15 + sat[cur] * 0.48) * skin[cur];
        if (sal < 0.065) continue;
        const wt = sal * sal; sumW += wt; sumWX += wt * ((x + 0.5) / ew); sumWY += wt * ((y + 0.5) / eh);
      }
    }
    return sumW <= 1e-5 ? { fx: 0.5, fy: 0.42 } : { fx: cl(sumWX / sumW, 0.12, 0.88, 0.5), fy: cl(sumWY / sumW, 0.15, 0.85, 0.42) };
  }

  function analyzeArtworkDna(rgbaData, width, height, opts = {}) {
    const isLight = Boolean(opts && opts.isLight), fbAccent = (opts && opts.fallbackAccentRgb) || [91, 137, 214];
    const reqW = max(1, floor(Number(width) || 64)), reqH = max(1, floor(Number(height) || 36));
    if (!rgbaData || rgbaData.length < 16) return buildFallbackDna(fbAccent, isLight);
    const tot = min(reqW * reqH, floor(rgbaData.length / 4));
    if (tot < 4) return buildFallbackDna(fbAccent, isLight);
    const ew = tot === reqW * reqH ? reqW : min(reqW, tot), eh = max(1, floor(tot / ew)), count = ew * eh;

    const pLuma = new Float32Array(count), satArr = new Float32Array(count), skinArr = new Float32Array(count);
    const lumas = new Float64Array(count), chromas = new Float32Array(count), hueBin24 = new Float64Array(24);
    const gLSum = new Float64Array(12), gSSum = new Float64Array(12), gCnt = new Int32Array(12);
    const bkR = new Float64Array(39), bkG = new Float64Array(39), bkB = new Float64Array(39), bkW = new Float64Array(39), bkCnt = new Int32Array(39);
    const grR = new Float64Array(13), grG = new Float64Array(13), grB = new Float64Array(13), grCnt = new Int32Array(13);
    const pxL = new Float32Array(count), pxA = new Float32Array(count), pxB = new Float32Array(count), pxC = new Float32Array(count), pxH = new Float32Array(count);
    const pxR = new Uint8Array(count), pxG = new Uint8Array(count), pxB2 = new Uint8Array(count);
    const okOut = new Float64Array(5);

    let topR = 0, topG = 0, topB = 0, topN = 0, rightR = 0, rightG = 0, rightB = 0, rightN = 0;
    let botR = 0, botG = 0, botB = 0, botN = 0, leftR = 0, leftG = 0, leftB = 0, leftN = 0, trR = 0, trG = 0, trB = 0, trN = 0;
    let chromaSum = 0, maxChroma = 0, hCos = 0, hSin = 0, hW = 0, achromaticCnt = 0, highSatCnt = 0, vividCnt = 0, validCnt = 0, lumaSum = 0;

    const topBnd = max(1, ceil(eh * 0.16)), botBnd = max(0, eh - topBnd), sideBnd = max(1, ceil(ew * 0.14)), rightBnd = max(0, ew - sideBnd);
    const trX = min(ew - 1, floor(ew * 0.78)), trY = max(1, ceil(eh * 0.12));

    for (let y = 0; y < eh; y++) {
      const gRowOff = min(2, ((y * 3) / eh) | 0) * 4, rowOff = y * ew, inTop = y < topBnd, inBot = y >= botBnd, inTrY = y < trY;
      for (let x = 0; x < ew; x++) {
        const i = rowOff + x, off = i * 4;
        if (rgbaData[off + 3] < 20) continue;
        const r = rgbaData[off], g = rgbaData[off + 1], b = rgbaData[off + 2];
        const relL = 0.2126 * SRGB_LUT[r] + 0.7152 * SRGB_LUT[g] + 0.0722 * SRGB_LUT[b];
        const hsvSat = ((r > g ? (r > b ? r : b) : (g > b ? g : b)) - (r < g ? (r < b ? r : b) : (g < b ? g : b))) * (1 / 255);
        rgbBytesToOklabLch(r, g, b, okOut);
        const okL = okOut[0], okA = okOut[1], okB = okOut[2], okC = okOut[3], okH = okOut[4];

        pLuma[i] = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255);
        satArr[i] = hsvSat;
        const cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
        skinArr[i] = cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 ? 1.35 : 1.0;

        lumas[validCnt] = relL; chromas[validCnt] = okC;
        pxL[validCnt] = okL; pxA[validCnt] = okA; pxB[validCnt] = okB; pxC[validCnt] = okC; pxH[validCnt] = okH;
        pxR[validCnt] = r; pxG[validCnt] = g; pxB2[validCnt] = b;
        lumaSum += relL; chromaSum += okC; validCnt += 1;
        if (okC > maxChroma) maxChroma = okC;
        if (okC < 0.032) achromaticCnt += 1;
        if (okC >= 0.025) { hCos += okA; hSin += okB; hW += okC; hueBin24[min(23, (okH / 15) | 0)] += okC; }
        if (okC >= 0.10 || hsvSat >= 0.42) highSatCnt += 1;
        if (okC >= 0.14 || hsvSat >= 0.58) vividCnt += 1;

        const gIdx = gRowOff + min(3, ((x * 4) / ew) | 0);
        gLSum[gIdx] += relL; gSSum[gIdx] += okC; gCnt[gIdx] += 1;

        if (inTop) { topR += r; topG += g; topB += b; topN += 1; }
        if (inBot) { botR += r; botG += g; botB += b; botN += 1; }
        if (x < sideBnd) { leftR += r; leftG += g; leftB += b; leftN += 1; }
        if (x >= rightBnd) { rightR += r; rightG += g; rightB += b; rightN += 1; }
        if (inTrY && x >= trX) { trR += r; trG += g; trB += b; trN += 1; }

        const hBin = okC < 0.028 ? 0 : min(11, (okH / 30) | 0) + 1;
        const slotIdx = hBin * 3 + (okL < 0.333 ? 0 : (okL < 0.666 ? 1 : 2));
        const wt = (1 + okC * 14) * (okL < 0.14 || okL > 0.94 ? 0.55 : 1.0);
        bkR[slotIdx] += r * wt; bkG[slotIdx] += g * wt; bkB[slotIdx] += b * wt; bkW[slotIdx] += wt; bkCnt[slotIdx] += 1;
        grR[hBin] += r; grG[hBin] += g; grB[hBin] += b; grCnt[hBin] += 1;
      }
    }
    if (!validCnt) return buildFallbackDna(fbAccent, isLight);

    const sLumas = lumas.subarray(0, validCnt); sLumas.sort();
    const sChromas = chromas.subarray(0, validCnt); sChromas.sort();
    const meanLuma = lumaSum / validCnt, p85Luma = sLumas[min(validCnt - 1, floor(validCnt * 0.85))], p15Luma = sLumas[floor(validCnt * 0.15)];
    const meanChroma = chromaSum / validCnt, p88Chroma = sChromas[min(validCnt - 1, floor(validCnt * 0.88))], p95Chroma = sChromas[min(validCnt - 1, floor(validCnt * 0.95))];
    const effChroma = meanChroma * 0.55 + p88Chroma * 0.45;
    const hueConcentration = hW > 1e-6 ? cl(hypot(hCos, hSin) / hW, 0, 1, 0) : 0;
    const { top2HueCoverage, activeHueCount } = computeHueDistributionStats(hueBin24, hW);
    const rawHighSat = highSatCnt / validCnt, rawVivid = vividCnt / validCnt;
    const achromaticRatio = r4(achromaticCnt / validCnt), highSatRatio = r4(rawHighSat), vividRatio = r4(rawVivid);
    const persona = classifyWallpaperPersona(
      { meanChroma, p95Chroma, hueConcentration, top2HueCoverage, activeHueCount, achromaticRatio, highSatRatio, vividRatio },
      isLight
    );

    const gridLuma = [[], [], []], gridSat = [[], [], []];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        const idx = r * 4 + c, n = gCnt[idx];
        gridLuma[r][c] = r4(n > 0 ? gLSum[idx] / n : meanLuma);
        gridSat[r][c] = r4(n > 0 ? gSSum[idx] / n : meanChroma);
      }
    }
    const topMax = max(gridLuma[0][0], gridLuma[0][1], gridLuma[0][2], gridLuma[0][3]);
    const topAvg = (gridLuma[0][0] + gridLuma[0][1] + gridLuma[0][2] + gridLuma[0][3]) * 0.25;
    const topRowGlare = r4(topMax * 0.65 + topAvg * 0.35);
    const colGlare = [0, 1, 2, 3].map((c) => r4(gridLuma[0][c] * 0.25 + gridLuma[1][c] * 0.50 + gridLuma[2][c] * 0.25));

    const finEdge = (er, eg, eb, en) => {
      const rgb = en > 0 ? [round(er / en), round(eg / en), round(eb / en)] : fbAccent.slice();
      return { rgb, warmth: r3((rgb[0] - rgb[2]) / 255) };
    };
    const edgeTemp = { top: finEdge(topR, topG, topB, topN), right: finEdge(rightR, rightG, rightB, rightN), bottom: finEdge(botR, botG, botB, botN), left: finEdge(leftR, leftG, leftB, leftN) };
    const edgeColors = { top: edgeTemp.top.rgb.slice(), right: edgeTemp.right.rgb.slice(), bottom: edgeTemp.bottom.rgb.slice(), left: edgeTemp.left.rgb.slice() };
    const topRightRgb = trN > 0 ? [round(trR / trN), round(trG / trN), round(trB / trN)] : edgeTemp.top.rgb.slice();

    let sumW = 0, sumWX = 0, sumWY = 0, edgeGradSum = 0;
    for (let y = 0; y < eh; y++) {
      const ny = (y + 0.5) / eh, inUp = ny >= 0.15 && ny <= 0.55, upB = inUp ? 1.65 : (ny > 0.85 ? 0.65 : 1.0);
      const ro = y * ew, nro = y + 1 < eh ? ro + ew : ro;
      for (let x = 0; x < ew; x++) {
        const cur = ro + x, grad = abs(pLuma[x + 1 < ew ? cur + 1 : cur] - pLuma[cur]) + abs(pLuma[nro + x] - pLuma[cur]);
        edgeGradSum += grad;
        const faceB = inUp && (skinArr[cur] > 1.0 || satArr[cur] > 0.28) ? 1.35 : 1.0;
        const sal = (grad * 1.25 + satArr[cur] * 0.52) * skinArr[cur] * upB * faceB;
        if (sal < 0.065) continue;
        const wt = sal * sal; sumW += wt; sumWX += wt * ((x + 0.5) / ew); sumWY += wt * ny;
      }
    }
    const edgeDensity = r4(edgeGradSum / max(1, count));
    const focal = sumW <= 1e-5 ? { fx: 0.5, fy: 0.42 } : { fx: cl(sumWX / sumW, 0.12, 0.88, 0.5), fy: cl(sumWY / sumW, 0.15, 0.85, 0.42) };

    const ranked = [];
    for (let s = 0; s < 39; s++) {
      const cnt = bkCnt[s]; if (cnt <= 0 || bkW[s] <= 0) continue;
      const rgb = [round(bkR[s] / bkW[s]), round(bkG[s] / bkW[s]), round(bkB[s] / bkW[s])], oklch = rgbToOklch(rgb);
      const lQ = oklch.C < 0.04 && (oklch.L < 0.20 || oklch.L > 0.93) ? 0.14 : (oklch.L >= 0.22 && oklch.L <= 0.88 ? 1.25 : 0.82);
      ranked.push({ rgb, hex: rgbToHex(rgb), oklch, score: pow(cnt, 0.58) * (0.26 + oklch.C * 22.0) * lQ });
    }
    ranked.sort((a, b) => b.score - a.score);

    const swatches = [];
    for (let i = 0; i < ranked.length && swatches.length < 4; i++) {
      const c = ranked[i];
      const dup = swatches.some((s) => {
        const dist = hypot(s.rgb[0] - c.rgb[0], s.rgb[1] - c.rgb[1], s.rgb[2] - c.rgb[2]);
        let dh = abs(s.oklch.H - c.oklch.H); if (dh > 180) dh = 360 - dh;
        return dist < 34 || (s.oklch.C >= 0.028 && c.oklch.C >= 0.028 && dh < 24 && abs(s.oklch.L - c.oklch.L) < 0.20);
      });
      if (!dup) swatches.push({ rgb: c.rgb, hex: c.hex, oklch: c.oklch });
    }
    const realSwatchCount = swatches.length, baseSw = swatches[0] || { rgb: fbAccent.slice(), oklch: rgbToOklch(fbAccent) };
    const isLowC = persona === 'achromatic-silver' || (meanChroma < 0.036 && maxChroma < 0.085), jewelSteps = [0, 32, -34, 152];
    while (swatches.length < 4) {
      const idx = swatches.length;
      const rgb = isLowC
        ? oklchToRgbGamutSafe(cl(0.32 + idx * 0.16, 0.24, 0.82, 0.56), 0.012, baseSw.oklch.H || 240)
        : oklchToRgbGamutSafe(cl(baseSw.oklch.L + (idx % 2 === 0 ? 0.07 : -0.05), 0.36, 0.80, 0.60), cl(max(0.11, baseSw.oklch.C * 0.94), 0.10, 0.19, 0.15), ((baseSw.oklch.H + jewelSteps[idx % 4]) % 360 + 360) % 360);
      swatches.push({ rgb, hex: rgbToHex(rgb), oklch: rgbToOklch(rgb) });
    }
    const toneKey = classifyToneKey(swatches[0].rgb, meanChroma);

    let bestGr = 0, bestGrCnt = grCnt[0], bestChrGr = -1, bestChrCnt = 0;
    for (let b = 1; b < 13; b++) {
      if (grCnt[b] > bestChrCnt) { bestChrCnt = grCnt[b]; bestChrGr = b; }
      if (grCnt[b] > bestGrCnt) { bestGrCnt = grCnt[b]; bestGr = b; }
    }
    const winGr = bestGr === 0 && bestChrGr > 0 && bestChrCnt >= validCnt * 0.25 ? bestChrGr : bestGr, gDiv = max(1, grCnt[winGr]);
    const groundRgb = [round(grR[winGr] / gDiv), round(grG[winGr] / gDiv), round(grB[winGr] / gDiv)];
    const groundHex = rgbToHex(groundRgb), groundOklch = rgbToOklch(groundRgb), groundHue = groundOklch.H, groundCoverage = r4(grCnt[winGr] / validCnt);
    const gRad = groundHue * (PI / 180), gL = groundOklch.L, gA = groundOklch.C * cos(gRad), gB = groundOklch.C * sin(gRad), gChrom = groundOklch.C >= 0.025;
    const fgR = new Float64Array(24), fgG = new Float64Array(24), fgB = new Float64Array(24), fgW = new Float64Array(24), fgDe = new Float64Array(24), fgCnt = new Int32Array(24);
    for (let i = 0; i < validCnt; i++) {
      const c = pxC[i], l = pxL[i];
      if (c < 0.055 || l < 0.14 || l > 0.94) continue;
      const dE = hypot(l - gL, pxA[i] - gA, pxB[i] - gB);
      if (dE < 0.18) continue;
      const h = pxH[i]; if (gChrom && hueDistance(h, groundHue) < 36) continue;
      const bin = min(23, (h / 15) | 0), w = (0.4 + c * 8) * (0.5 + dE * 3.2);
      fgR[bin] += pxR[i] * w; fgG[bin] += pxG[i] * w; fgB[bin] += pxB2[i] * w; fgW[bin] += w; fgDe[bin] += dE * w; fgCnt[bin] += 1;
    }
    const fgCand = [], minFgCnt = validCnt < 200 ? 1 : max(2, floor(validCnt * 0.005));
    for (let b = 0; b < 24; b++) {
      if (fgCnt[b] < minFgCnt || fgW[b] <= 0) continue;
      const ar = fgCnt[b] / validCnt; if (ar > 0.45) continue;
      const rgb = [round(fgR[b] / fgW[b]), round(fgG[b] / fgW[b]), round(fgB[b] / fgW[b])], oklch = rgbToOklch(rgb);
      const dH = gChrom ? hueDistance(oklch.H, groundHue) : 180, avgDe = fgDe[b] / fgW[b];
      const aB = ar <= 0.15 ? cl(ar / 0.02, 0.48, 1.18, 0.8) : cl(1.18 - (ar - 0.15) * 1.35, 0.45, 1.18, 0.8);
      const uPen = evaluateUglyColorPenalty(oklch.L, oklch.C, oklch.H, gChrom ? groundHue : null);
      fgCand.push({ rgb, hex: rgbToHex(rgb), oklch, areaRatio: r4(ar), deltaE: r4(avgDe), deltaH: r2(dH), saliencyScore: r4(avgDe * (0.65 + oklch.C * 5.2) * aB * max(0.08, 1 - uPen * 0.42)) });
    }
    fgCand.sort((a, b) => b.saliencyScore - a.saliencyScore);
    const figureAccents = [];
    for (let i = 0; i < fgCand.length && figureAccents.length < 4; i++) {
      if (figureAccents.every((f) => hueDistance(f.oklch.H, fgCand[i].oklch.H) >= 24)) figureAccents.push(fgCand[i]);
    }

    const hasNeon = rawVivid >= 0.012 || (rawHighSat >= 0.025 && maxChroma >= 0.11);
    const archetype = (meanLuma < 0.24 && p85Luma < 0.58 && (hasNeon || maxChroma >= 0.08)) ? 'dark-neon'
      : ((meanChroma < 0.036 && rawHighSat < 0.08 && maxChroma < 0.095) || (meanLuma >= 0.22 && meanChroma < 0.044 && edgeDensity < 0.045 && rawHighSat < 0.08)) ? 'minimal-editorial'
      : (meanLuma < 0.24 && p85Luma < 0.58) ? 'dark-neon'
      : (rawVivid >= 0.24 || (rawHighSat >= 0.36 && edgeDensity >= 0.055) || (meanChroma >= 0.115 && rawHighSat >= 0.26)) ? 'anime-vibrant'
      : (meanLuma >= 0.46 || (topRowGlare >= 0.60 && meanLuma >= 0.32)) ? 'bright-scenic'
      : meanChroma >= 0.075 ? 'anime-vibrant' : (meanLuma < 0.28 ? 'dark-neon' : 'minimal-editorial');

    const cfgMap = {
      'anime-vibrant': ['melt', isLight ? 0.36 : 0.46, 'auto', round(cl(76 + topRowGlare * 56, 76, 132, 108))],
      'dark-neon': ['melt', isLight ? 0.32 : 0.56, 'auto', round(cl(74 + topRowGlare * 52, 74, 126, 80))],
      'bright-scenic': ['melt', isLight ? 0.42 : 0.34, 'auto', round(cl(88 + topRowGlare * 44, 88, 132, 122))],
      'minimal-editorial': ['island', isLight ? 0.44 : 0.50, 'center', round(cl(74 + topRowGlare * 50, 74, 124, 84))],
    };
    const [recommendedStage, recommendedExposure, recommendedFocal, recommendedTopSpanPx] = cfgMap[archetype];
    const vm = getVisionMod();
    const smartComposition = vm && typeof vm.analyzeSmartComposition === 'function' ? vm.analyzeSmartComposition(rgbaData, ew, eh, opts && opts.layoutMetrics) : buildDefaultSmartComposition(focal);
    const polarityPressure = fallbackPolarityPressure({ meanLuma, p85Luma, p15Luma, topRowGlare }, !isLight);
    const apcaDiagnostics = computeDnaApcaDiagnostics(meanLuma, p85Luma, p15Luma, isLight);
    const recommendedDirectorMood = selectRecommendedDirectorMood(archetype, polarityPressure, edgeDensity, isLight, smartComposition);

    const chromaProfile = {
      meanChroma: r4(meanChroma), p88Chroma: r4(p88Chroma), p95Chroma: r4(p95Chroma), effChroma: r4(effChroma),
      maxChroma: r4(maxChroma), hueConcentration: r4(hueConcentration), top2HueCoverage, activeHueCount,
      achromaticRatio, highSatRatio, vividRatio, realSwatchCount, persona,
    };
    return {
      meanLuma: r4(meanLuma), p85Luma: r4(p85Luma), p15Luma: r4(p15Luma),
      meanChroma: chromaProfile.meanChroma, p95Chroma: chromaProfile.p95Chroma, effChroma: chromaProfile.effChroma,
      hueConcentration: chromaProfile.hueConcentration, top2HueCoverage, activeHueCount, persona, chromaProfile,
      achromaticRatio, highSatRatio, vividRatio, edgeDensity, pixelCount: validCnt, gridLuma, gridSat,
      topRowGlare, colGlare, edgeTemp, edgeColors, topRightRgb, focal, smartComposition, polarityPressure,
      recommendedDirectorMood, apcaDiagnostics, swatches, toneKey, archetype,
      groundRgb, groundHex, groundOklch, groundHue, groundCoverage, figureAccents,
      recommendedStage, recommendedExposure, recommendedFocal, recommendedTopSpanPx,
    };
  }

  const MAX_DNA_CACHE_SIZE = 64, PERSIST_DNA_KEY = 'ag_prism_wp_dna_v1', MAX_PERSIST_DNA = 12, _dnaLruCache = new Map();
  let _persistLoaded = false;
  const getStorage = () => { try { return G?.localStorage || (typeof window !== 'undefined' ? window.localStorage : null) || null; } catch { return null; } };
  function loadPersistedDna() {
    if (_persistLoaded) return;
    _persistLoaded = true;
    const st = getStorage();
    if (!st?.getItem) return;
    try {
      const raw = st.getItem(PERSIST_DNA_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj)) {
        if (k && v && typeof v === 'object' && !v.isFallbackDna && Number(v.pixelCount) >= 4 && Array.isArray(v.swatches) && v.swatches.length) {
          _dnaLruCache.set(k, v);
        }
      }
    } catch {}
  }
  function savePersistedDna() {
    const st = getStorage();
    if (!st?.setItem) return;
    try {
      const entries = [];
      for (const [k, v] of _dnaLruCache.entries()) {
        if (v && !v.isFallbackDna && Number(v.pixelCount) >= 4) entries.push([k, v]);
      }
      const keep = entries.slice(-MAX_PERSIST_DNA);
      const out = {};
      for (const [k, v] of keep) out[k] = v;
      st.setItem(PERSIST_DNA_KEY, JSON.stringify(out));
    } catch {}
  }
  function buildDnaCacheKey(mediaKey, polarity) {
    const mk = typeof mediaKey === 'string' ? mediaKey.trim() : '';
    if (!mk) return '';
    if (polarity === undefined || polarity === null || polarity === '') return mk;
    const pol = typeof polarity === 'boolean' ? (polarity ? 'light' : 'dark') : (String(polarity).trim().toLowerCase() === 'light' ? 'light' : 'dark');
    return `${mk}|${pol}`;
  }
  function getCachedDna(mediaKey, polarity) {
    loadPersistedDna();
    const key = buildDnaCacheKey(mediaKey, polarity);
    if (!key || !_dnaLruCache.has(key)) return null;
    const val = _dnaLruCache.get(key);
    _dnaLruCache.delete(key); _dnaLruCache.set(key, val);
    return val;
  }
  function setCachedDna(mediaKey, polarityOrDna, maybeDna) {
    loadPersistedDna();
    const two = maybeDna === undefined && polarityOrDna && typeof polarityOrDna === 'object';
    const key = two ? buildDnaCacheKey(mediaKey) : buildDnaCacheKey(mediaKey, polarityOrDna);
    const dna = two ? polarityOrDna : maybeDna;
    if (!key || !dna || typeof dna !== 'object') return null;
    if (_dnaLruCache.has(key)) _dnaLruCache.delete(key);
    else if (_dnaLruCache.size >= MAX_DNA_CACHE_SIZE) {
      const oldest = _dnaLruCache.keys().next().value;
      if (oldest !== undefined) _dnaLruCache.delete(oldest);
    }
    _dnaLruCache.set(key, dna);
    if (!dna.isFallbackDna && Number(dna.pixelCount) >= 4) savePersistedDna();
    return dna;
  }
  const clearDnaCache = () => {
    _dnaLruCache.clear();
    _persistLoaded = false;
    try { getStorage()?.removeItem?.(PERSIST_DNA_KEY); } catch {}
  };

  const exported = {
    MAX_DNA_CACHE_SIZE, computeMediaKey, buildFallbackPalette, buildFallbackDna, analyzeImageSaliency,
    analyzeArtworkDna, extractForegroundDepthMask, getCachedDna, setCachedDna, clearDnaCache,
  };
  G.__agPrismWpOpticsDna = exported;
  if (typeof window !== 'undefined') window.__agPrismWpOpticsDna = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
