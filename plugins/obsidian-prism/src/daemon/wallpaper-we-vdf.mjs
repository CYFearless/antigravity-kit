// Steam libraryfolders.vdf 轻量只读解析器（0 外部依赖 ESM）
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const WE_APP_ID = '431960';

/** 解析 Steam libraryfolders.vdf，优先返回明确包含目标 AppID（431960）的库根目录。 */
export function parseSteamLibraryFoldersForApp(vdfText, appId = WE_APP_ID) {
  if (typeof vdfText !== 'string' || !vdfText) return { matchedRoots: [], allRoots: [] };
  const matchedRoots = []; const allRoots = [];
  const seenAll = new Set(); const seenMatched = new Set();
  const addRoot = (list, seen, raw) => {
    const unescaped = String(raw || '').replace(/\\\\/g, '\\').trim();
    if (!unescaped || CONTROL_CHAR_RE.test(unescaped) || /^(?:\\\\|\/\/)/.test(unescaped) || seen.has(unescaped.toLowerCase())) return;
    seen.add(unescaped.toLowerCase()); list.push(unescaped);
  };
  let depth = 0; let inApps = false; let appsDepth = 0;
  let currentPath = ''; let currentHasApp = false; let pendingSection = '';

  for (const rawLine of vdfText.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    if (line === '{') {
      depth += 1;
      if (pendingSection.toLowerCase() === 'apps') { inApps = true; appsDepth = depth; }
      pendingSection = ''; continue;
    }
    if (line === '}') {
      if (inApps && depth === appsDepth) { inApps = false; appsDepth = 0; }
      else if (depth === 2) {
        if (currentPath) {
          addRoot(allRoots, seenAll, currentPath);
          if (currentHasApp) addRoot(matchedRoots, seenMatched, currentPath);
        }
        currentPath = ''; currentHasApp = false;
      }
      depth = Math.max(0, depth - 1); continue;
    }
    const kv = /^"([^"]+)"\s+"([^"]*)"/.exec(line);
    if (kv) {
      if (inApps && kv[1] === appId) currentHasApp = true;
      else if (kv[1].toLowerCase() === 'path') { currentPath = kv[2]; addRoot(allRoots, seenAll, kv[2]); }
      else if (/^\d+$/.test(kv[1]) && /[\\/]/.test(kv[2])) addRoot(allRoots, seenAll, kv[2]);
      continue;
    }
    const sec = /^"([^"]+)"\s*$/.exec(line);
    if (sec) pendingSection = sec[1];
  }
  return { matchedRoots, allRoots };
}

const FORBIDDEN_PROP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BLOCKED_PROP_KEY_RE = /[\x00-\x1f\x7f"']|RAW~\(|\)~END|<(?:img|a\b|script|style|iframe|br|div|span)|^imgsrc(?:file|https?)/i;

/** 按 RAW~(...)~END 字符上限（默认 <= 1000）将 WE 属性对象拆分为多批，并过滤超长/装饰/危险键。 */
export function splitRawPropertyBatches(props, maxRawLen = 1000) {
  if (!props || typeof props !== 'object' || Array.isArray(props)) return [];
  const limit = Number.isFinite(Number(maxRawLen)) && Number(maxRawLen) >= 64 ? Math.floor(Number(maxRawLen)) : 1000;
  const batches = [];
  let cur = {};
  for (const [k, v] of Object.entries(props)) {
    if (!k || k.length > 64 || FORBIDDEN_PROP_KEYS.has(k) || BLOCKED_PROP_KEY_RE.test(k) || v === undefined) continue;
    if (`RAW~(${JSON.stringify({ [k]: v })})~END`.length > limit) continue;
    const next = { ...cur, [k]: v };
    if (`RAW~(${JSON.stringify(next)})~END`.length > limit && Object.keys(cur).length > 0) {
      batches.push(cur);
      cur = { [k]: v };
    } else cur = next;
  }
  if (Object.keys(cur).length > 0) batches.push(cur);
  return batches;
}
