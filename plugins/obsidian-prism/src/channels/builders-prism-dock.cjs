// 第二十通道（Ch20 Prism Dock 右侧棱镜控制坞）按需独立构建器：CSS 压缩打包 + 9 语种全量词典压缩 + Shadow DOM 壳与 6 大 Tab 合包
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { getFileSig, sha256Text, computeHash, serializeJsonForEval } = require('../utils/fs-safe.cjs');
const { DEFAULT_CONFIG, reconcileConfigAliases } = require('../config/schema.cjs');
const DEFAULT_BOOT_CFG = reconcileConfigAliases(DEFAULT_CONFIG);
const ALWAYS_BOOT_CFG_KEYS = new Set([
  'configVersion',
  'features',
  'pollIntervalMs',
  'lang',
  'homeMode',
  'ripple',
  'composer',
  'promptStyle',
  'sidebar',
]);
const { resolveBundleCachePathOption } = require('../compiler/cache-validate.cjs');
const { minifyCss, packCssJsExpr } = require('../compiler/css-pack.cjs');
const { JS_KEYWORDS, BLOCK_PREV_TOKENS, tokenizeJs } = require('../compiler/js-tokenizer.cjs');
const { mangleSafeLocals } = require('../compiler/js-mangler.cjs');
const {
  serializeTokens,
  decodeSimpleJsString,
  decodeSimpleTemplateBody,
  hasLoneUtf16Surrogate,
} = require('../compiler/js-serializer.cjs');
const { packDeflateBase91Expr } = require('../compiler/pack-deflate-b91.cjs');
const { minifyEmbeddedGlslTemplates } = require('../compiler/part-preprocess.cjs');
const {
  minifySingleSource,
  scanModulePoolCandidates,
  applyModulePoolReplacements,
} = require('../compiler/js-string-pool.cjs');
const { CHANNEL_MAIN_FRAME_HOST_GUARD } = require('./host-guard.cjs');
const { tagChannelExpressionHash } = require('./channel-spec.cjs');

const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const MASCOT_STAGE_BUNDLE_CACHE = new Map();
const WE_PROPS_BUNDLE_CACHE = new Map();
const WP_GALLERY_BUNDLE_CACHE = new Map();

const DOCK_OUTER_BODY_MIN = (
  '(()=>{' +
  minifySingleSource(
    `try{${CHANNEL_MAIN_FRAME_HOST_GUARD}
const g=globalThis,w=typeof window!=='undefined'?window:g,d=document,DK='__agPrismDock',GK=DK+'MountGen',gD=()=>w[DK]||g[DK],sv=(k,v)=>{try{g[k]=w[k]=v}catch{}},myGen=(Number(w[GK]||g[GK])||0)+1,isStale=()=>(w[GK]||g[GK])!==myGen,cD=()=>{try{gD()?.destroy?.()}catch{}try{d.querySelectorAll?.('[data-testid="ag-prism-dock-host"],[data-testid="ag-prism-dock-trigger"],#ag-prism-theme-toggle,.ag-prism-theme-toast')?.forEach?.(n=>n.remove())}catch{}for(const s of'Dock DockHostTrigger DockBridges DockStore DockUiKit DockI18n DockModules DockWeProps DockWePropsHash DockWpGallery DockWpGalleryHash DockCssText DockCodeHash ThemeToggle ToggleTheme'.split(' ')){const k='__agPrism'+s;try{delete w[k];delete g[k]}catch{}}};
sv(GK,myGen);
const bC=__BC__,tH=__TH__,mR=()=>{if(isStale())return{ok:!0,status:'cancelled',codeHash:tH};if(needDomMarkerOnReady&&!hasDomMarker()&&(isPlainHttpLocalhost||!/\\bantigravity\\b/i.test(d.title||'')))return{ok:!1,status:'skipped-non-host'};let lC=null;try{const s=(w.__agPrism||w.__agClaudeStyle)?.getState?.();if(s?.cfg&&typeof s.cfg==='object')lC=s.cfg}catch{}const lp=lC?.prismDock;if(lp==='off'||lp===!1){cD();return{ok:!0,status:'off',skippedByLiveCfg:!0}}const gE=()=>{const bs=g.__agPrismDockStore?.DEFAULT_CONFIG?{...g.__agPrismDockStore.DEFAULT_CONFIG,...bC}:{...bC};if(!lC)return bs;const o={...bs,...lC};for(const k of['pollIntervalMs','features','configVersion'])if(o[k]==null){if(bC[k]!=null)o[k]=bC[k];else delete o[k]}return o},ex=gD();if(ex&&ex.__prismCodeHash===tH&&!ex.getState?.()?.destroyed){try{ex.sync?.(gE())}catch{}return{ok:!0,reused:!0,codeHash:tH}}cD();sv(DK+'CodeHash',tH);__RT__;const m=gD();if(m&&typeof m==='object'){m.__prismCodeHash=tH;sv(DK,m);try{m.sync?.(gE())}catch{}}return{ok:!0,status:'mounted',codeHash:tH}};
if((needDomMarkerOnReady||!d.documentElement)&&d.addEventListener){d.addEventListener('DOMContentLoaded',()=>{if(isStale())return;try{mR()}catch{}},{once:!0});return{ok:!0,status:'deferred',codeHash:tH}}return mR()}catch(e){return __ERR_BND__(e)}`,
    { allowMemberProps: true }
  ).replace(/__ERR_BND__\(([^)]+)\)/, (_, v) => `{ok:!1,status: 'error', channel: 'prismDock',error:String(${v}?.message||${v}).slice(0,300),stack:String(${v}?.stack||'').slice(0,600)}`) +
  '})()'
);

function resolveBundleRootDir(baseDir, sentinelRel, strictRoot) {
  let dir = typeof baseDir === 'string' && baseDir.trim() ? path.resolve(baseDir.trim()) : DEFAULT_ROOT_DIR;
  let sentinel = path.join(dir, ...sentinelRel.split('/'));
  if (!fs.existsSync(sentinel) && !strictRoot && dir !== DEFAULT_ROOT_DIR) {
    dir = DEFAULT_ROOT_DIR;
    sentinel = path.join(dir, ...sentinelRel.split('/'));
  }
  return fs.existsSync(sentinel) ? dir : '';
}

function buildAuxDockBundle(spec, opts = null) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const baseDir = resolveBundleRootDir(o.rootDir, spec.sentinelRel, o.strictRoot);
  if (!baseDir) return '';
  const files = spec.files.map((f) => ({ ...f, fullPath: path.join(baseDir, ...f.rel.split('/')) }));
  const sig = files.map((f) => (!f.optional || fs.existsSync(f.fullPath) ? getFileSig(f.fullPath) : '0')).join('|');
  const cached = !o.noCache ? spec.cache.get(baseDir) : null;
  if (cached && cached.sig === sig && cached.expr) return cached.expr;

  const parts = [];
  for (const f of files) {
    if (f.optional && !fs.existsSync(f.fullPath)) continue;
    const raw = fs.readFileSync(f.fullPath, 'utf8');
    if (f.raw) parts.push(raw.trim());
    else parts.push(minifySingleSource(f.glsl ? minifyEmbeddedGlslTemplates(raw) : raw, { allowMemberProps: false }));
  }
  const payload = parts.filter(Boolean).join(';\n');
  if (!payload) return '';
  const codeHash = computeHash(payload);
  const hashJson = serializeJsonForEval(codeHash);
  const expr = `(() => {
  try {
    const targetHash = ${hashJson};
    const existing = (typeof window !== 'undefined' && window && window.${spec.globalKey}) || globalThis.${spec.globalKey};
    const prevHash = (typeof window !== 'undefined' && window && window.${spec.hashKey}) || globalThis.${spec.hashKey};
    if (existing && typeof existing.${spec.readyMethod} === 'function' && prevHash === targetHash) {
      return { ok: true, injected: false, reused: true, ${spec.readyProp}: true, codeHash: targetHash };
    }
    ;${payload};
    ${spec.postAlias ? `globalThis.${spec.globalKey} = globalThis.${spec.postAlias};if (typeof window !== 'undefined' && window) window.${spec.globalKey} = window.${spec.postAlias};` : ''}
    globalThis.${spec.hashKey} = targetHash;
    if (typeof window !== 'undefined' && window) window.${spec.hashKey} = targetHash;
    const ready = Boolean(((typeof window !== 'undefined' && window && window.${spec.globalKey}) || globalThis.${spec.globalKey})?.${spec.readyMethod});
    return { ok: ready, injected: true, reused: false, ${spec.readyProp}: ready, codeHash: targetHash };
  } catch (err) {
    return { ok: false, injected: false, ${spec.readyProp}: false, reason: '${spec.errReason}', error: String(err && err.message || err).slice(0, 240) };
  }
})()`;
  spec.cache.set(baseDir, { sig, codeHash, expr });
  return expr;
}

// 星辰像素酒馆按需舞台包独立编译（禁止合入 Ch20 buildPrismDockExpression，保持关闭态 0 B）
function buildMascotStageBundleExpression(opts = null) {
  return buildAuxDockBundle({
    sentinelRel: 'vendor/clawd-mascot/octopath-stage-webgl.js',
    cache: MASCOT_STAGE_BUNDLE_CACHE,
    globalKey: '__agStarTavernStage',
    hashKey: '__agStarTavernStageHash',
    postAlias: '__agStarTavernStageWebGL',
    readyMethod: 'createStage',
    readyProp: 'hasStageEngine',
    errReason: 'stage_bundle_error',
    files: [
      { rel: 'vendor/clawd-mascot/tavern-atlas-data.js', optional: true, raw: true },
      { rel: 'vendor/clawd-mascot/octopath-stage-webgl.js', glsl: true },
      { rel: 'vendor/prism-dock/dock-mascot-stage.js', optional: true },
    ],
  }, opts);
}

// Wallpaper Engine 场景属性编辑器与 DLC 横幅按需包（不合入 Ch20，未启用/未点击 Scene 时 0 B 占用）
function buildWePropsBundleExpression(opts = null) {
  return buildAuxDockBundle({
    sentinelRel: 'vendor/prism-dock/dock-we-props.js',
    cache: WE_PROPS_BUNDLE_CACHE,
    globalKey: '__agPrismDockWeProps',
    hashKey: '__agPrismDockWePropsHash',
    readyMethod: 'mountSceneSlot',
    readyProp: 'hasWeProps',
    errReason: 'we_props_bundle_error',
    files: [
      { rel: 'vendor/prism-dock/dock-we-props-parser.js', optional: true },
      { rel: 'vendor/prism-dock/dock-we-props.js' },
    ],
  }, opts);
}

// 壁纸工坊双区画廊与 DLC 引导按需包（不合入 Ch20，未打开壁纸画廊时 0 B 占用）
function buildWpGalleryBundleExpression(opts = null) {
  return buildAuxDockBundle({
    sentinelRel: 'vendor/prism-dock/dock-wp-gallery.js',
    cache: WP_GALLERY_BUNDLE_CACHE,
    globalKey: '__agPrismDockWpGallery',
    hashKey: '__agPrismDockWpGalleryHash',
    readyMethod: 'renderGallery',
    readyProp: 'hasWpGallery',
    errReason: 'wp_gallery_bundle_error',
    files: [
      { rel: 'vendor/prism-dock/dock-wp-gallery-filter.js', optional: true },
      { rel: 'vendor/prism-dock/dock-wp-gallery.js' },
    ],
  }, opts);
}

const PRISM_DOCK_CSS_FILES = Object.freeze([
  'vendor/prism-dock/dock-tokens.css',
  'vendor/prism-dock/dock-layout.css',
  'vendor/prism-dock/dock-components.css',
]);

const PRISM_DOCK_JS_FILES = Object.freeze([
  'vendor/prism-dock/dock-i18n-cjk.js',
  'vendor/prism-dock/dock-i18n-latin.js',
  'vendor/prism-dock/dock-i18n-v2-cjk.js',
  'vendor/prism-dock/dock-i18n-v2-latin.js',
  'vendor/prism-dock/dock-bridges.js',
  'vendor/prism-dock/dock-store.js',
  'vendor/prism-dock/dock-ui-kit.js',
  'vendor/prism-dock/dock-tab-appearance.js',
  'vendor/prism-dock/dock-tab-wallpaper-optics.js',
  'vendor/prism-dock/dock-tab-wallpaper.js',
  'vendor/prism-dock/dock-tab-workspace.js',
  'vendor/prism-dock/dock-tab-mascot.js',
  'vendor/prism-dock/dock-tab-ai-profiles.js',
  'vendor/prism-dock/dock-tab-ai.js',
  'vendor/prism-dock/dock-tab-system-modules.js',
  'vendor/prism-dock/dock-tab-system-about.js',
  'vendor/prism-dock/dock-tab-system.js',
  'src/runtime/theme-toggle.js',
  'vendor/prism-dock/dock-host-trigger.js',
  'vendor/prism-dock/dock-shell.js',
]);

const I18N_REL_SET = new Set([
  'vendor/prism-dock/dock-i18n-cjk.js',
  'vendor/prism-dock/dock-i18n-latin.js',
  'vendor/prism-dock/dock-i18n-v2-cjk.js',
  'vendor/prism-dock/dock-i18n-v2-latin.js',
]);

function packI18nTextExpr(text) {
  return packDeflateBase91Expr(text, { lzThreshold: 5600, minSavingsBytes: 64 });
}

const TPL_SAFE_PREV = new Set(['(', '[', ',', '=', ':', '?', 'return', '=>', '??', '||', '&&']);
const TPL_SAFE_NEXT = new Set([')', ']', ',', ';', '}', ':']);
const isSimpleTplExpr = (ets) => {
  const sig = ets.filter((t) => t.type !== 'ws' && t.type !== 'nl');
  if (!sig.length || sig[0].type !== 'id' || JS_KEYWORDS.has(sig[0].val) || sig.length % 2 === 0) return false;
  for (let i = 1; i < sig.length; i++) if (i % 2 ? (sig[i].val !== '.' && sig[i].val !== '?.') : sig[i].type !== 'id') return false;
  return true;
};
function splitSimpleTemplates(tokens) {
  const out = [];
  let lastSig = null;
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type === 'ws' || tk.type === 'nl') { out.push(tk); continue; }
    if (tk.type === 'lit' && tk.val === '`' && i + 1 < tokens.length && tokens[i + 1].type === 'lit' && tokens[i + 1].val.endsWith('${')) {
      const canTag = lastSig && (lastSig.type === 'id' || ')]}\'"`'.includes(lastSig.val[lastSig.val.length - 1]));
      if (!canTag || (JS_KEYWORDS.has(lastSig.val) && lastSig.val !== 'this' && lastSig.val !== 'super')) {
        const segs = [], exprs = [];
        let j = i + 1, ok = true, closed = false;
        while (j < tokens.length && ok) {
          const cur = tokens[j];
          if (cur.type !== 'lit') { ok = false; break; }
          if (cur.val.endsWith('`')) {
            const dec = decodeSimpleTemplateBody(cur.val.slice(0, -1));
            if (dec === null || hasLoneUtf16Surrogate(dec)) ok = false;
            else { segs.push(dec); closed = true; j++; }
            break;
          }
          if (!cur.val.endsWith('${')) { ok = false; break; }
          const dec = decodeSimpleTemplateBody(cur.val.slice(0, -2));
          if (dec === null || hasLoneUtf16Surrogate(dec)) { ok = false; break; }
          segs.push(dec); j++;
          let depth = 1; const et = [];
          while (j < tokens.length && depth > 0) {
            const e = tokens[j];
            if (e.type === 'lit' && e.val === '`') { ok = false; break; }
            if ((e.type === 'lit' && e.val.endsWith('${')) || (e.type === 'punc' && e.val === '{')) depth++;
            else if (e.type === 'punc' && e.val === '}' && --depth === 0) { j++; break; }
            et.push(e); j++;
          }
          if (!ok || depth !== 0 || !et.length) { ok = false; break; }
          exprs.push(et);
        }
        if (ok && closed && exprs.length && segs.some((s) => Buffer.byteLength(s, 'utf8') >= 4)) {
          let nextSig = null;
          for (let k = j; k < tokens.length; k++) if (tokens[k].type !== 'ws' && tokens[k].type !== 'nl') { nextSig = tokens[k]; break; }
          const wrap = !(lastSig && TPL_SAFE_PREV.has(lastSig.val) && nextSig && TPL_SAFE_NEXT.has(nextSig.val));
          const repl = wrap ? [{ type: 'punc', val: '(' }] : [];
          let hasT = false, strOn = false;
          for (let k = 0; k < segs.length; k++) {
            if (segs[k]) {
              if (hasT) repl.push({ type: 'punc', val: '+' });
              repl.push({ type: 'lit', val: JSON.stringify(segs[k]).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029') });
              hasT = strOn = true;
            }
            if (k < exprs.length) {
              if (!strOn && !hasT && !segs[k + 1]) { repl.push({ type: 'lit', val: '""' }); hasT = strOn = true; }
              if (hasT) repl.push({ type: 'punc', val: '+' });
              const simple = isSimpleTplExpr(exprs[k]);
              if (!simple) repl.push({ type: 'punc', val: '(' });
              repl.push(...exprs[k]);
              if (!simple) repl.push({ type: 'punc', val: ')' });
              hasT = true;
            }
          }
          if (wrap) repl.push({ type: 'punc', val: ')' });
          out.push(...repl); lastSig = repl[repl.length - 1]; i = j - 1; continue;
        }
      }
    }
    out.push(tk); lastSig = tk;
  }
  return out;
}

// 在隔离沙箱中读取词典包并提取可扁平化的纯文本或回退表达式
function extractCompactI18nData(i18nEntries) {
  if (!i18nEntries.length) return { flat: '', fallback: '' };
  try {
    const sandbox = { globalThis: null, window: null };
    sandbox.globalThis = sandbox;
    sandbox.window = sandbox;
    for (const entry of i18nEntries) {
      vm.runInNewContext(fs.readFileSync(entry.fullPath, 'utf8'), sandbox, { filename: entry.rel, timeout: 2000 });
    }
    const packs = sandbox.__agPrismDockI18n && sandbox.__agPrismDockI18n.packs;
    const langs = packs && typeof packs === 'object' ? Object.keys(packs) : [];
    if (langs.length > 0) {
      const keys = Object.keys(packs.en || packs[langs[0]] || {});
      if (keys.length > 0) {
        const rows = {};
        for (const lang of langs) {
          const p = packs[lang] || {};
          rows[lang] = keys.map((k) => (typeof p[k] === 'string' ? p[k] : ''));
        }
        const canFlat = !keys.some((k) => /[|\n]/.test(k)) && langs.every((l) => rows[l].every((v) => !/[|\n]/.test(v)));
        if (canFlat) {
          const idxOrder = keys.map((k, i) => [k, i]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]);
          const sortedKeys = idxOrder.map((i) => keys[i]);
          const flat = [sortedKeys.join('|'), ...langs.map((l) => [l, ...idxOrder.map((i) => rows[l][i])].join('|'))].join('\n');
          return { flat, fallback: '' };
        }
        const json = serializeJsonForEval({ k: keys, r: rows });
        const packed = packI18nTextExpr(json);
        return {
          flat: '',
          fallback: '(()=>{const d=JSON.parse(__PACKED__),g=typeof globalThis!=="undefined"?globalThis:window,r=g.__agPrismDockI18n=g.__agPrismDockI18n||{packs:{}};if(!r.packs||typeof r.packs!=="object")r.packs={};for(const l of Object.keys(d.r)){const p={},v=d.r[l];for(let i=0;i<d.k.length;i++)p[d.k[i]]=v[i]||"";r.packs[l]=p}typeof window!=="undefined"&&window!==g&&(window.__agPrismDockI18n=r)})()'.replace('__PACKED__', () => packed),
        };
      }
    }
  } catch {}
  return {
    flat: '',
    fallback: i18nEntries
      .map((e) => minifySingleSource(fs.readFileSync(e.fullPath, 'utf8'), { allowMemberProps: false }))
      .filter(Boolean)
      .join(';\n'),
  };
}

function buildI18nUnpackCode(packedExprVar, packedExprInline, hasGW) {
  const srcExpr = packedExprVar || packedExprInline;
  const gwDecl = hasGW ? '' : ',g=typeof globalThis!="undefined"?globalThis:window,w=typeof window!="undefined"?window:g';
  return 'let l=__SRC__.split("\\n"),k=l[0].split("|")__GW__,r=g.__agPrismDockI18n||={packs:{}},P=r.packs;if(!P||typeof P!="object")P=r.packs={};for(let a=1,c,p,i;a<l.length;a++){for(c=l[a].split("|"),p={},i=0;i<k.length;i++)p[k[i]]=c[i+1]||"";P[c[0]]=p}w!=g&&(w.__agPrismDockI18n=r)'
    .replace('__SRC__', () => srcExpr).replace('__GW__', () => gwDecl);
}

function compileFallbackI18nPart(i18nEntries, i18nData) {
  if (i18nData.flat) {
    const packed = packI18nTextExpr(i18nData.flat);
    return '(()=>{__UNPACK__})()'.replace('__UNPACK__', () => buildI18nUnpackCode(null, packed));
  }
  if (i18nData.fallback) return i18nData.fallback;
  return i18nEntries
    .map((e) => minifySingleSource(fs.readFileSync(e.fullPath, 'utf8'), { allowMemberProps: false }))
    .filter(Boolean)
    .join(';\n');
}

const ONE_CHAR_CANDIDATES = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ$'.split('');

function collectFreeOneCharIds(moduleTokenLists) {
  const used = new Set();
  for (let m = 0; m < moduleTokenLists.length; m++) {
    const tks = moduleTokenLists[m];
    let prev = null;
    for (let i = 0; i < tks.length; i++) {
      const t = tks[i];
      if (t.type === 'ws' || t.type === 'nl') continue;
      if (t.type === 'id' && t.val.length === 1 && (!prev || (prev.val !== '.' && prev.val !== '?.'))) {
        used.add(t.val);
      }
      prev = t;
    }
  }
  return ONE_CHAR_CANDIDATES.filter((ch) => !used.has(ch));
}

function manglePerModuleSafe(tokens, reservedOneChar) {
  if (!reservedOneChar || !reservedOneChar.length) return mangleSafeLocals(tokens);
  const prefix = [];
  for (let i = 0; i < reservedOneChar.length; i++) {
    if (i > 0) prefix.push({ type: 'punc', val: ',' });
    prefix.push({ type: 'id', val: reservedOneChar[i] });
  }
  prefix.push({ type: 'punc', val: ';' });
  const mangled = mangleSafeLocals([...prefix, ...tokens]);
  let cut = 0;
  while (cut < mangled.length && mangled[cut].val !== ';') cut++;
  return cut < mangled.length ? mangled.slice(cut + 1) : mangled;
}

// 核心运行时纯数据池 + CSS + 9 语词典联合 Deflate/BasE91 静态打包（0 eval / 0 new Function）
function compileMergedDockCore(combined, i18nFlat = '', minCss = '') {
  try {
    const tokens = tokenizeJs(combined);
    const usedVals = new Set();
    const prevSig = new Array(tokens.length).fill(null);
    const nextSig = new Array(tokens.length).fill(null);
    const prevSigIdx = new Array(tokens.length).fill(-1);
    let last = null;
    let lastIdx = -1;
    for (let i = 0; i < tokens.length; i++) {
      prevSig[i] = last;
      prevSigIdx[i] = lastIdx;
      if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') {
        last = tokens[i];
        lastIdx = i;
        usedVals.add(tokens[i].val);
      }
    }
    last = null;
    for (let i = tokens.length - 1; i >= 0; i--) {
      nextSig[i] = last;
      if (tokens[i].type !== 'ws' && tokens[i].type !== 'nl') last = tokens[i];
    }

    const occurrences = scanModulePoolCandidates(tokens, true);
    const seenOccStart = new Set();
    for (const list of occurrences.values()) for (const o of list) seenOccStart.add(o.startIdx);
    let wVar = null;
    let dVar = null;
    for (let i = 2; i < tokens.length; i++) {
      if (tokens[i].type === 'id' && tokens[i].val === 'typeof' && prevSig[i]?.val === '=') {
        let eq = i - 1;
        while (eq > 0 && tokens[eq] !== prevSig[i]) eq--;
        const vName = prevSig[eq]?.val;
        if (vName && nextSig[i]?.val === 'window') wVar = vName;
        if (vName && nextSig[i]?.val === 'document') { dVar = vName; break; }
      }
    }
    const nAlias = !usedVals.has('N') ? 'N' : (!usedVals.has('_N') ? '_N' : '');
    const eAlias = !usedVals.has('$') ? '$' : '';
    const uAlias = !usedVals.has('_U') ? '_U' : '';
    const gAlias = !usedVals.has('_G') ? '_G' : '';
    const nIdxs = [];
    const eIdxs = [];
    const uIdxs = [];
    const gIdxs = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const p = prevSig[i];
      const nx = nextSig[i];
      if (
        t.type === 'id' &&
        (t.val === 'window' || t.val === 'document') &&
        (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'typeof' && p.val !== 'let' && p.val !== 'const' && p.val !== 'var' && p.val !== 'function' && p.val !== 'class' && p.val !== '{' && p.val !== ',')) &&
        (!nx || (nx.val !== ':' && nx.val !== '=' && nx.val !== '=>'))
      ) {
        const rep = t.val === 'window' ? wVar : dVar;
        if (rep && nx && (nx.val === '.' || nx.val === '?.')) t.val = rep;
      }
      if (nAlias && t.type === 'id' && t.val === 'null' && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== '{' && p.val !== ',')) && (!nx || nx.val !== ':')) {
        nIdxs.push(i);
      } else if (uAlias && t.type === 'id' && t.val === 'void' && nx?.type === 'lit' && nx.val === '0' && (!p || (p.val !== '.' && p.val !== '?.' && p.val !== '{' && p.val !== ','))) {
        let z = i + 1;
        while (z < tokens.length && (tokens[z].type === 'ws' || tokens[z].type === 'nl')) z++;
        if (tokens[z] === nx) uIdxs.push([i, z]);
      } else if (
        gAlias &&
        t.type === 'id' &&
        t.val === 'globalThis' &&
        (!p || (p.val !== '.' && p.val !== '?.' && p.val !== 'typeof' && p.val !== 'let' && p.val !== 'const' && p.val !== 'var' && p.val !== 'function' && p.val !== 'class' && p.val !== '{' && p.val !== ',')) &&
        (!nx || (nx.val !== ':' && nx.val !== '=' && nx.val !== '=>'))
      ) {
        gIdxs.push(i);
      } else if (t.type === 'id' && t.val.startsWith('__ag') && t.val.length >= 8 && p && (p.val === '.' || p.val === '?.')) {
        let dotIdx = i - 1;
        while (dotIdx >= 0 && (tokens[dotIdx].type === 'ws' || tokens[dotIdx].type === 'nl')) dotIdx--;
        if (dotIdx >= 0 && tokens[dotIdx] === p && !seenOccStart.has(p.val === '.' ? dotIdx : i)) {
          if (!occurrences.has(t.val)) occurrences.set(t.val, []);
          const sIdx = p.val === '.' ? dotIdx : i;
          occurrences.get(t.val).push({ kind: p.val === '.' ? 'dotProp' : 'optProp', startIdx: sIdx, endIdx: i, origBytes: (p.val === '.' ? 1 : 0) + t.val.length });
          seenOccStart.add(sIdx);
        }
      } else if (
        t.type === 'id' &&
        t.val.length >= 5 &&
        t.val !== '__proto__' &&
        !JS_KEYWORDS.has(t.val) &&
        nx?.val === ':' &&
        p &&
        (p.val === ',' || (p.val === '{' && prevSigIdx[i] >= 0 && prevSig[prevSigIdx[i]] && !BLOCK_PREV_TOKENS.has(prevSig[prevSigIdx[i]].val))) &&
        !seenOccStart.has(i)
      ) {
        if (!occurrences.has(t.val)) occurrences.set(t.val, []);
        occurrences.get(t.val).push({ kind: 'optProp', startIdx: i, endIdx: i, origBytes: t.val.length });
        seenOccStart.add(i);
      }
      if (t.type !== 'lit' || (t.val[0] !== "'" && t.val[0] !== '"')) continue;
      const isObjOrCaseKey = nx?.val === ':' && p?.val !== '?';
      const isUnsafeStrPos =
        isObjOrCaseKey ||
        nx?.val === '(' ||
        (p && (p.val === 'import' || p.val === 'from' || p.val === 'get' || p.val === 'set' || p.val === 'async' || p.val === 'case')) ||
        (nx && (nx.val === '=' || nx.val === ';') && p && (p.val === '{' || p.val === ';' || p.val === '}' || p.val === 'static'));
      if (eAlias && (t.val === "''" || t.val === '""') && !isUnsafeStrPos) {
        eIdxs.push(i);
        continue;
      }
      if (isObjOrCaseKey && p && (p.val === '{' || p.val === ',') && !seenOccStart.has(i)) {
        const s = decodeSimpleJsString(t.val);
        if (s && s !== '__proto__' && !s.includes('\x7f') && Buffer.byteLength(s, 'utf8') >= 5) {
          if (!occurrences.has(s)) occurrences.set(s, []);
          occurrences.get(s).push({ kind: 'optProp', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
          seenOccStart.add(i);
        }
        continue;
      }
      if (p?.val === '?' && nx?.val === ':' && !seenOccStart.has(i)) {
        const s = decodeSimpleJsString(t.val);
        if (s && !s.includes('\x7f') && Buffer.byteLength(s, 'utf8') >= 1) {
          if (!occurrences.has(s)) occurrences.set(s, []);
          occurrences.get(s).push({ kind: 'str', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
          seenOccStart.add(i);
        }
      } else if (!isUnsafeStrPos && !seenOccStart.has(i)) {
        const s = decodeSimpleJsString(t.val);
        if (s && !s.includes('\x7f')) {
          const vb = Buffer.byteLength(s, 'utf8');
          if (vb === 1 || vb === 2) {
            if (!occurrences.has(s)) occurrences.set(s, []);
            occurrences.get(s).push({ kind: 'str', startIdx: i, endIdx: i, origBytes: Buffer.byteLength(t.val, 'utf8') });
            seenOccStart.add(i);
          }
        }
      }
    }
    const nUsed = nIdxs.length;
    const eUsed = eIdxs.length;
    const uUsed = uIdxs.length;
    const gUsed = gIdxs.length;
    if (nUsed > 2) for (const idx of nIdxs) tokens[idx].val = nAlias;
    if (eUsed > 6) for (const idx of eIdxs) { tokens[idx].type = 'id'; tokens[idx].val = eAlias; }
    if (uUsed > 2) for (const [idx, z] of uIdxs) { tokens[idx].val = uAlias; tokens[z].val = ''; tokens[z].type = 'ws'; }
    if (gUsed > 2) for (const idx of gIdxs) tokens[idx].val = gAlias;
    const selected = [];
    for (const [strVal, rawList] of occurrences.entries()) {
      const list = rawList.filter((x) => (x.kind === 'str' ? x.origBytes > 2 : x.origBytes > 4));
      if (!list.length) continue;
      const valBytes = Buffer.byteLength(strVal, 'utf8');
      const strList = list.filter((x) => x.kind === 'str');
      const propList = list.filter((x) => x.kind !== 'str');
      const bodySave = strList.reduce((s, x) => s + x.origBytes - 2, 0) + propList.reduce((s, x) => s + x.origBytes - 4, 0);
      const headerCost = 3 + 0.52 * (valBytes + 1);
      if (bodySave > headerCost) {
        selected.push({ strVal, list, totalOrig: bodySave - headerCost });
      }
    }
    if (selected.length > 0) {
      selected.sort((a, b) => b.list.length - a.list.length || b.totalOrig - a.totalOrig);
      const aliasParts = [];
      if (nUsed > 2) aliasParts.push(`${nAlias}=null`);
      if (eUsed > 6) aliasParts.push(`${eAlias}=""`);
      if (uUsed > 2) aliasParts.push(`${uAlias}=void 0`);
      if (gUsed > 2) aliasParts.push(`${gAlias}=globalThis`);
      let mergedI18n = false;
      let mergedCss = false;
      const packed = applyModulePoolReplacements(tokens, selected, (activeItems, bodyCode) => {
        const sortedItems = [...activeItems].sort((a, b) => (a.strVal < b.strVal ? -1 : a.strVal > b.strVal ? 1 : 0));
        const varNames = sortedItems.map((x) => x.varName);
        const joined = sortedItems.map((x) => x.strVal).join('\x7f');
        const poolTail =
          aliasParts.length > 0
            ? bodyCode.startsWith('let ')
              ? `,${aliasParts.join(',')},${bodyCode.slice(4)}`
              : `,${aliasParts.join(',')};${bodyCode}`
            : bodyCode.startsWith('let ')
              ? `,${bodyCode.slice(4)}`
              : `;${bodyCode}`;
        if (minCss && i18nFlat && !minCss.includes('\x02') && !i18nFlat.includes('\x02') && !joined.includes('\x02')) {
          mergedCss = true;
          mergedI18n = true;
          const allExpr = packI18nTextExpr(`${minCss}\x02${joined}\x02${i18nFlat}`);
          return '(()=>{let g=globalThis,w=typeof window!="undefined"?window:g,__p=__ALL__.split("\\x02");try{g.__agPrismDockCssText=w.__agPrismDockCssText=__p[0]}catch{}__UNPACK__;let[__VARS__]=__p[1].split("\\x7f")__TAIL__})()'
            .replace('__ALL__', () => allExpr).replace('__UNPACK__', () => buildI18nUnpackCode('__p[2]', null, true)).replace('__VARS__', () => varNames.join(',')).replace('__TAIL__', () => poolTail);
        }
        if (i18nFlat && !i18nFlat.includes('\x02') && !joined.includes('\x02')) {
          mergedI18n = true;
          const bothExpr = packI18nTextExpr(`${joined}\x02${i18nFlat}`);
          return '(()=>{let g=globalThis,w=typeof window!="undefined"?window:g,__p=__BOTH__.split("\\x02");__UNPACK__;let[__VARS__]=__p[0].split("\\x7f")__TAIL__})()'
            .replace('__BOTH__', () => bothExpr).replace('__UNPACK__', () => buildI18nUnpackCode('__p[1]', null, true)).replace('__VARS__', () => varNames.join(',')).replace('__TAIL__', () => poolTail);
        }
        const poolExpr = packI18nTextExpr(joined);
        return `{let[${varNames.join(',')}]=${poolExpr}.split("\\x7f")${poolTail}}`;
      });
      if (packed) {
        new vm.Script(packed, { filename: 'prism-dock-core-bundle.js' });
        return { code: packed, mergedI18n, mergedCss };
      }
    }
  } catch {}
  return { code: minifySingleSource(combined), mergedI18n: false, mergedCss: false };
}

function collectExistingEntries(rootDir, relList, sigParts) {
  const entries = [];
  for (const rel of relList) {
    const fullPath = path.join(rootDir, ...rel.split('/'));
    if (fs.existsSync(fullPath)) {
      entries.push({ rel, fullPath });
      sigParts.push(`${rel}:${getFileSig(fullPath)}`);
    } else {
      sigParts.push(`${rel}:none`);
    }
  }
  return entries;
}

function createPrismDockChannelBuilders({ rootDir, readConfig, detectSystemUiLocale, bundleCache }) {
  function resolveCfg(config) {
    if (config && typeof config === 'object') return reconcileConfigAliases(config);
    return typeof readConfig === 'function' ? readConfig() : {};
  }

  function shouldEnablePrismDock(config = null) {
    const cfg = resolveCfg(config);
    return cfg?.prismDock !== 'off' && cfg?.prismDock !== false;
  }

  function readCompiledPrismDockAssets(opts = null, _locale = 'en') {
    const shellAbs = path.join(rootDir, 'vendor', 'prism-dock', 'dock-shell.js');
    if (!fs.existsSync(shellAbs)) {
      return { sig: '', minCss: '', minRuntime: '', codeHash: '' };
    }
    const sigParts = [];
    const cssEntries = collectExistingEntries(rootDir, PRISM_DOCK_CSS_FILES, sigParts);
    const jsEntries = collectExistingEntries(rootDir, PRISM_DOCK_JS_FILES, sigParts);

    // 全量 9 语种压缩后总包稳定 <= 225 KB，直接内置全部 9 语种以支持零重注即时切换语言
    const localeTag = 'all-9loc';
    const sig = `${localeTag}|${sigParts.join('|')}`;
    const cachePath = resolveBundleCachePathOption(opts);
    const hasCache = Boolean(bundleCache && typeof bundleCache.getChannelMemCache === 'function' && typeof bundleCache.resolveChannelAssetsWithDiskCache === 'function');
    const curMem = hasCache ? bundleCache.getChannelMemCache('prismDock') : null;
    if (!cachePath && curMem && curMem.sig === sig && curMem.codeHash) return curMem;

    const fileEntries = [...cssEntries, ...jsEntries];
    const compileFn = () => {
      const rawCss = cssEntries.map((e) => fs.readFileSync(e.fullPath, 'utf8')).join('\n');
      const minCss = rawCss ? minifyCss(rawCss) : '';
      const i18nEntries = jsEntries.filter((e) => I18N_REL_SET.has(e.rel));
      const runtimeEntries = jsEntries.filter((e) => !I18N_REL_SET.has(e.rel));
      const parts = [];
      const i18nData = extractCompactI18nData(i18nEntries);
      if (runtimeEntries.length > 0) {
        const hasI18n = i18nEntries.length > 0;
        const hasHostTrig = runtimeEntries.some((e) => e.rel === 'vendor/prism-dock/dock-host-trigger.js');
        const hasBridges = runtimeEntries.some((e) => e.rel === 'vendor/prism-dock/dock-bridges.js');
        const hasStore = runtimeEntries.some((e) => e.rel === 'vendor/prism-dock/dock-store.js');
        const canElideEntry = (rel) => {
          if (rel === 'vendor/prism-dock/dock-shell.js') return hasHostTrig && hasStore;
          if (rel === 'vendor/prism-dock/dock-bridges.js') return hasI18n;
          if (rel === 'vendor/prism-dock/dock-store.js') return hasBridges;
          if (rel === 'vendor/prism-dock/dock-ui-kit.js') return hasBridges && hasStore;
          return true;
        };
        const moduleTokenLists = runtimeEntries.map((e) => {
          let src = fs.readFileSync(e.fullPath, 'utf8');
          if (canElideEntry(e.rel)) {
            src = src.replace(/\/\* CH20_ELIDE_START \*\/[\s\S]*?\/\* CH20_ELIDE_END \*\//g, '0');
          }
          src = src
            .replace(/'use strict';/g, '')
            .replace(/\bif\s*\(\s*typeof\s+module\s*===\s*'object'\s*(?:&&\s*module\s*)?&&\s*module\.exports\s*\)\s*module\.exports\s*=\s*[^;]+;/g, '')
            .replace(/\bif\s*\(\s*typeof\s+globalThis\s*!==\s*'undefined'\s*&&\s*globalThis\s*&&\s*globalThis\s*!==\s*[A-Za-z_$][\w$]*\s*\)\s*globalThis\.[A-Za-z_$][\w$]*\s*=\s*[^;]+;/g, '')
            .replace(/\bif\s*\(\s*typeof\s+window\s*!==\s*'undefined'\s*&&\s*(?:window\s*&&\s*)?window\s*!==\s*[A-Za-z_$][\w$]*\s*\)\s*\{\s*window\.__ag[^{}]*(?:\{\s*\}[^{}]*)?\}/g, '')
            .replace(/\bif\s*\(\s*typeof\s+window\s*!==\s*'undefined'\s*&&\s*(?:window\s*&&\s*)?window\s*!==\s*[A-Za-z_$][\w$]*\s*\)\s*window\.__ag[A-Za-z_$][\w$]*\s*=\s*[^;]+;/g, '')
            .replace(/typeof\s+globalThis\s*!==\s*'undefined'\s*\?\s*globalThis\s*:\s*\(\s*typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\s*:\s*(?:this|null|\{\})\s*\)/g, 'globalThis')
            .replace(/typeof\s+globalThis\s*!==\s*'undefined'\s*\?\s*globalThis\s*:\s*typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\s*:\s*(?:this|null|\{\})/g, 'globalThis')
            .replace(/typeof\s+globalThis\s*!==\s*'undefined'\s*\?\s*globalThis\s*:\s*window\b/g, 'globalThis')
            .replace(/typeof\s+globalThis\s*!==\s*'undefined'\s*\?\s*globalThis\.([A-Za-z_$][\w$]*)\s*:\s*null\b/g, 'globalThis.$1')
            .replace(/typeof\s+globalThis\s*!==\s*'undefined'\s*\?\s*globalThis\[([^\]]+)\]\s*:\s*(?:\(\s*typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\[\1\]\s*:\s*null\s*\)|null\b)/g, 'globalThis[$1]')
            .replace(/typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\.([A-Za-z_$][\w$]*)\s*:\s*null\b/g, '__W?.$1')
            .replace(/typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\[([^\]]+)\]\s*:\s*null\b/g, '__W?.[$1]')
            .replace(/typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\s*:\s*null\b/g, '__W')
            .replace(/typeof\s+window\s*!==\s*'undefined'\s*\?\s*window\s*:\s*globalThis\b/g, '(__W||globalThis)')
            .replace(/typeof\s+window\s*!==\s*'undefined'\s*&&\s*window\s*&&\s*window\s*!==\s*([A-Za-z_$][\w$]*)/g, '__W&&__W!==$1')
            .replace(/typeof\s+document\s*!==\s*'undefined'\s*\?\s*document\s*:\s*null\b/g, '__D');
          return splitSimpleTemplates(tokenizeJs(src));
        });
        const freeOneCharIds = collectFreeOneCharIds(moduleTokenLists);
        const combinedBody = moduleTokenLists.map((tks) => serializeTokens(manglePerModuleSafe(tks, freeOneCharIds))).join(';\n');
        const combined = `(()=>{'use strict';let __W=typeof window!=='undefined'?window:null,__D=typeof document!=='undefined'?document:null;\n${combinedBody};\nif(__W&&__W!==globalThis){for(let _k of Object.keys(globalThis))if(_k.startsWith('__ag'))try{__W[_k]=globalThis[_k]}catch{}}\n})();`;
        const compiledCore = compileMergedDockCore(combined, i18nData.flat, minCss);
        if (minCss && !compiledCore.mergedCss) {
          const cssExpr = packCssJsExpr(minCss, { flatten: false });
          parts.push(`(()=>{const c=${cssExpr},g=globalThis,w=typeof window!=='undefined'?window:g;try{g.__agPrismDockCssText=c;w.__agPrismDockCssText=c}catch{}})()`);
        }
        if (!compiledCore.mergedI18n) {
          const i18nChunk = compileFallbackI18nPart(i18nEntries, i18nData);
          if (i18nChunk) parts.push(i18nChunk);
        }
        if (compiledCore.code) parts.push(compiledCore.code);
      } else {
        if (minCss) {
          const cssExpr = packCssJsExpr(minCss, { flatten: false });
          parts.push(`(()=>{const c=${cssExpr},g=globalThis,w=typeof window!=='undefined'?window:g;try{g.__agPrismDockCssText=c;w.__agPrismDockCssText=c}catch{}})()`);
        }
        const i18nChunk = compileFallbackI18nPart(i18nEntries, i18nData);
        if (i18nChunk) parts.push(i18nChunk);
      }
      const minRuntime = parts.join(';');
      const codeHash = minRuntime ? computeHash(minRuntime) : '';
      return { minCss, minRuntime, codeHash };
    };
    if (!hasCache) return { sig, ...compileFn() };
    return bundleCache.resolveChannelAssetsWithDiskCache({
      channelName: 'prismDock',
      sig,
      fileEntries,
      extraTag: localeTag,
      opts,
      compileFn,
      toCacheEntry: (assets, sourceHash) => ({
        sourceHash,
        codeHash: assets.codeHash,
        minRuntime: assets.minRuntime,
        payloadSha256: sha256Text(`${assets.codeHash}\0${assets.minRuntime}`),
        updatedAt: Date.now(),
      }),
      fromCacheEntry: (entry) => ({ minCss: '', minRuntime: entry.minRuntime, codeHash: entry.codeHash }),
    });
  }

  // 第二十通道独立注入（Ch20 Prism Dock 右侧棱镜控制坞）：关闭态 0 B 跳过，支持热重载复用与无损重建
  function buildPrismDockExpression(config = null, opts = null) {
    let resolvedCfg = config;
    let resolvedOpts = opts;
    if (
      !resolvedOpts &&
      config &&
      typeof config === 'object' &&
      ('cachePath' in config || 'noDiskCache' in config || 'deferCacheWrite' in config) &&
      !('prismDock' in config) &&
      !('language' in config) &&
      !('lang' in config)
    ) {
      resolvedOpts = config;
      resolvedCfg = null;
    }
    const cfg = resolveCfg(resolvedCfg);
    if (!shouldEnablePrismDock(cfg)) return '';

    const rawLang = cfg.language || cfg.lang || 'auto';
    const resolvedLocale =
      rawLang === 'auto' && typeof detectSystemUiLocale === 'function'
        ? String(detectSystemUiLocale() || 'en')
        : String(rawLang || 'en');
    const { minRuntime, codeHash } = readCompiledPrismDockAssets(resolvedOpts, resolvedLocale);
    if (!minRuntime || !codeHash) return '';

    const bootCfg = {};
    for (const [k, v] of Object.entries(cfg)) {
      if (v === undefined) continue;
      if (!ALWAYS_BOOT_CFG_KEYS.has(k) && Object.prototype.hasOwnProperty.call(DEFAULT_BOOT_CFG, k) && v === DEFAULT_BOOT_CFG[k]) continue;
      bootCfg[k] = v;
    }
    const bootCfgJson = serializeJsonForEval(bootCfg);
    const hashJson = serializeJsonForEval(codeHash);

    return tagChannelExpressionHash(
      DOCK_OUTER_BODY_MIN
        .replace('__BC__', () => bootCfgJson)
        .replace('__TH__', () => hashJson)
        .replace('__RT__', () => minRuntime),
      codeHash
    );
  }

  const buildMascotStageBundle = (opts = null) =>
    buildMascotStageBundleExpression({ rootDir, ...(opts && typeof opts === 'object' ? opts : {}) });
  const buildWePropsBundle = (opts = null) =>
    buildWePropsBundleExpression({ rootDir, ...(opts && typeof opts === 'object' ? opts : {}) });
  const buildWpGalleryBundle = (opts = null) =>
    buildWpGalleryBundleExpression({ rootDir, ...(opts && typeof opts === 'object' ? opts : {}) });

  return {
    shouldEnablePrismDock,
    readCompiledPrismDockAssets,
    buildPrismDockExpression,
    buildMascotStageBundleExpression: buildMascotStageBundle,
    buildWePropsBundleExpression: buildWePropsBundle,
    buildWpGalleryBundleExpression: buildWpGalleryBundle,
  };
}

module.exports = {
  PRISM_DOCK_CSS_FILES,
  PRISM_DOCK_JS_FILES,
  createPrismDockChannelBuilders,
  buildMascotStageBundleExpression,
  buildWePropsBundleExpression,
  buildWpGalleryBundleExpression,
};
