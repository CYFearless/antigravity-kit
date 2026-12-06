// Obsidian Prism — Channel 7 v5 WebGL2 Optical Stage Renderer (Dual Kawase + AgX + 16-bit Depth + Blue-Noise)
// Zero external deps, 0 innerHTML, strict 0fps idle sleep (preserveDrawingBuffer: false swap-chain), complete VRAM teardown.

(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const WEBGL_CONTEXT_OPTS = Object.freeze({
    alpha: true, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'low-power',
  });
  const MAX_DEPTH_FG_W = 640;
  const MAX_DEPTH_FG_H = 360;
  const NEUTRAL_DEPTH_PX = new Uint8Array([128, 0, 0, 255]);

  const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const sstep = (e0, e1, x) => { const t = cl((x - e0) / Math.max(1e-5, e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

  // Deterministic 64x64 blue-noise dither (R2 quasirandom + toroidal Laplacian high-pass whitening)
  let _bn64 = null;
  function createBlueNoiseData64() {
    if (_bn64) return _bn64;
    const N = 64, raw = new Float32Array(N * N), hp = new Float32Array(N * N);
    const phi2 = 1.324717957244746, a1 = 1 / phi2, a2 = a1 * a1;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const ig = (52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1;
        const r2 = (0.5 + a1 * x + a2 * y) % 1;
        raw[y * N + x] = (ig * 0.62 + r2 * 0.38) % 1;
      }
    }
    let minV = 1e9, maxV = -1e9;
    for (let y = 0; y < N; y++) {
      const ym = (y + 63) & 63, yp = (y + 1) & 63;
      for (let x = 0; x < N; x++) {
        const xm = (x + 63) & 63, xp = (x + 1) & 63;
        const avg = (raw[ym * N + x] + raw[yp * N + x] + raw[y * N + xm] + raw[y * N + xp]) * 0.25;
        const v = raw[y * N + x] - avg * 0.65;
        hp[y * N + x] = v;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    const out = new Uint8Array(N * N * 4), inv = 1 / Math.max(1e-6, maxV - minV);
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      out[o] = cl(Math.round((hp[i] - minV) * inv * 255), 0, 255);
      out[o + 1] = cl(Math.round((raw[i] * 255 + 85) % 256), 0, 255);
      out[o + 2] = cl(Math.round((raw[(i * 17 + 31) & 4095] * 255 + 171) % 256), 0, 255);
      out[o + 3] = 255;
    }
    _bn64 = out;
    return out;
  }

  const STAGE_VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // Pass 1A: 5-tap Dual Kawase Downsample
  const KAWASE_DOWN_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uHalfPixel;
uniform float uOffset;
in vec2 vUv;
out vec4 fragColor;
void main(){
  vec2 o = uHalfPixel * uOffset;
  vec4 s = texture(uTex, vUv) * 4.0;
  s += texture(uTex, clamp(vUv - o, 0.001, 0.999));
  s += texture(uTex, clamp(vUv + o, 0.001, 0.999));
  s += texture(uTex, clamp(vUv + vec2(o.x, -o.y), 0.001, 0.999));
  s += texture(uTex, clamp(vUv - vec2(o.x, -o.y), 0.001, 0.999));
  fragColor = s * 0.125;
}`;

  // Pass 1B: 8-tap Dual Kawase Upsample
  const KAWASE_UP_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uHalfPixel;
uniform float uOffset;
in vec2 vUv;
out vec4 fragColor;
void main(){
  vec2 o = uHalfPixel * uOffset;
  vec4 s = texture(uTex, clamp(vUv + vec2(-o.x * 2.0, 0.0), 0.001, 0.999));
  s += texture(uTex, clamp(vUv + vec2(-o.x, o.y), 0.001, 0.999)) * 2.0;
  s += texture(uTex, clamp(vUv + vec2(0.0, o.y * 2.0), 0.001, 0.999));
  s += texture(uTex, clamp(vUv + vec2(o.x, o.y), 0.001, 0.999)) * 2.0;
  s += texture(uTex, clamp(vUv + vec2(o.x * 2.0, 0.0), 0.001, 0.999));
  s += texture(uTex, clamp(vUv + vec2(o.x, -o.y), 0.001, 0.999)) * 2.0;
  s += texture(uTex, clamp(vUv + vec2(0.0, -o.y * 2.0), 0.001, 0.999));
  s += texture(uTex, clamp(vUv + vec2(-o.x, -o.y), 0.001, 0.999)) * 2.0;
  fragColor = s / 12.0;
}`;

  // Final Pass: Cover UV + 16-bit R+G Depth Parallax + Non-Uniform DoF + AgX Tone Map + Theater + Blue-Noise
  const STAGE_FINAL_FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D uImageTex, uBlurTex, uDepthTex, uBlueNoiseTex;
uniform vec2 uResolution, uMediaSize, uFocalOffset, uSubjectCenter, uPointer;
uniform vec4 uReadingRect;
uniform vec3 uScrimColor, uAccentColor;
uniform float uFitContain, uHasDepth, uParallaxStrength, uBlurStrength, uSubjectRadius;
uniform float uAgxMix, uExposure, uActDim, uRippleProgress, uOpacity, uIsLight;
in vec2 vUv;
out vec4 fragColor;

vec3 agxSigmoid(vec3 x){
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 applyAgX(vec3 srgb, float expScale){
  vec3 v = pow(max(clamp(srgb, 0.0, 1.0), vec3(0.0)), vec3(2.2)) * expScale;
  const mat3 insetM = mat3(
    0.84247906, 0.04232824, 0.04237565,
    0.07843360, 0.87846864, 0.07843360,
    0.07922375, 0.07916613, 0.87914297);
  const mat3 outsetM = mat3(
    1.19687901, -0.05289685, -0.05297164,
    -0.09802088, 1.15190313, -0.09804345,
    -0.09902974, -0.09896118, 1.15107367);
  v = insetM * v;
  v = clamp(log2(max(v, vec3(1e-6))), -12.47393, 4.026069);
  v = (v + 12.47393) / 16.5;
  return clamp(outsetM * agxSigmoid(v), 0.0, 1.0);
}

vec2 mapCoverUv(vec2 suv){
  vec2 uvTop = vec2(suv.x, 1.0 - suv.y);
  float va = max(0.01, uResolution.x / max(1.0, uResolution.y));
  float ia = max(0.01, uMediaSize.x / max(1.0, uMediaSize.y));
  vec2 sc = vec2(1.0);
  if (uFitContain > 0.5) { if (ia > va) sc.y = ia / va; else sc.x = va / ia; }
  else { if (ia > va) sc.x = va / ia; else sc.y = ia / va; }
  vec2 f = clamp(uFocalOffset, vec2(0.0), vec2(1.0));
  return f + (uvTop - f) * sc;
}

float depth16(vec2 uv){
  vec2 rg = texture(uDepthTex, clamp(uv, 0.002, 0.998)).rg;
  return dot(rg, vec2(1.0, 1.0 / 255.0));
}

void main(){
  vec2 baseUv = mapCoverUv(vUv);
  if (uFitContain > 0.5 && (baseUv.x < 0.0 || baseUv.x > 1.0 || baseUv.y < 0.0 || baseUv.y > 1.0)) {
    fragColor = vec4(uScrimColor, uOpacity);
    return;
  }
  vec2 uv = clamp(baseUv, 0.001, 0.999);
  float dVal = 0.5;
  if (uHasDepth > 0.5) {
    float pSc = clamp(uParallaxStrength, 0.0, 0.04);
    vec2 safeUv = mix(vec2(pSc * 1.15), vec2(1.0 - pSc * 1.15), uv);
    float d0 = depth16(safeUv);
    vec2 midUv = clamp(safeUv - vec2(uPointer.x, -uPointer.y) * ((d0 - 0.42) * pSc * 0.5), 0.002, 0.998);
    dVal = depth16(midUv);
    uv = clamp(safeUv - vec2(uPointer.x, -uPointer.y) * ((dVal - 0.42) * pSc), 0.002, 0.998);
  }

  vec3 sharp = texture(uImageTex, uv).rgb, col = sharp;
  if (uBlurStrength > 0.005) {
    vec2 uvTop = vec2(vUv.x, 1.0 - vUv.y);
    float asp = uResolution.x / max(1.0, uResolution.y);
    float dist = length((uvTop - uSubjectCenter) * vec2(asp, 1.0));
    float innerR = max(0.08, uSubjectRadius);
    float radial = smoothstep(innerR, innerR + 0.34, dist);
    float readBoost = 0.0;
    if (uReadingRect.z > uReadingRect.x && uReadingRect.w > uReadingRect.y) {
      float ix = smoothstep(uReadingRect.x - 0.06, uReadingRect.x + 0.04, uvTop.x) * (1.0 - smoothstep(uReadingRect.z - 0.04, uReadingRect.z + 0.06, uvTop.x));
      float iy = smoothstep(uReadingRect.y - 0.06, uReadingRect.y + 0.04, uvTop.y) * (1.0 - smoothstep(uReadingRect.w - 0.04, uReadingRect.w + 0.06, uvTop.y));
      readBoost = ix * iy * 0.65;
    }
    float dBlur = uHasDepth > 0.5 ? smoothstep(0.08, 0.45, abs(dVal - 0.62)) * 0.45 : 0.0;
    float bf = clamp(max(radial, max(readBoost, dBlur)) * uBlurStrength, 0.0, 1.0) * smoothstep(innerR * 0.78, innerR * 1.05, dist);
    if (bf > 0.002) col = mix(sharp, texture(uBlurTex, uv).rgb, bf);
  }

  float expC = clamp(uExposure, 0.4, 1.25);
  if (uAgxMix > 0.001) col = mix(col * expC, applyAgX(col, max(0.35, uExposure)), clamp(uAgxMix, 0.0, 1.0));
  else col = clamp(col * expC, 0.0, 1.0);

  if (uActDim > 0.001) col = mix(col, uScrimColor, clamp(uActDim, 0.0, 0.85));

  if (uRippleProgress > 0.001 && uRippleProgress < 0.999) {
    vec2 p = (vUv - vec2(0.5, 0.46)) * vec2(uResolution.x / max(1.0, uResolution.y), 1.0);
    float band = exp(-pow((length(p) - uRippleProgress * 1.18) / 0.065, 2.0));
    float env = sin(uRippleProgress * 3.14159265) * (1.0 - uRippleProgress * 0.45);
    col = clamp(col + mix(uAccentColor, vec3(0.96, 0.97, 1.0), 0.45) * (band * env * (uIsLight > 0.5 ? 0.14 : 0.22)), 0.0, 1.0);
  }

  vec3 bn = texture(uBlueNoiseTex, gl_FragCoord.xy / 64.0).rgb;
  col = clamp(col + (bn - 0.5) / 255.0, 0.0, 1.0);
  fragColor = vec4(col * uOpacity, uOpacity);
}`;

  function linkProgram(gl, vSrc, fSrc) {
    const mk = (t, s) => {
      const sh = gl.createShader(t);
      if (!sh) return null;
      gl.shaderSource(sh, s);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { try { gl.deleteShader(sh); } catch {} return null; }
      return sh;
    };
    const vs = mk(gl.VERTEX_SHADER, vSrc), fs = mk(gl.FRAGMENT_SHADER, fSrc);
    if (!vs || !fs) { if (vs) try { gl.deleteShader(vs); } catch {} if (fs) try { gl.deleteShader(fs); } catch {} return null; }
    const p = gl.createProgram();
    if (!p) { try { gl.deleteShader(vs); gl.deleteShader(fs); } catch {} return null; }
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    try { gl.deleteShader(vs); gl.deleteShader(fs); } catch {}
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { try { gl.deleteProgram(p); } catch {} return null; }
    return p;
  }

  function setupTex(gl, tex, repeat) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE, fil = repeat ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fil);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, fil);
  }

  function coverRect(sw, sh, dw, dh, fx, fy, contain) {
    const sc = contain ? Math.min(dw / Math.max(1, sw), dh / Math.max(1, sh)) : Math.max(dw / Math.max(1, sw), dh / Math.max(1, sh));
    const drawW = sw * sc, drawH = sh * sc;
    return { dx: (dw - drawW) * cl(fx, 0, 1), dy: (dh - drawH) * cl(fy, 0, 1), drawW, drawH };
  }

  // Pixel-accurate 16-bit R+G depth foreground extractor for depth-sandwich foreground canvas
  function extractDepthForegroundCanvas(depthImgEl, threshold, outCanvas, extraOpts) {
    if (!depthImgEl) return null;
    const opts = extraOpts && typeof extraOpts === 'object' && !extraOpts.tagName ? extraOpts : {};
    const sourceImg = (extraOpts && extraOpts.tagName ? extraOpts : null) || opts.sourceImage || opts.beautyImage || null;
    const thr = cl(Number.isFinite(Number(threshold)) ? Number(threshold) : 0.48, 0.02, 0.98);
    const feather = cl(Number.isFinite(Number(opts.feather)) ? Number(opts.feather) : 0.032, 0.004, 0.25);
    const invert = Boolean(opts.invert), contain = opts.fit === 'contain';
    const fx = Number.isFinite(Number(opts.focalX)) ? Number(opts.focalX) : 0.5;
    const fy = Number.isFinite(Number(opts.focalY)) ? Number(opts.focalY) : 0.5;
    const doc = opts.document || (outCanvas && outCanvas.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    const dW = Number(depthImgEl.naturalWidth || depthImgEl.videoWidth || depthImgEl.width) || 0;
    const dH = Number(depthImgEl.naturalHeight || depthImgEl.videoHeight || depthImgEl.height) || 0;
    if (dW <= 0 || dH <= 0) return null;

    let canvas = outCanvas;
    if (!canvas) {
      if (!doc || typeof doc.createElement !== 'function') return null;
      canvas = doc.createElement('canvas');
    }
    const rawW = Math.max(1, Math.round(Number(opts.width) || Number(canvas.width) || dW));
    const rawH = Math.max(1, Math.round(Number(opts.height) || Number(canvas.height) || dH));
    const capScale = Math.min(1, MAX_DEPTH_FG_W / rawW, MAX_DEPTH_FG_H / rawH);
    const targetW = Math.max(1, Math.min(MAX_DEPTH_FG_W, Math.round(rawW * capScale)));
    const targetH = Math.max(1, Math.min(MAX_DEPTH_FG_H, Math.round(rawH * capScale)));
    const hadPreset = !sourceImg && canvas.width === targetW && canvas.height === targetH && Boolean(opts.preserveExistingRgb);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext && canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.putImageData !== 'function') return null;
    const scratch = doc && typeof doc.createElement === 'function' ? doc.createElement('canvas') : null;
    if (!scratch) return null;
    scratch.width = targetW; scratch.height = targetH;
    const dCtx = scratch.getContext && scratch.getContext('2d', { willReadFrequently: true });
    if (!dCtx) { try { scratch.width = scratch.height = 0; } catch {} return null; }

    let dPx, outImg;
    try {
      const dr = coverRect(dW, dH, targetW, targetH, fx, fy, contain);
      dCtx.clearRect(0, 0, targetW, targetH);
      dCtx.drawImage(depthImgEl, dr.dx, dr.dy, dr.drawW, dr.drawH);
      dPx = dCtx.getImageData(0, 0, targetW, targetH).data;
      if (sourceImg) {
        const sW = Number(sourceImg.naturalWidth || sourceImg.videoWidth || sourceImg.width) || targetW;
        const sH = Number(sourceImg.naturalHeight || sourceImg.videoHeight || sourceImg.height) || targetH;
        const sr = coverRect(sW, sH, targetW, targetH, fx, fy, contain);
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(sourceImg, sr.dx, sr.dy, sr.drawW, sr.drawH);
        outImg = ctx.getImageData(0, 0, targetW, targetH);
      } else {
        outImg = hadPreset ? ctx.getImageData(0, 0, targetW, targetH) : ctx.createImageData(targetW, targetH);
      }
      const px = outImg.data, total = targetW * targetH, fillMask = !sourceImg && !hadPreset;
      let fgCount = 0;
      for (let i = 0; i < total; i++) {
        const o = i * 4, d16 = (dPx[o] + dPx[o + 1] / 255) / 255;
        const mask = sstep(thr - feather, thr + feather, invert ? 1 - d16 : d16);
        if (mask > 0.5) fgCount += 1;
        if (fillMask) { px[o] = px[o + 1] = px[o + 2] = 255; px[o + 3] = Math.round(mask * 255); }
        else px[o + 3] = Math.round((px[o + 3] / 255) * mask * 255);
      }
      ctx.putImageData(outImg, 0, 0);
      canvas.__agDepthMeta = { width: targetW, height: targetH, threshold: thr, foregroundRatio: total ? fgCount / total : 0, hasSourceColor: !fillMask };
      return canvas;
    } catch {
      return null;
    } finally {
      try { scratch.width = scratch.height = 0; } catch {}
    }
  }

  function createWebglStageRenderer(canvas, opts) {
    const o = opts || {}, win = o.window || G, pm = String(o.performanceMode || '').trim().toLowerCase();
    const unsupported = (reason) => ({
      supported: false, mode: 'unsupported', reason, canvas: canvas || null,
      setImage: () => false, setDepthMap: () => false, clearDepthMap: () => false, extractDepthForegroundCanvas,
      setParams() {}, triggerCompletionRipple() {}, setPointer() {}, resize() {},
      renderOnce: () => false, pause() {}, isAlive: () => false, isRunning: () => false, isSleeping: () => true,
      getState: () => ({ supported: false, reason }), destroy() {},
    });
    if (!canvas || typeof canvas.getContext !== 'function') return unsupported('no-canvas');
    if (pm === 'performance' || pm === 'eco' || o.ecoMode === true) return unsupported('eco-mode');

    let gl = null;
    try { gl = canvas.getContext('webgl2', WEBGL_CONTEXT_OPTS); } catch { gl = null; }
    if (!gl) return unsupported('webgl2-unavailable');

    let downProg = null, upProg = null, finalProg = null, vbo = null;
    let aDown = -1, aUp = -1, aFinal = -1, uDown = null, uUp = null, uFin = null;
    let imageTex = null, depthTex = null, blueNoiseTex = null;
    const fbos = [];
    let kawaseDirty = true, kBaseW = 0, kBaseH = 0;
    const uLocs = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    const FIN_UNIFORMS = [
      'uImageTex', 'uBlurTex', 'uDepthTex', 'uBlueNoiseTex', 'uResolution', 'uMediaSize', 'uFocalOffset',
      'uSubjectCenter', 'uPointer', 'uReadingRect', 'uScrimColor', 'uAccentColor', 'uFitContain',
      'uHasDepth', 'uParallaxStrength', 'uBlurStrength', 'uSubjectRadius', 'uAgxMix', 'uExposure',
      'uActDim', 'uRippleProgress', 'uOpacity', 'uIsLight',
    ];

    function initGpuResources() {
      if (!gl || (typeof gl.isContextLost === 'function' && gl.isContextLost())) return false;
      const dp = linkProgram(gl, STAGE_VERT_SRC, KAWASE_DOWN_FRAG_SRC);
      const up = linkProgram(gl, STAGE_VERT_SRC, KAWASE_UP_FRAG_SRC);
      const fp = linkProgram(gl, STAGE_VERT_SRC, STAGE_FINAL_FRAG_SRC);
      if (!dp || !up || !fp) {
        for (const p of [dp, up, fp]) if (p) try { gl.deleteProgram(p); } catch {}
        return false;
      }
      downProg = dp; upProg = up; finalProg = fp;
      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      aDown = gl.getAttribLocation(dp, 'aPos'); aUp = gl.getAttribLocation(up, 'aPos'); aFinal = gl.getAttribLocation(fp, 'aPos');
      uDown = uLocs(dp, ['uTex', 'uHalfPixel', 'uOffset']);
      uUp = uLocs(up, ['uTex', 'uHalfPixel', 'uOffset']);
      uFin = uLocs(fp, FIN_UNIFORMS);
      imageTex = gl.createTexture(); depthTex = gl.createTexture(); blueNoiseTex = gl.createTexture();
      setupTex(gl, imageTex, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([14, 15, 20, 255]));
      setupTex(gl, depthTex, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 0, 0, 255]));
      setupTex(gl, blueNoiseTex, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, createBlueNoiseData64());
      kawaseDirty = true;
      return true;
    }

    if (!initGpuResources()) {
      try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
      return unsupported('shader-compile-failed');
    }

    function disposeFbos() {
      for (let i = 0; i < fbos.length; i++) {
        if (fbos[i].fb) try { gl.deleteFramebuffer(fbos[i].fb); } catch {}
        if (fbos[i].tex) try { gl.deleteTexture(fbos[i].tex); } catch {}
      }
      fbos.length = 0; kBaseW = kBaseH = 0;
    }

    function ensureFbos(bw, bh, levels) {
      if (typeof gl.createFramebuffer !== 'function' || typeof gl.framebufferTexture2D !== 'function') return 0;
      const want = cl(Math.round(levels), 1, 3);
      if (kBaseW !== bw || kBaseH !== bh) {
        disposeFbos();
        kBaseW = bw; kBaseH = bh;
      }
      if (fbos.length >= want) return want;
      let w = fbos.length ? fbos[fbos.length - 1].w : bw;
      let h = fbos.length ? fbos[fbos.length - 1].h : bh;
      for (let i = fbos.length; i < want; i++) {
        w = Math.max(16, Math.round(w * 0.5));
        h = Math.max(16, Math.round(h * 0.5));
        const tex = gl.createTexture();
        setupTex(gl, tex, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        fbos.push({ fb, tex, w, h });
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return want;
    }

    function drawQuad(loc) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0); }
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : null;
    const caf = win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : null;
    const nowMs = () => (win.performance && typeof win.performance.now === 'function' ? win.performance.now() : Date.now());

    let destroyed = false, contextLost = false, paused = false, hasImage = false, hasDepth = false;
    let lastImageSource = null, lastDepthSource = null;
    let rafId = 0, lastTickMs = 0, animEndMs = 0, rippleStartMs = 0, rippleDurMs = 0;
    let viewW = Math.max(1, Number(canvas.width) || 1280), viewH = Math.max(1, Number(canvas.height) || 720);
    let mediaW = 1280, mediaH = 720, maxDpr = cl(Number(o.maxDpr) || 1.5, 0.5, 2.0), reducedMotion = Boolean(o.reducedMotion);

    const cur = {
      focalX: 0.5, focalY: 0.42, subjectX: 0.5, subjectY: 0.42, subjectRadius: 0.24,
      blurStrength: 0, agxMix: 0.72, exposure: 1, actDim: 0,
      pointerX: 0, pointerY: 0, parallaxStrength: 0.018, opacity: 1,
    };
    const tgt = { ...cur };
    const cfg = { fitContain: false, isLight: false, scrimRgb: [11, 11, 14], accentRgb: [91, 137, 214], readingRect: [0, 0, 0, 0] };

    const cancelLoop = () => { if (rafId && caf) try { caf(rafId); } catch {} rafId = 0; lastTickMs = 0; };
    const snapTargets = () => { for (const k of Object.keys(tgt)) cur[k] = tgt[k]; };
    const needLerp = () => Object.keys(tgt).some((k) => Math.abs(cur[k] - tgt[k]) > 0.0012);

    const uploadTex = (unit, tex, src) => {
      try { gl.activeTexture(unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); return true; }
      catch { return false; }
    };
    const onLost = (ev) => { if (ev?.preventDefault) ev.preventDefault(); contextLost = true; cancelLoop(); };
    const onRestored = () => {
      if (destroyed || !gl) return;
      fbos.length = 0; kBaseW = kBaseH = 0; kawaseDirty = true;
      downProg = upProg = finalProg = vbo = imageTex = depthTex = blueNoiseTex = null;
      if (!initGpuResources()) { contextLost = true; return; }
      contextLost = false;
      if (lastImageSource) hasImage = uploadTex(gl.TEXTURE0, imageTex, lastImageSource);
      if (lastDepthSource) hasDepth = uploadTex(gl.TEXTURE2, depthTex, lastDepthSource);
      if (!paused && hasImage) renderOnce();
    };
    if (typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', onLost, false);
      canvas.addEventListener('webglcontextrestored', onRestored, false);
    }

    function runKawase() {
      const bs = cur.blurStrength;
      if (bs <= 0.005 || !hasImage) return imageTex;
      const peakB = Math.max(bs, tgt.blurStrength);
      const allocLv = peakB > 0.7 ? 3 : peakB > 0.35 ? 2 : 1;
      const activeLv = bs > 0.7 ? 3 : bs > 0.35 ? 2 : 1;
      const avail = ensureFbos(Math.min(viewW, 1280), Math.min(viewH, 720), allocLv);
      const cnt = Math.min(avail, activeLv);
      if (cnt <= 0) return imageTex;
      if (!kawaseDirty) return fbos[0].tex;
      const off = 1.0 + bs * 1.4;
      gl.useProgram(downProg); gl.uniform1i(uDown.uTex, 0);
      let sTex = imageTex, sW = Math.max(1, mediaW), sH = Math.max(1, mediaH);
      for (let i = 0; i < cnt; i++) {
        const lv = fbos[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, lv.fb); gl.viewport(0, 0, lv.w, lv.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, sTex);
        gl.uniform2f(uDown.uHalfPixel, 0.5 / sW, 0.5 / sH); gl.uniform1f(uDown.uOffset, off);
        drawQuad(aDown);
        sTex = lv.tex; sW = lv.w; sH = lv.h;
      }
      if (cnt > 1) {
        gl.useProgram(upProg); gl.uniform1i(uUp.uTex, 0);
        for (let i = cnt - 2; i >= 0; i--) {
          const src = fbos[i + 1], dst = fbos[i];
          gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
          gl.uniform2f(uUp.uHalfPixel, 0.5 / src.w, 0.5 / src.h); gl.uniform1f(uUp.uOffset, off);
          drawQuad(aUp);
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      kawaseDirty = false;
      return fbos[0].tex;
    }

    function renderFrame(rp) {
      if (destroyed || contextLost || (typeof gl.isContextLost === 'function' && gl.isContextLost()) || viewW <= 0 || viewH <= 0) return false;
      const bTex = runKawase();
      if (typeof gl.bindFramebuffer === 'function') gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, viewW, viewH);
      gl.useProgram(finalProg);
      const bindU = (u, t, l, i) => { gl.activeTexture(u); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(l, i); };
      bindU(gl.TEXTURE0, imageTex, uFin.uImageTex, 0); bindU(gl.TEXTURE1, bTex, uFin.uBlurTex, 1);
      bindU(gl.TEXTURE2, depthTex, uFin.uDepthTex, 2); bindU(gl.TEXTURE3, blueNoiseTex, uFin.uBlueNoiseTex, 3);
      gl.uniform2f(uFin.uResolution, viewW, viewH); gl.uniform2f(uFin.uMediaSize, mediaW, mediaH);
      gl.uniform2f(uFin.uFocalOffset, cur.focalX, cur.focalY); gl.uniform2f(uFin.uSubjectCenter, cur.subjectX, cur.subjectY);
      gl.uniform2f(uFin.uPointer, cur.pointerX, cur.pointerY);
      gl.uniform4f(uFin.uReadingRect, cfg.readingRect[0], cfg.readingRect[1], cfg.readingRect[2], cfg.readingRect[3]);
      gl.uniform3f(uFin.uScrimColor, cfg.scrimRgb[0] / 255, cfg.scrimRgb[1] / 255, cfg.scrimRgb[2] / 255);
      gl.uniform3f(uFin.uAccentColor, cfg.accentRgb[0] / 255, cfg.accentRgb[1] / 255, cfg.accentRgb[2] / 255);
      const u1 = [
        ['uFitContain', cfg.fitContain ? 1 : 0], ['uHasDepth', hasDepth ? 1 : 0],
        ['uParallaxStrength', reducedMotion ? 0 : cur.parallaxStrength], ['uBlurStrength', cur.blurStrength],
        ['uSubjectRadius', cur.subjectRadius], ['uAgxMix', cur.agxMix], ['uExposure', cur.exposure],
        ['uActDim', cur.actDim], ['uRippleProgress', rp],
        ['uOpacity', cur.opacity], ['uIsLight', cfg.isLight ? 1 : 0],
      ];
      for (let i = 0; i < u1.length; i++) gl.uniform1f(uFin[u1[i][0]], u1[i][1]);
      drawQuad(aFinal);
      return true;
    }

    function stepLoop(ts) {
      rafId = 0;
      if (destroyed || paused || contextLost) return;
      const now = Number.isFinite(ts) ? ts : nowMs();
      const dt = lastTickMs ? cl((now - lastTickMs) / 1000, 0.001, 0.05) : 0.016;
      lastTickMs = now;
      const rate = 1 - Math.exp(-dt * 14), prevB = cur.blurStrength;
      for (const k of Object.keys(tgt)) cur[k] += (tgt[k] - cur[k]) * rate;
      if (Math.abs(cur.blurStrength - prevB) > 0.02) kawaseDirty = true;

      let rp = 0, rippleOn = false;
      if (rippleDurMs > 0) {
        const el = now - rippleStartMs;
        if (el >= rippleDurMs) { rippleDurMs = rippleStartMs = 0; rp = 0; }
        else if (el >= 0) { rp = cl(el / rippleDurMs, 0, 1); rippleOn = true; }
      }
      const animOn = now < animEndMs && needLerp();
      if (!animOn) {
        snapTargets();
        if (Math.abs(cur.blurStrength - prevB) > 0.001) kawaseDirty = true;
      }
      renderFrame(rp);
      if ((animOn || rippleOn) && raf) rafId = raf(stepLoop);
      else cancelLoop();
    }

    function scheduleTransition(ms) {
      if (destroyed || paused || contextLost) return;
      if (reducedMotion || !raf) { snapTargets(); kawaseDirty = true; renderFrame(0); cancelLoop(); return; }
      animEndMs = Math.max(animEndMs, nowMs() + cl(Number(ms) || 350, 16, 350));
      if (!rafId) { lastTickMs = 0; rafId = raf(stepLoop); }
    }

    function resize(w, h, dpr) {
      if (destroyed) return;
      const d = cl(Number(dpr) || Number(win.devicePixelRatio) || 1, 0.5, maxDpr);
      const nw = cl(Math.round((Number(w) || 1280) * d), 16, 3840), nh = cl(Math.round((Number(h) || 720) * d), 16, 2160);
      if (canvas.width !== nw || canvas.height !== nh) { canvas.width = nw; canvas.height = nh; kawaseDirty = true; }
      viewW = nw; viewH = nh;
      if (!paused && hasImage) renderFrame(0);
    }

    const isAlive = () => {
      if (destroyed || contextLost || !gl) return false;
      if (typeof gl.isContextLost === 'function' && gl.isContextLost()) { contextLost = true; cancelLoop(); return false; }
      return Boolean(downProg && upProg && finalProg && vbo && imageTex && depthTex);
    };

    function clearDepthMap(silent) {
      if (destroyed) return false;
      hasDepth = false; lastDepthSource = null;
      tgt.pointerX = cur.pointerX = 0; tgt.pointerY = cur.pointerY = 0;
      if (isAlive() && depthTex) {
        try {
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, depthTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, NEUTRAL_DEPTH_PX);
        } catch {}
        if (!silent && !paused && hasImage) renderFrame(0);
      }
      return true;
    }

    function setImage(imgEl, imgOpts) {
      if (!isAlive() || !imgEl) return false;
      const iw = Number(imgEl.naturalWidth || imgEl.videoWidth || imgEl.width) || 0;
      const ih = Number(imgEl.naturalHeight || imgEl.videoHeight || imgEl.height) || 0;
      if (iw <= 0 || ih <= 0 || !uploadTex(gl.TEXTURE0, imageTex, imgEl)) return false;
      cancelLoop(); animEndMs = rippleStartMs = rippleDurMs = 0;
      if (imgOpts && imgOpts.clearDepth) clearDepthMap(true);
      mediaW = iw; mediaH = ih; hasImage = true; lastImageSource = imgEl; kawaseDirty = true;
      if (imgOpts && typeof imgOpts === 'object') setParams({ ...imgOpts, _deferRender: true });
      if (!paused) {
        if (imgOpts?.immediate || reducedMotion || !raf) { snapTargets(); renderFrame(0); }
        else { renderFrame(0); scheduleTransition(imgOpts?.durationMs || 260); }
      }
      return true;
    }

    function setDepthMap(depthImgEl) {
      if (destroyed) return false;
      if (!depthImgEl) return clearDepthMap(false);
      if (!isAlive()) return false;
      const dw = Number(depthImgEl.naturalWidth || depthImgEl.width) || 0;
      const dh = Number(depthImgEl.naturalHeight || depthImgEl.height) || 0;
      if (dw <= 0 || dh <= 0 || !uploadTex(gl.TEXTURE2, depthTex, depthImgEl)) return false;
      hasDepth = true; lastDepthSource = depthImgEl;
      if (!paused && hasImage) scheduleTransition(260);
      return true;
    }

    function setParams(p) {
      if (destroyed || !p || typeof p !== 'object') return;
      let changed = false;
      const sn = (k, v, lo, hi) => {
        if (v === undefined || v === null) return;
        const n = cl(Number(v), lo, hi);
        if (Number.isFinite(n) && Math.abs(tgt[k] - n) > 1e-4) { tgt[k] = n; changed = true; }
      };
      sn('focalX', p.focalX, 0, 1); sn('focalY', p.focalY, 0, 1);
      sn('subjectX', p.subjectX !== undefined ? p.subjectX : p.subjectCenter?.[0], 0, 1);
      sn('subjectY', p.subjectY !== undefined ? p.subjectY : p.subjectCenter?.[1], 0, 1);
      sn('subjectRadius', p.subjectRadius, 0.08, 0.8);
      if (p.blurStrength !== undefined) sn('blurStrength', p.blurStrength, 0, 1);
      else if (p.blurPx !== undefined) sn('blurStrength', Number(p.blurPx) / 24, 0, 1);
      sn('agxMix', p.agxMix, 0, 1); sn('exposure', p.exposure, 0.4, 1.35);
      sn('actDim', p.actDim, 0, 0.85);
      sn('parallaxStrength', p.parallaxStrength, 0, 0.04); sn('opacity', p.opacity, 0, 1);
      if (p.fit !== undefined && cfg.fitContain !== (p.fit === 'contain')) { cfg.fitContain = p.fit === 'contain'; changed = true; }
      if (p.isLight !== undefined && cfg.isLight !== Boolean(p.isLight)) { cfg.isLight = Boolean(p.isLight); changed = true; }
      if (p.reducedMotion !== undefined) reducedMotion = Boolean(p.reducedMotion);
      if (p.maxDpr !== undefined && Number.isFinite(Number(p.maxDpr))) maxDpr = cl(Number(p.maxDpr), 0.5, 2.0);
      if (Array.isArray(p.scrimRgb) && p.scrimRgb.length >= 3) { cfg.scrimRgb = p.scrimRgb.slice(0, 3).map((x) => cl(+x || 0, 0, 255)); changed = true; }
      if (Array.isArray(p.accentRgb) && p.accentRgb.length >= 3) { cfg.accentRgb = p.accentRgb.slice(0, 3).map((x) => cl(+x || 0, 0, 255)); changed = true; }
      if (Array.isArray(p.readingRect) && p.readingRect.length >= 4) { cfg.readingRect = p.readingRect.slice(0, 4).map((x) => cl(+x || 0, 0, 1)); changed = true; }
      let resumed = false;
      if (p.paused !== undefined) {
        const nextPaused = Boolean(p.paused);
        resumed = paused && !nextPaused;
        paused = nextPaused;
        if (paused) cancelLoop();
      }
      if (!p._deferRender && (changed || resumed) && !paused) {
        if (p.immediate || (resumed && !changed)) { snapTargets(); kawaseDirty = true; renderFrame(0); }
        else scheduleTransition(p.durationMs || 320);
      }
    }

    function setPointer(nx, ny) {
      if (destroyed || reducedMotion) return;
      const x = cl(Number(nx) || 0, -1, 1), y = cl(Number(ny) || 0, -1, 1);
      if (Math.abs(tgt.pointerX - x) < 0.002 && Math.abs(tgt.pointerY - y) < 0.002) return;
      tgt.pointerX = x; tgt.pointerY = y;
      if (!paused && hasDepth) scheduleTransition(320);
    }

    function triggerCompletionRipple(ms) {
      if (destroyed || paused || contextLost || reducedMotion) return;
      rippleStartMs = nowMs(); rippleDurMs = cl(Number(ms) || 600, 180, 900);
      if (raf) { if (!rafId) { lastTickMs = 0; rafId = raf(stepLoop); } }
      else renderFrame(0);
    }

    function renderOnce() { if (destroyed || contextLost) return false; snapTargets(); kawaseDirty = true; return renderFrame(0); }
    function pause(releaseVram) { paused = true; rippleDurMs = 0; cancelLoop(); if (releaseVram && !destroyed) disposeFbos(); }

    function destroy() {
      if (destroyed) return;
      destroyed = true; paused = true; cancelLoop();
      if (typeof canvas.removeEventListener === 'function') {
        try { canvas.removeEventListener('webglcontextlost', onLost, false); } catch {}
        try { canvas.removeEventListener('webglcontextrestored', onRestored, false); } catch {}
      }
      try {
        disposeFbos();
        if (imageTex) gl.deleteTexture(imageTex);
        if (depthTex) gl.deleteTexture(depthTex);
        if (blueNoiseTex) gl.deleteTexture(blueNoiseTex);
        if (vbo) gl.deleteBuffer(vbo);
        if (downProg) gl.deleteProgram(downProg);
        if (upProg) gl.deleteProgram(upProg);
        if (finalProg) gl.deleteProgram(finalProg);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {}
      try { canvas.width = canvas.height = 0; } catch {}
      downProg = upProg = finalProg = vbo = imageTex = depthTex = blueNoiseTex = lastImageSource = lastDepthSource = gl = null;
    }

    return {
      supported: true, mode: 'webgl2', canvas, setImage, setDepthMap, clearDepthMap, extractDepthForegroundCanvas,
      setParams, triggerCompletionRipple, setPointer, resize, renderOnce, pause,
      isAlive, isRunning: () => rafId !== 0, isSleeping: () => rafId === 0,
      getState: () => ({ supported: true, mode: 'webgl2', alive: isAlive(), hasImage, hasDepth, paused, destroyed, sleeping: rafId === 0, viewW, viewH }),
      destroy,
    };
  }

  const exported = {
    WEBGL_CONTEXT_OPTS, MAX_DEPTH_FG_W, MAX_DEPTH_FG_H, STAGE_VERT_SRC, KAWASE_DOWN_FRAG_SRC, KAWASE_UP_FRAG_SRC, STAGE_FINAL_FRAG_SRC,
    createBlueNoiseData64, extractDepthForegroundCanvas, createWebglStageRenderer,
  };
  G.__agPrismWpWebglStage = exported;
  if (typeof window !== 'undefined') window.__agPrismWpWebglStage = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
