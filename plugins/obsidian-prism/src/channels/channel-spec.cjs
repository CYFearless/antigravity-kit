'use strict';

function resolvePeriodicPickerMode(cfg) {
  const raw = cfg && typeof cfg === 'object' ? cfg.periodicModelPicker : undefined;
  if (raw === 'off' || raw === false) return 'off';
  if (typeof raw === 'string') {
    const low = raw.trim().toLowerCase();
    if (low === 'off' || low === 'false') return 'off';
    if (low === 'keyboard3d' || low === '3d') return 'keyboard3d';
  }
  return 'standard';
}

function resolveChannelLocaleSig(cfg) {
  const raw = cfg && typeof cfg === 'object' ? (cfg.language !== undefined ? cfg.language : cfg.lang) : undefined;
  if (raw === undefined || raw === null) return '';
  const s = String(raw).trim();
  if (!s) return '';
  const lo = s.toLowerCase().replace(/_/g, '-');
  if (lo === 'auto') return '';
  if (lo === 'zh-tw' || lo === 'zh-hk' || lo === 'zh-mo' || lo === 'zh-hant' || lo.startsWith('zh-hant')) return 'zh-TW';
  if (lo === 'yue' || lo.startsWith('yue-') || lo === 'zh-yue' || lo.includes('cantonese') || lo.startsWith('zh')) return 'zh-CN';
  if (lo.startsWith('ja')) return 'ja';
  if (lo.startsWith('ko')) return 'ko';
  if (lo.startsWith('es')) return 'es';
  if (lo.startsWith('fr')) return 'fr';
  if (lo.startsWith('de')) return 'de';
  if (lo.startsWith('tr') || lo === 'turkish' || lo === 'türkçe') return 'tr';
  return 'en';
}

const cap = (id) => id.charAt(0).toUpperCase() + id.slice(1);

function makeStandardFields(id, overrides = {}) {
  const C = cap(id);
  return Object.freeze({
    exprField: `${id}Expr`, hashField: `${id}CodeHash`, hashSrcField: `_${id}HashSource`,
    scriptField: `${id}ScriptId`, mountedField: `${id}Mounted`, sigField: `last${C}Sig`,
    scriptSigField: `last${C}ScriptSig`, skippedField: null, bindingAddedField: null,
    probeHasField: `has${C}`, probeHashField: `${id}CodeHash`, cdpShouldFn: `shouldEnable${C}`,
    cdpBuildFn: `build${C}ChannelExpression`,
    cdpRemoveConst: `${id.replace(/([A-Z])/g, '_$1').toUpperCase()}_REMOVE_EXPRESSION`,
    ...overrides,
  });
}

function defineSpec(cfg) {
  const probeExpr = Array.isArray(cfg.probeLines) ? cfg.probeLines.join(',\n    ') : String(cfg.probeExpr || '');
  return Object.freeze({
    id: cfg.id, cacheKey: cfg.cacheKey || cfg.id, cacheFormat: cfg.cacheFormat || 'minRuntime',
    channel: cfg.channelNumber, channelNumber: cfg.channelNumber, order: cfg.order, tier: cfg.tier,
    injectMode: cfg.injectMode || 'main-page-persistent', precompileOnBoot: cfg.precompileOnBoot !== false,
    topLevelPack: Boolean(cfg.topLevelPack), staticRuntimePack: Boolean(cfg.staticRuntimePack), label: cfg.label,
    configKeys: Object.freeze(cfg.configKeys || []), files: Object.freeze(cfg.files || []),
    mountGlobal: cfg.mountGlobal, bindingConst: cfg.bindingConst || null,
    probeKey: cfg.probeKey !== undefined ? cfg.probeKey : `has${cap(cfg.id)}`,
    probeHashKey: cfg.probeHashKey !== undefined ? cfg.probeHashKey : `${cfg.id}CodeHash`,
    probeExtraKeys: Object.freeze(cfg.probeExtraKeys || []), probeExpr, hashMode: cfg.hashMode || 'targetHash',
    respectSkippedByLiveCfg: Boolean(cfg.respectSkippedByLiveCfg), tracksSkippedNonHost: Boolean(cfg.tracksSkippedNonHost),
    budgetBytes: cfg.budgetBytes, fields: makeStandardFields(cfg.id, cfg.fieldOverrides || {}),
    defaultShouldEnable: cfg.defaultShouldEnable, cfgSig: cfg.cfgSig,
  });
}

const CHANNEL_HASH_HEADER_RE = /^\/\*#h:([A-Za-z0-9._-]+)\*\//;

function tagChannelExpressionHash(expr, codeHash) {
  if (typeof expr !== 'string' || !expr) return '';
  const h = typeof codeHash === 'string' ? codeHash.trim() : '';
  if (!h || !/^[A-Za-z0-9._-]+$/.test(h)) return expr;
  if (CHANNEL_HASH_HEADER_RE.test(expr)) return expr;
  return `/*#h:${h}*/${expr}`;
}

function extractTaggedChannelHash(expr) {
  if (typeof expr !== 'string' || !expr) return '';
  const m = CHANNEL_HASH_HEADER_RE.exec(expr);
  return m ? m[1] : '';
}

module.exports = {
  defineSpec,
  resolveChannelLocaleSig,
  resolvePeriodicPickerMode,
  tagChannelExpressionHash,
  extractTaggedChannelHash,
};
