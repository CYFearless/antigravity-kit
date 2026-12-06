// Local custom.css safe I/O, template creation, metadata & CSS Level 3 lexical sanitizer (L0 CJS)
'use strict';

const fs = require('fs');
const path = require('path');
const { sha256Text } = require('./fs-safe.cjs');

const CUSTOM_CSS_FILENAME = 'custom.css';
const MAX_CUSTOM_CSS_BYTES = 256 * 1024;
const MEM_CACHE_MAX_ENTRIES = 16;

const DEFAULT_CUSTOM_CSS_TEMPLATE = [
  '/* Obsidian Prism - User Custom CSS (custom.css)',
  ' * Saved edits auto hot-reload (~120 ms, no restart). Preserved across upgrades.',
  ' * HARD CONSTRAINTS:',
  ' * 1. Local CSS only: <= 256 KB, no @import (stripped), no http(s):// remote URLs.',
  ' * 2. No large base64 data: URIs; no CSS parent-selector pseudo-class (300Hz safety).',
  ' * 3. Icon immunity: never override .codicon, [class*="codicon-"], or .octicon.',
  ' * 4. Keep [data-has-browser-hole="true"] transparent and avoid content-visibility:auto on code.',
  ' * STABLE CONTAINERS: [data-testid="planner-response-text"], [data-testid="agent-response"],',
  ' *   [data-testid="artifact-view"], [data-testid="sidebar-split"], [data-testid="agent-input-box"],',
  ' *   [data-testid="thinking-collapsible-trigger"], [data-testid="user-message-bubble"].',
  ' */',
  '',
  '/* Example 1: 3-tier font bridge (custom.css > Code > Chat > UI)',
  ':root {',
  '  --ag-prism-ui-font: "Inter", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif;',
  '  --ag-prism-chat-font: "Charter", "Georgia", "Noto Serif SC", serif;',
  '  --ag-prism-code-font: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace;',
  '}',
  '*/',
  '',
  '/* Example 2: Dark/Light theme tokens override',
  'html:root[data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme="dark"],',
  'html:root[data-ag-cs-style][data-ag-cs-style][data-ag-cs-theme="dark"] > body {',
  '  --background: #0c0d10 !important; --content: #0c0d10 !important;',
  '  --sidebar: #090a0d !important; --card: #12141a !important;',
  '  --primary: #669df6 !important; --ag-cs-accent: #669df6 !important;',
  '}',
  '*/',
  '',
  '/* Example 3: Prose typography & blockquote polish',
  'html:root[data-ag-cs-style][data-ag-cs-style] :is([data-testid="planner-response-text"], [data-testid="agent-response"]) :is(p, li) {',
  '  line-height: 1.72;',
  '}',
  '*/',
  '',
].join('\n');

// CSS Syntax Level 3 comment/string/escape-aware sanitizer for local custom.css
const HEX_DIGIT_RE = /^[0-9a-fA-F]$/;
const CSS_IDENT_CHAR_RE = /^[A-Za-z0-9_-]$/;
const CSS_IDENT_START_RE = /^[A-Za-z_-]$/;
const BLOCKED_URL_SCHEME_RE = /^(?:https?:|file:|\/\/|\\\\|javascript:|vbscript:|data:(?:text\/|application\/|image\/svg))/i;
const AT_IMPORT_STOP = new Set(['import']);
const DANGEROUS_IDENT_STOP = new Set(['url', 'expression', '-moz-binding', 'image', 'image-set', '-webkit-image-set']);
const IMAGE_FUNC_NAMES = new Set(['image', 'image-set', '-webkit-image-set']);

const isCssIdentChar = (ch) => Boolean(ch) && (ch.charCodeAt(0) >= 0x80 || CSS_IDENT_CHAR_RE.test(ch));
const isCssIdentStart = (ch) => Boolean(ch) && (ch.charCodeAt(0) >= 0x80 || CSS_IDENT_START_RE.test(ch));
const isCssWs = (ch) => ch === ' ' || ch === '\t' || ch === '\n';

function decodeCssEscape(src, pos) {
  const n = src.length;
  if (pos + 1 >= n || src[pos + 1] === '\n') return null;
  let j = pos + 1;
  if (HEX_DIGIT_RE.test(src[j])) {
    let hex = '';
    while (j < n && hex.length < 6 && HEX_DIGIT_RE.test(src[j])) hex += src[j++];
    let consumedWs = false;
    if (j < n && isCssWs(src[j])) { j += 1; consumedWs = true; }
    const cp = Number.parseInt(hex, 16);
    const ch = cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? '\uFFFD' : String.fromCodePoint(cp);
    return { ch, next: j, consumedWs };
  }
  return { ch: src[j], next: j + 1, consumedWs: false };
}

function skipCssComment(src, start) {
  const end = src.indexOf('*/', start + 2);
  return end === -1 ? src.length : end + 2;
}

function skipCssString(src, start) {
  const q = src[start];
  const n = src.length;
  for (let i = start + 1; i < n; ) {
    const ch = src[i];
    if (ch === '\\') i += i + 1 < n ? 2 : 1;
    else if (ch === q) return i + 1;
    else if (ch === '\n') return i;
    else i += 1;
  }
  return n;
}

function skipCssWsAndComments(src, pos) {
  const n = src.length;
  let i = pos;
  while (i < n) {
    if (isCssWs(src[i])) i += 1;
    else if (src[i] === '/' && src[i + 1] === '*') i = skipCssComment(src, i);
    else break;
  }
  return i;
}

function readCssIdent(src, startPos, stopKeywords = null) {
  const n = src.length;
  let i = startPos;
  let ident = '';
  while (i < n) {
    const ch = src[i];
    if (ch === '\\') {
      const dec = decodeCssEscape(src, i);
      if (!dec) break;
      ident += dec.ch;
      i = dec.next;
      if (dec.consumedWs && stopKeywords && stopKeywords.has(ident.toLowerCase())) break;
    } else if (isCssIdentChar(ch)) {
      ident += ch;
      i += 1;
    } else {
      break;
    }
  }
  return { ident, next: i };
}

function consumeBalancedParens(src, openParenPos) {
  const n = src.length;
  let i = openParenPos + 1;
  let depth = 1;
  while (i < n && depth > 0) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '*') i = skipCssComment(src, i);
    else if (ch === '"' || ch === "'") i = skipCssString(src, i);
    else if (ch === '\\') { const dec = decodeCssEscape(src, i); i = dec ? dec.next : i + 1; }
    else { if (ch === '(') depth += 1; else if (ch === ')') depth -= 1; i += 1; }
  }
  return i;
}

function consumeCssStatement(src, start, stopOnOpenBrace) {
  const n = src.length;
  let i = start;
  let parenDepth = 0;
  while (i < n) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '*') i = skipCssComment(src, i);
    else if (ch === '"' || ch === "'") i = skipCssString(src, i);
    else if (ch === '\\') { const dec = decodeCssEscape(src, i); i = dec ? dec.next : i + 1; }
    else if (ch === '(') { parenDepth += 1; i += 1; }
    else if (ch === ')') { if (parenDepth > 0) parenDepth -= 1; i += 1; }
    else if (ch === ';' && parenDepth === 0) return i + 1;
    else if ((ch === '}' || (stopOnOpenBrace && ch === '{')) && parenDepth === 0) return i;
    else i += 1;
  }
  return n;
}

function isBlockedCssUrl(decodedUrl) {
  return Boolean(decodedUrl) && BLOCKED_URL_SCHEME_RE.test(decodedUrl.replace(/[\x00-\x20\x7f]/g, ''));
}

function decodeCssQuotedString(src, quotePos, limit) {
  const quote = src[quotePos];
  let i = quotePos + 1;
  let decoded = '';
  while (i < limit) {
    const ch = src[i];
    if (ch === '\\') {
      if (i + 1 < limit && src[i + 1] === '\n') { i += 2; continue; }
      if (i + 1 >= limit) { i = limit; break; }
      const dec = decodeCssEscape(src, i);
      if (dec && dec.next <= limit) { decoded += dec.ch; i = dec.next; }
      else if (dec) { decoded += dec.ch; i = limit; }
      else { i += 1; }
    } else if (ch === quote) {
      return { value: decoded, next: i + 1 };
    } else if (ch === '\n') {
      return { value: decoded, next: i };
    } else {
      decoded += ch;
      i += 1;
    }
  }
  return { value: decoded, next: i };
}

function extractDecodedCssUrlValue(src, openParenPos, endAfterClose) {
  const limit = endAfterClose > openParenPos + 1 && src[endAfterClose - 1] === ')' ? endAfterClose - 1 : endAfterClose;
  let i = skipCssWsAndComments(src, openParenPos + 1);
  if (i >= limit) return '';
  const quote = src[i] === '"' || src[i] === "'" ? src[i] : '';
  if (quote) return decodeCssQuotedString(src, i, limit).value;
  let decoded = '';
  while (i < limit) {
    const ch = src[i];
    if (ch === '\\') {
      const dec = decodeCssEscape(src, i);
      if (dec && dec.next <= limit) { decoded += dec.ch; i = dec.next; }
      else if (dec) { decoded += dec.ch; i = limit; }
      else { i += 1; }
    } else if (ch === '/' && i + 1 < limit && src[i + 1] === '*') {
      i = Math.min(skipCssComment(src, i), limit);
    } else if (isCssWs(ch)) {
      break;
    } else {
      decoded += ch; i += 1;
    }
  }
  return decoded;
}

function hasBlockedUrlInImageFunc(src, openParenPos, endAfterClose) {
  const limit = endAfterClose > openParenPos + 1 && src[endAfterClose - 1] === ')' ? endAfterClose - 1 : endAfterClose;
  let i = openParenPos + 1;
  while (i < limit) {
    const ch = src[i];
    if (ch === '/' && i + 1 < limit && src[i + 1] === '*') {
      i = Math.min(skipCssComment(src, i), limit);
    } else if (ch === '"' || ch === "'") {
      const { value, next } = decodeCssQuotedString(src, i, limit);
      if (isBlockedCssUrl(value)) return true;
      i = next;
    } else if (ch === '\\' || isCssIdentStart(ch)) {
      const { ident, next } = readCssIdent(src, i, DANGEROUS_IDENT_STOP);
      if (next <= i) { i += 1; continue; }
      if (ident.toLowerCase() === 'url') {
        const afterWs = next < limit && src[next] === '(' ? next : Math.min(skipCssWsAndComments(src, next), limit);
        if (afterWs < limit && src[afterWs] === '(') {
          const innerEnd = Math.min(consumeBalancedParens(src, afterWs), limit);
          const decodedUrl = extractDecodedCssUrlValue(src, afterWs, innerEnd);
          if (isBlockedCssUrl(decodedUrl)) return true;
          i = innerEnd;
          continue;
        }
      }
      i = Math.min(next, limit);
    } else {
      i += 1;
    }
  }
  return false;
}

function sanitizeCustomCssContent(rawCss) {
  if (typeof rawCss !== 'string') {
    return { css: '', blockedImports: 0, blockedRemoteUrls: 0, blockedDangerousExprs: 0 };
  }
  const src = rawCss.replace(/^\uFEFF/, '').replace(/\0/g, '\uFFFD').replace(/\r\n?|\f/g, '\n');
  const n = src.length;
  let out = '';
  let chunkStart = 0;
  let i = 0;
  let blockedImports = 0;
  let blockedRemoteUrls = 0;
  let blockedDangerousExprs = 0;

  while (i < n) {
    const ch = src[i];
    if (ch === '/' && src[i + 1] === '*') {
      i = skipCssComment(src, i);
    } else if (ch === '"' || ch === "'") {
      i = skipCssString(src, i);
    } else if (ch === '@') {
      const { ident, next } = readCssIdent(src, i + 1, AT_IMPORT_STOP);
      if (ident.toLowerCase() === 'import') {
        out += src.slice(chunkStart, i) + '/* [obsidian-prism] blocked @import */';
        blockedImports += 1;
        i = consumeCssStatement(src, next, true);
        chunkStart = i;
      } else {
        i = next > i ? next : i + 1;
      }
    } else if (ch === '\\' || isCssIdentStart(ch)) {
      const { ident, next } = readCssIdent(src, i, DANGEROUS_IDENT_STOP);
      if (next <= i) { i += 1; continue; }
      const lower = ident.toLowerCase();
      if (lower === 'url') {
        const afterWs = src[next] === '(' ? next : skipCssWsAndComments(src, next);
        if (afterWs < n && src[afterWs] === '(') {
          const endPos = consumeBalancedParens(src, afterWs);
          const decodedUrl = extractDecodedCssUrlValue(src, afterWs, endPos);
          if (isBlockedCssUrl(decodedUrl)) {
            out += src.slice(chunkStart, i) + '/* [obsidian-prism] blocked remote url */';
            blockedRemoteUrls += 1;
            chunkStart = endPos;
          }
          i = endPos;
          continue;
        }
      } else if (IMAGE_FUNC_NAMES.has(lower)) {
        const afterWs = src[next] === '(' ? next : skipCssWsAndComments(src, next);
        if (afterWs < n && src[afterWs] === '(') {
          const endPos = consumeBalancedParens(src, afterWs);
          if (hasBlockedUrlInImageFunc(src, afterWs, endPos)) {
            out += src.slice(chunkStart, i) + '/* [obsidian-prism] blocked remote url */';
            blockedRemoteUrls += 1;
            chunkStart = endPos;
          }
          i = endPos;
          continue;
        }
      } else if (lower === 'expression') {
        const afterWs = skipCssWsAndComments(src, next);
        if (afterWs < n && src[afterWs] === '(') {
          const endPos = consumeBalancedParens(src, afterWs);
          out += src.slice(chunkStart, i) + '/* [obsidian-prism] blocked expression */';
          blockedDangerousExprs += 1;
          i = endPos;
          chunkStart = i;
          continue;
        }
      } else if (lower === '-moz-binding') {
        const afterWs = skipCssWsAndComments(src, next);
        if (afterWs < n && src[afterWs] === ':') {
          const endPos = consumeCssStatement(src, afterWs + 1, false);
          out += src.slice(chunkStart, i) + '/* [obsidian-prism] blocked -moz-binding */';
          blockedDangerousExprs += 1;
          i = endPos;
          chunkStart = i;
          continue;
        }
      }
      i = next;
    } else {
      i += 1;
    }
  }

  if (blockedImports === 0 && blockedRemoteUrls === 0 && blockedDangerousExprs === 0) {
    return { css: src, blockedImports: 0, blockedRemoteUrls: 0, blockedDangerousExprs: 0 };
  }
  return { css: out + src.slice(chunkStart), blockedImports, blockedRemoteUrls, blockedDangerousExprs };
}

function isPathStrictlyInside(rootReal, targetReal) {
  const rel = path.relative(rootReal, targetReal);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isRemoteUncOrDevicePath(targetPath) {
  if (typeof targetPath !== 'string' || !targetPath) return true;
  const trimmed = targetPath.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return true;
  return /^[\\/]{2}/.test(trimmed);
}

function isSafeAbsoluteLocalPath(targetPath, platform = process.platform) {
  if (typeof targetPath !== 'string') return false;
  const trimmed = targetPath.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) return false;
  if (isRemoteUncOrDevicePath(trimmed)) return false;
  if (platform === 'win32') {
    if (/^[\\/]/.test(trimmed) || /^[A-Za-z]:(?![\\/])/.test(trimmed)) return false;
    return /^[A-Za-z]:[\\/]/.test(trimmed);
  }
  return path.isAbsolute(trimmed);
}

function resolveCustomCssPath(rootDir) {
  if (typeof rootDir !== 'string' || !rootDir.trim()) return '';
  const trimmed = rootDir.trim();
  if (!isSafeAbsoluteLocalPath(trimmed)) return '';
  return path.join(path.resolve(trimmed), CUSTOM_CSS_FILENAME);
}

function makeEmptyCssSnap(filePath, overrides = null) {
  return {
    status: 'missing', css: '', bytes: 0, rawBytes: 0, maxBytes: MAX_CUSTOM_CSS_BYTES,
    sha256: '', blockedImports: 0, blockedRemoteUrls: 0, blockedDangerousExprs: 0, filePath,
    ...(overrides || {}),
  };
}

function readCustomCssSafe(rootDir) {
  if (typeof rootDir !== 'string' || !rootDir.trim()) return makeEmptyCssSnap('');
  const trimmedRoot = rootDir.trim();
  if (!isSafeAbsoluteLocalPath(trimmedRoot)) return makeEmptyCssSnap('', { status: 'rejected-symlink' });
  const absRoot = path.resolve(trimmedRoot);
  if (!isSafeAbsoluteLocalPath(absRoot)) return makeEmptyCssSnap('', { status: 'rejected-symlink' });
  const filePath = path.join(absRoot, CUSTOM_CSS_FILENAME);
  let st;
  try { st = fs.lstatSync(filePath); }
  catch (err) { return makeEmptyCssSnap(filePath, err && (err.code === 'ENOENT' || err.code === 'ENOTDIR') ? null : { status: 'error' }); }

  if (st.isSymbolicLink()) return makeEmptyCssSnap(filePath, { status: 'rejected-symlink', rawBytes: Number(st.size) || 0 });
  if (!st.isFile()) return makeEmptyCssSnap(filePath, { status: 'rejected-non-file', rawBytes: Number(st.size) || 0 });

  let realRoot;
  let realFile;
  try { realRoot = fs.realpathSync(absRoot); realFile = fs.realpathSync(filePath); }
  catch { return makeEmptyCssSnap(filePath, { status: 'error' }); }

  if (
    !isSafeAbsoluteLocalPath(realRoot) ||
    !isSafeAbsoluteLocalPath(realFile) ||
    !isPathStrictlyInside(realRoot, realFile) ||
    path.basename(realFile).toLowerCase() !== CUSTOM_CSS_FILENAME
  ) {
    return makeEmptyCssSnap(filePath, { status: 'rejected-symlink', rawBytes: Number(st.size) || 0 });
  }
  if (st.size > MAX_CUSTOM_CSS_BYTES) return makeEmptyCssSnap(filePath, { status: 'rejected-too-large', rawBytes: st.size });

  let raw;
  let rawBytes = 0;
  let fd = null;
  try {
    fd = fs.openSync(realFile, 'r');
    const fst = fs.fstatSync(fd);
    if (!fst.isFile()) return makeEmptyCssSnap(filePath, { status: 'rejected-non-file', rawBytes: Number(fst.size) || 0 });
    if (fst.size > MAX_CUSTOM_CSS_BYTES) return makeEmptyCssSnap(filePath, { status: 'rejected-too-large', rawBytes: fst.size });
    const capBuf = Buffer.allocUnsafe(MAX_CUSTOM_CSS_BYTES + 1);
    let totalRead = 0;
    while (totalRead < capBuf.length) {
      const nRead = fs.readSync(fd, capBuf, totalRead, capBuf.length - totalRead, totalRead);
      if (nRead <= 0) break;
      totalRead += nRead;
    }
    rawBytes = totalRead;
    if (totalRead > MAX_CUSTOM_CSS_BYTES) return makeEmptyCssSnap(filePath, { status: 'rejected-too-large', rawBytes: totalRead });
    raw = capBuf.subarray(0, totalRead).toString('utf8');
  } catch { return makeEmptyCssSnap(filePath, { status: 'error' }); }
  finally { if (fd !== null) { try { fs.closeSync(fd); } catch {} } }

  const { css, blockedImports, blockedRemoteUrls, blockedDangerousExprs } = sanitizeCustomCssContent(raw);
  const hasExecutableCss = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '').trim().length > 0;
  return {
    status: hasExecutableCss ? 'active' : 'empty', css: hasExecutableCss ? css : '',
    bytes: hasExecutableCss ? Buffer.byteLength(css, 'utf8') : 0, rawBytes, maxBytes: MAX_CUSTOM_CSS_BYTES,
    sha256: sha256Text(css), blockedImports, blockedRemoteUrls, blockedDangerousExprs, filePath,
  };
}

function createDefaultCustomCssTemplate(rootDir) {
  if (typeof rootDir !== 'string' || !rootDir.trim()) return { ok: false, status: 'invalid-root', filePath: '' };
  const trimmedRoot = rootDir.trim();
  if (!isSafeAbsoluteLocalPath(trimmedRoot)) return { ok: false, status: 'invalid-root', filePath: '' };
  const absRoot = path.resolve(trimmedRoot);
  if (!isSafeAbsoluteLocalPath(absRoot)) return { ok: false, status: 'invalid-root', filePath: '' };
  const filePath = path.join(absRoot, CUSTOM_CSS_FILENAME);
  try {
    const rootStat = fs.lstatSync(absRoot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return { ok: false, status: 'invalid-root', filePath };
  } catch { return { ok: false, status: 'invalid-root', filePath }; }

  let realRoot;
  try { realRoot = fs.realpathSync(absRoot); }
  catch { return { ok: false, status: 'invalid-root', filePath }; }
  if (!isSafeAbsoluteLocalPath(realRoot)) {
    return { ok: false, status: 'rejected-symlink', filePath };
  }
  const realFilePath = path.join(realRoot, CUSTOM_CSS_FILENAME);
  if (!isSafeAbsoluteLocalPath(realFilePath) || !isPathStrictlyInside(realRoot, realFilePath)) {
    return { ok: false, status: 'rejected-symlink', filePath };
  }

  const classifyExisting = (st) => {
    if (st.isSymbolicLink()) return { ok: false, created: false, exists: true, status: 'rejected-symlink', filePath };
    if (!st.isFile()) return { ok: false, created: false, exists: true, status: 'rejected-non-file', filePath };
    return { ok: true, created: false, exists: true, status: 'exists', filePath };
  };
  try { return classifyExisting(fs.lstatSync(realFilePath)); }
  catch (err) { if (!err || err.code !== 'ENOENT') return { ok: false, status: 'error', filePath }; }

  try {
    fs.writeFileSync(realFilePath, DEFAULT_CUSTOM_CSS_TEMPLATE, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    return { ok: true, created: true, exists: true, status: 'created', filePath };
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      try { return classifyExisting(fs.lstatSync(realFilePath)); } catch { return { ok: true, created: false, exists: true, status: 'exists', filePath }; }
    }
    return { ok: false, status: 'write-failed', filePath };
  }
}

function readCustomCssMetadata(rootDir) {
  const snap = readCustomCssSafe(rootDir);
  return {
    status: snap.status || 'missing', bytes: snap.bytes || 0, rawBytes: snap.rawBytes || 0,
    maxBytes: snap.maxBytes || MAX_CUSTOM_CSS_BYTES, sha256: snap.sha256 || '',
    blockedImports: snap.blockedImports || 0, blockedRemoteUrls: snap.blockedRemoteUrls || 0,
    blockedDangerousExprs: snap.blockedDangerousExprs || 0, fileName: CUSTOM_CSS_FILENAME, filePath: snap.filePath || '',
  };
}

module.exports = {
  CUSTOM_CSS_FILENAME,
  MAX_CUSTOM_CSS_BYTES,
  MEM_CACHE_MAX_ENTRIES,
  DEFAULT_CUSTOM_CSS_TEMPLATE,
  isCssIdentChar,
  isCssIdentStart,
  isCssWs,
  decodeCssEscape,
  skipCssComment,
  skipCssString,
  skipCssWsAndComments,
  readCssIdent,
  consumeBalancedParens,
  consumeCssStatement,
  decodeCssQuotedString,
  extractDecodedCssUrlValue,
  isBlockedCssUrl,
  hasBlockedUrlInImageFunc,
  sanitizeCustomCssContent,
  isPathStrictlyInside,
  isRemoteUncOrDevicePath,
  isSafeAbsoluteLocalPath,
  resolveCustomCssPath,
  makeEmptyCssSnap,
  readCustomCssSafe,
  createDefaultCustomCssTemplate,
  readCustomCssMetadata,
};
