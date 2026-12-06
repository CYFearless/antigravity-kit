// Obsidian Prism — Wallpaper Engine project.json 属性解析、安全标签清洗与 AST 条件求值器（零外部依赖、零动态代码求值）
import fs from 'node:fs';
import path from 'node:path';
import { assertNotSymlinkSync } from './fs-atomic.mjs';

const DEFAULT_MAX_PROJECT_BYTES = 1024 * 1024;
const MAX_HTML_INPUT_LENGTH = 16384;
const DEFAULT_MAX_COND_LENGTH = 512;
const DEFAULT_MAX_COND_TOKENS = 256;
const DEFAULT_MAX_COND_DEPTH = 32;
const DEFAULT_MAX_PATH_SEGMENTS = 8;

const FORBIDDEN_KEYS = new Set([
  '__proto__', 'constructor', 'prototype',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
]);

const KNOWN_PROPERTY_TYPES = new Set([
  'bool', 'slider', 'combo', 'color', 'textinput',
  'file', 'scenetexture', 'directory', 'group', 'text', 'usershortcut',
]);

const DISPLAY_ONLY_TYPES = new Set(['group', 'text', 'usershortcut']);
const STRING_VALUE_TYPES = new Set(['textinput', 'file', 'scenetexture', 'directory']);
const DROP_CONTENT_TAGS = new Set(['script', 'style', 'svg', 'iframe', 'object', 'embed', 'noscript', 'template']);
const BLOCK_BREAK_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'tr', 'section', 'header', 'footer', 'blockquote', 'pre']);
const HAS_HAN_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const ZH_LANG_RE = /^zh(?:\b|[-_])/i;
const HEX_COLOR_RE = /^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const WE_RGB_STRING_RE = /^\s*[-+]?(?:\d+(?:\.\d+)?|\.\d+)\s+[-+]?(?:\d+(?:\.\d+)?|\.\d+)\s+[-+]?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;
const TAG_START_NEXT_RE = /[a-zA-Z/!?]/;

const NAMED_ENTITIES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' });

const hasOwn = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
const isPrimitive = (val) => val === null || (typeof val !== 'object' && typeof val !== 'function');
const clamp01 = (n) => (!Number.isFinite(n) ? 0 : (n < 0 ? 0 : (n > 1 ? 1 : n)));

function isPlainObject(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function createCondError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function formatWeChannelFloat(byteVal) {
  if (byteVal <= 0) return '0';
  if (byteVal >= 255) return '1';
  return Number((byteVal / 255).toFixed(6)).toString();
}

// ============================================================================
// 一、Hex <-> Wallpaper Engine 0..1 空格分隔 RGB 浮点串双向无损转换
// ============================================================================

export function hexToWeColor(hex, fallback = undefined) {
  if (typeof hex !== 'string') {
    if (fallback !== undefined) return fallback;
    throw new TypeError('hexToWeColor expects a hex string');
  }
  const trimmed = hex.trim();
  if (!HEX_COLOR_RE.test(trimmed)) {
    if (fallback !== undefined) return fallback;
    throw new RangeError(`Invalid hex color: ${hex}`);
  }
  let raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (raw.length === 3) raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `${formatWeChannelFloat(r)} ${formatWeChannelFloat(g)} ${formatWeChannelFloat(b)}`;
}

export function weColorToHex(rgbStr, fallback = undefined) {
  let parts = null;
  if (typeof rgbStr === 'string') {
    const trimmed = rgbStr.trim();
    if (HEX_COLOR_RE.test(trimmed)) {
      let raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
      if (raw.length === 3) raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
      return `#${raw.toLowerCase()}`;
    }
    const tokens = trimmed.split(/[\s,]+/).filter(Boolean);
    if (tokens.length === 3) parts = tokens.map(Number);
  } else if (Array.isArray(rgbStr) && rgbStr.length === 3) {
    parts = rgbStr.map(Number);
  }
  if (!parts || parts.length !== 3 || !parts.every((n) => Number.isFinite(n))) {
    if (fallback !== undefined) return fallback;
    throw new RangeError(`Invalid Wallpaper Engine RGB color: ${String(rgbStr)}`);
  }
  return `#${parts.map((n) => Math.round(clamp01(n) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// ============================================================================
// 二、安全单 FD 读取 project.json（严格防符号链接与超限读取）
// ============================================================================

export function readWeProjectJsonSync(projectJsonPath, { maxBytes = DEFAULT_MAX_PROJECT_BYTES } = {}) {
  if (typeof projectJsonPath !== 'string' || !projectJsonPath.trim() || projectJsonPath.includes('\0')) {
    throw new TypeError('Invalid project.json path');
  }
  const limit = Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0
    ? Math.floor(Number(maxBytes))
    : DEFAULT_MAX_PROJECT_BYTES;
  const resolved = path.resolve(projectJsonPath);

  const lstat = assertNotSymlinkSync(resolved, 'project.json');
  if (!lstat) {
    const err = new Error(`project.json not found: ${resolved}`);
    err.code = 'ENOENT';
    throw err;
  }
  if (!lstat.isFile()) throw new Error(`project.json target is not a regular file: ${resolved}`);
  if (lstat.size > limit) throw new RangeError(`project.json exceeds maxBytes limit (${lstat.size} > ${limit})`);

  const openFlags = fs.constants.O_RDONLY | (typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0);
  let fd = null;
  try {
    fd = fs.openSync(resolved, openFlags);
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) throw new Error(`project.json descriptor is not a regular file: ${resolved}`);
    if (lstat.ino && fstat.ino && (lstat.ino !== fstat.ino || lstat.dev !== fstat.dev)) {
      throw new Error(`project.json changed during open (TOCTOU guard): ${resolved}`);
    }
    if (fstat.size > limit) throw new RangeError(`project.json exceeds maxBytes limit (${fstat.size} > ${limit})`);

    const chunks = [];
    const buf = Buffer.allocUnsafe(Math.min(65536, limit + 1));
    let total = 0;
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      total += n;
      if (total > limit) throw new RangeError(`project.json exceeds maxBytes limit (> ${limit})`);
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    const parsed = JSON.parse(Buffer.concat(chunks, total).toString('utf8').replace(/^\uFEFF/, ''));
    if (!isPlainObject(parsed)) throw new Error('project.json root must be a JSON object');
    return parsed;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

// ============================================================================
// 三、安全 HTML 标签清洗与双语段落提取器（纯线性扫描，零 DOM 注入）
// ============================================================================

function decodeHtmlEntitiesOnce(str) {
  return str.replace(/&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,8}));/g, (full, hex, dec, name) => {
    if (name) {
      const key = name.toLowerCase();
      return hasOwn(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : full;
    }
    const cp = hex ? parseInt(hex, 16) : parseInt(dec, 10);
    if (!Number.isFinite(cp) || cp < 0x20 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return '';
    if (cp === 0xa0) return ' ';
    try { return String.fromCodePoint(cp); } catch { return ''; }
  });
}

// 线性扫描 HTML，剥离危险容器及杂乱标签，识别 <hr> 分割线与 <br>/块级换段
function stripHtmlToLines(rawHtml) {
  const input = rawHtml.length > MAX_HTML_INPUT_LENGTH ? rawHtml.slice(0, MAX_HTML_INPUT_LENGTH) : rawHtml;
  const out = [];
  let isDivider = false;
  let i = 0;
  const len = input.length;

  while (i < len) {
    const lt = input.indexOf('<', i);
    if (lt === -1) { out.push(input.slice(i)); break; }
    if (lt > i) out.push(input.slice(i, lt));

    // 普通小于号（如 "1 < 2"）按字面保留，不误判为 HTML 标签
    if (lt + 1 >= len || !TAG_START_NEXT_RE.test(input[lt + 1])) {
      out.push('<');
      i = lt + 1;
      continue;
    }

    if (input.startsWith('<!--', lt)) {
      const endComment = input.indexOf('-->', lt + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    let j = lt + 1;
    let quote = '';
    let nestedTagAt = -1;
    while (j < len) {
      const ch = input[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '<' && j + 1 < len && TAG_START_NEXT_RE.test(input[j + 1])) {
        // 遇到嵌套残缺标签（如 <scr<script>ipt>），丢弃外层残片并从内层标签重新扫描
        nestedTagAt = j;
        break;
      } else if (ch === '>') {
        break;
      }
      j++;
    }
    if (nestedTagAt !== -1) { i = nestedTagAt; continue; }
    if (j >= len) break; // 未闭合残缺标签：fail-closed 丢弃尾部

    const inner = input.slice(lt + 1, j).trim();
    const tagMatch = /^(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)/.exec(inner);
    if (!tagMatch) { i = j + 1; continue; }

    const isClosing = tagMatch[1] === '/';
    const tagName = tagMatch[2].toLowerCase();
    if (!isClosing && DROP_CONTENT_TAGS.has(tagName)) {
      const closeRe = new RegExp(`<\\/\\s*${tagName}\\s*>`, 'i');
      const closeMatch = closeRe.exec(input.slice(j + 1));
      i = closeMatch ? j + 1 + closeMatch.index + closeMatch[0].length : len;
      continue;
    }
    if (tagName === 'hr') { isDivider = true; out.push('\n'); }
    else if (tagName === 'br' || (isClosing && BLOCK_BREAK_TAGS.has(tagName))) out.push('\n');
    i = j + 1;
  }

  return { rawText: out.join(''), isDivider };
}

export function sanitizeWeLabelHtml(rawHtml, lang = 'zh-CN') {
  if (typeof rawHtml !== 'string' || !rawHtml) {
    return { label: '', text: '', isDivider: false, bilingual: { zh: null, en: null, segments: [] } };
  }
  let cur = rawHtml;
  let isDivider = false;
  for (let pass = 0; pass < 3; pass++) {
    const res = stripHtmlToLines(cur);
    if (res.isDivider) isDivider = true;
    if (res.rawText === cur) break;
    cur = res.rawText;
  }

  const segments = cur
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => decodeHtmlEntitiesOnce(line).replace(/[\t\f\v\u00a0 ]+/g, ' ').trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return { label: '', text: '', isDivider, bilingual: { zh: null, en: null, segments: [] } };
  }
  if (segments.length === 1) {
    const single = segments[0];
    const hasHan = HAS_HAN_RE.test(single);
    return { label: single, text: single, isDivider, bilingual: { zh: hasHan ? single : null, en: hasHan ? null : single, segments } };
  }

  const zhSegs = [];
  const nonZhSegs = [];
  for (const seg of segments) {
    if (HAS_HAN_RE.test(seg)) zhSegs.push(seg);
    else nonZhSegs.push(seg);
  }
  const zh = zhSegs.length > 0 ? zhSegs.join(' ') : null;
  const en = nonZhSegs.length > 0 ? nonZhSegs.join(' ') : null;
  const preferZh = ZH_LANG_RE.test(String(lang || 'zh-CN'));
  return {
    label: preferZh ? (zh ?? en ?? segments[0]) : (en ?? zh ?? segments[0]),
    text: segments.join('\n'),
    isDivider,
    bilingual: { zh, en, segments },
  };
}

// ============================================================================
// 四、零动态求值递归下降 AST 条件解析与求值器
// ============================================================================

function tokenizeWeCondition(expr, { maxLength = DEFAULT_MAX_COND_LENGTH, maxTokens = DEFAULT_MAX_COND_TOKENS } = {}) {
  if (typeof expr !== 'string') throw createCondError('WE_COND_SYNTAX', 'Condition expression must be a string');
  if (expr.length > maxLength) {
    throw createCondError('WE_COND_TOO_LONG', `Condition expression exceeds max length (${expr.length} > ${maxLength})`);
  }

  const tokens = [];
  let i = 0;
  const len = expr.length;
  const pushTok = (type, value) => {
    if (tokens.length >= maxTokens) throw createCondError('WE_COND_TOO_MANY_TOKENS', `Condition exceeds max tokens (${maxTokens})`);
    tokens.push({ type, value });
  };

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) { i++; continue; }

    const tri = expr.slice(i, i + 3);
    if (tri === '===' || tri === '!==') { pushTok('op', tri); i += 3; continue; }
    const bi = expr.slice(i, i + 2);
    if (bi === '&&' || bi === '||' || bi === '==' || bi === '!=' || bi === '<=' || bi === '>=') { pushTok('op', bi); i += 2; continue; }
    if (ch === '(' || ch === ')') { pushTok('paren', ch); i++; continue; }
    if (ch === '!' || ch === '<' || ch === '>' || ch === '-' || ch === '+') { pushTok('op', ch); i++; continue; }
    if (ch === '.') {
      const prev = tokens[tokens.length - 1];
      const isLeadingDec = (!prev || prev.type === 'op' || (prev.type === 'paren' && prev.value === '(')) &&
        i + 1 < len && /[0-9]/.test(expr[i + 1]);
      if (!isLeadingDec) { pushTok('dot', '.'); i++; continue; }
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let str = '';
      let closed = false;
      while (j < len) {
        const c = expr[j];
        if (c === '\\') {
          if (j + 1 >= len) break;
          const next = expr[j + 1];
          str += next === 'n' ? '\n' : (next === 'r' ? '\r' : (next === 't' ? '\t' : next));
          j += 2;
          continue;
        }
        if (c === quote) { closed = true; j++; break; }
        str += c;
        j++;
      }
      if (!closed) throw createCondError('WE_COND_SYNTAX', 'Unterminated string literal in condition');
      pushTok('string', str);
      i = j;
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(expr[i + 1]))) {
      const numMatch = /^(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(expr.slice(i));
      const numVal = numMatch ? Number(numMatch[0]) : NaN;
      if (!numMatch || !Number.isFinite(numVal)) throw createCondError('WE_COND_SYNTAX', `Invalid number at ${i}`);
      pushTok('number', numVal);
      i += numMatch[0].length;
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const word = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(expr.slice(i))[0];
      if (word === 'true') pushTok('boolean', true);
      else if (word === 'false') pushTok('boolean', false);
      else if (word === 'null') pushTok('null', null);
      else if (word === 'undefined') pushTok('undefined', undefined);
      else {
        if (FORBIDDEN_KEYS.has(word)) throw createCondError('WE_COND_FORBIDDEN_PROP', `Forbidden identifier: ${word}`);
        pushTok('ident', word);
      }
      i += word.length;
      continue;
    }

    throw createCondError('WE_COND_SYNTAX', `Unexpected character "${ch}" at position ${i}`);
  }
  return tokens;
}

export function parseWeConditionAst(expr, opts = {}) {
  const maxLength = parsePositiveInt(opts.maxLength, DEFAULT_MAX_COND_LENGTH);
  const maxTokens = parsePositiveInt(opts.maxTokens, DEFAULT_MAX_COND_TOKENS);
  const maxDepth = parsePositiveInt(opts.maxDepth, DEFAULT_MAX_COND_DEPTH);
  const maxPathSegments = parsePositiveInt(opts.maxPathSegments, DEFAULT_MAX_PATH_SEGMENTS);

  if (typeof expr !== 'string' || !expr.trim()) throw createCondError('WE_COND_EMPTY', 'Condition expression is empty');
  const tokens = tokenizeWeCondition(expr, { maxLength, maxTokens });
  if (tokens.length === 0) throw createCondError('WE_COND_EMPTY', 'Condition expression is empty');

  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];
  const withDepth = (fn) => {
    if (++depth > maxDepth) throw createCondError('WE_COND_TOO_DEEP', `Condition exceeds max depth (${maxDepth})`);
    try { return fn(); } finally { depth--; }
  };

  const parseOr = () => withDepth(() => {
    let left = parseAnd();
    while (peek()?.type === 'op' && peek().value === '||') {
      consume();
      left = { type: 'Logical', operator: '||', left, right: parseAnd() };
    }
    return left;
  });

  const parseAnd = () => withDepth(() => {
    let left = parseEquality();
    while (peek()?.type === 'op' && peek().value === '&&') {
      consume();
      left = { type: 'Logical', operator: '&&', left, right: parseEquality() };
    }
    return left;
  });

  const parseEquality = () => withDepth(() => {
    let left = parseRelational();
    while (peek()?.type === 'op' && (peek().value === '==' || peek().value === '!=' || peek().value === '===' || peek().value === '!==')) {
      const operator = consume().value;
      left = { type: 'Binary', operator, left, right: parseRelational() };
    }
    return left;
  });

  const parseRelational = () => withDepth(() => {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '<' || peek().value === '<=' || peek().value === '>' || peek().value === '>=')) {
      const operator = consume().value;
      left = { type: 'Binary', operator, left, right: parseUnary() };
    }
    return left;
  });

  const parseUnary = () => withDepth(() => {
    const tok = peek();
    if (tok?.type === 'op' && (tok.value === '!' || tok.value === '-' || tok.value === '+')) {
      return { type: 'Unary', operator: consume().value, argument: parseUnary() };
    }
    return parsePrimary();
  });

  const parsePrimary = () => withDepth(() => {
    const tok = peek();
    if (!tok) throw createCondError('WE_COND_SYNTAX', 'Unexpected end of condition expression');
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const node = parseOr();
      const close = consume();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw createCondError('WE_COND_SYNTAX', 'Missing closing parenthesis ")"');
      }
      return node;
    }
    if (tok.type === 'boolean' || tok.type === 'number' || tok.type === 'string' || tok.type === 'null' || tok.type === 'undefined') {
      consume();
      return { type: 'Literal', value: tok.value };
    }
    if (tok.type === 'ident') {
      const pathParts = [consume().value];
      while (peek()?.type === 'dot') {
        consume();
        const seg = consume();
        if (!seg || seg.type !== 'ident') throw createCondError('WE_COND_SYNTAX', 'Expected identifier after "."');
        if (FORBIDDEN_KEYS.has(seg.value)) throw createCondError('WE_COND_FORBIDDEN_PROP', `Forbidden member access: ${seg.value}`);
        pathParts.push(seg.value);
        if (pathParts.length > maxPathSegments) throw createCondError('WE_COND_TOO_DEEP', `Member path exceeds max segments (${maxPathSegments})`);
      }
      return { type: 'MemberPath', path: pathParts };
    }
    throw createCondError('WE_COND_SYNTAX', `Unexpected token "${String(tok.value)}"`);
  });

  const ast = parseOr();
  if (pos < tokens.length) throw createCondError('WE_COND_SYNTAX', `Unexpected trailing token "${String(tokens[pos].value)}"`);
  return ast;
}

function resolveMemberPath(pathParts, valuesMap) {
  if (!valuesMap || typeof valuesMap !== 'object' || !Array.isArray(pathParts) || pathParts.length === 0) return undefined;
  for (const seg of pathParts) {
    if (typeof seg !== 'string' || FORBIDDEN_KEYS.has(seg)) {
      throw createCondError('WE_COND_FORBIDDEN_PROP', `Forbidden property access: ${String(seg)}`);
    }
  }
  const first = pathParts[0];
  if (!hasOwn(valuesMap, first)) return undefined;
  const rootVal = valuesMap[first];
  // 兼容 flat map（{ clock: true }）与 WE 包装对象（{ clock: { value: true } }）
  if (pathParts.length === 1 || (pathParts.length === 2 && pathParts[1] === 'value')) {
    return isPlainObject(rootVal) && hasOwn(rootVal, 'value') ? rootVal.value : rootVal;
  }
  let cur = rootVal;
  for (let idx = 1; idx < pathParts.length; idx++) {
    const seg = pathParts[idx];
    if (!cur || typeof cur !== 'object' || !hasOwn(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

function comparePrimitives(op, left, right) {
  if (op === '===') return left === right;
  if (op === '!==') return left !== right;
  if (op === '==' || op === '!=') {
    const eq = isPrimitive(left) && isPrimitive(right) ? (left == right) : (left === right);
    return op === '==' ? eq : !eq;
  }
  if (!isPrimitive(left) || !isPrimitive(right) || left == null || right == null) return false;
  const toNum = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : (typeof v === 'boolean' ? Number(v) : NaN)));
  const lNum = toNum(left);
  const rNum = toNum(right);
  const useNum = Number.isFinite(lNum) && Number.isFinite(rNum);
  const a = useNum ? lNum : (typeof left === 'string' && typeof right === 'string' ? left : null);
  const b = useNum ? rNum : (typeof left === 'string' && typeof right === 'string' ? right : null);
  if (a === null || b === null) return false;
  if (op === '<') return a < b;
  if (op === '<=') return a <= b;
  if (op === '>') return a > b;
  return op === '>=' ? a >= b : false;
}

function evalAstNode(node, valuesMap, depth, maxDepth) {
  if (depth > maxDepth) throw createCondError('WE_COND_TOO_DEEP', `AST evaluation exceeds max depth (${maxDepth})`);
  if (!node || typeof node !== 'object') throw createCondError('WE_COND_SYNTAX', 'Invalid AST node');
  if (node.type === 'Literal') return node.value;
  if (node.type === 'MemberPath') return resolveMemberPath(node.path, valuesMap);
  if (node.type === 'Unary') {
    const v = evalAstNode(node.argument, valuesMap, depth + 1, maxDepth);
    if (node.operator === '!') return !v;
    if (node.operator === '-') return isPrimitive(v) ? -Number(v) : NaN;
    if (node.operator === '+') return isPrimitive(v) ? +Number(v) : NaN;
    throw createCondError('WE_COND_SYNTAX', `Unsupported unary operator: ${node.operator}`);
  }
  if (node.type === 'Logical') {
    const left = evalAstNode(node.left, valuesMap, depth + 1, maxDepth);
    if (node.operator === '&&') return left ? evalAstNode(node.right, valuesMap, depth + 1, maxDepth) : left;
    if (node.operator === '||') return left ? left : evalAstNode(node.right, valuesMap, depth + 1, maxDepth);
    throw createCondError('WE_COND_SYNTAX', `Unsupported logical operator: ${node.operator}`);
  }
  if (node.type === 'Binary') {
    return comparePrimitives(
      node.operator,
      evalAstNode(node.left, valuesMap, depth + 1, maxDepth),
      evalAstNode(node.right, valuesMap, depth + 1, maxDepth)
    );
  }
  throw createCondError('WE_COND_SYNTAX', `Unsupported AST node type: ${String(node.type)}`);
}

export function evaluateWeCondition(conditionExpr, valuesMap = {}, opts = {}) {
  const strict = Boolean(opts.strict);
  const maxDepth = parsePositiveInt(opts.maxDepth, DEFAULT_MAX_COND_DEPTH);
  if (conditionExpr == null || (typeof conditionExpr === 'string' && !conditionExpr.trim())) return true;

  try {
    const ast = typeof conditionExpr === 'string' ? parseWeConditionAst(conditionExpr, opts) : conditionExpr;
    return Boolean(evalAstNode(ast, valuesMap, 0, maxDepth));
  } catch (err) {
    if (strict) throw err;
    const code = err?.code || 'WE_COND_SYNTAX';
    const msg = `[we-condition:${code}] ${err?.message || 'Condition evaluation failed'}`;
    if (Array.isArray(opts.warnings)) opts.warnings.push(msg);
    if (typeof opts.onWarning === 'function') opts.onWarning(msg, err);
    // 原型链注入与超长/超深 DoS 攻击一律 fail-closed 拦截返回 false；语法笔误安全降级为 true
    if (code === 'WE_COND_FORBIDDEN_PROP' || code === 'WE_COND_TOO_LONG' || code === 'WE_COND_TOO_DEEP' || code === 'WE_COND_TOO_MANY_TOKENS') {
      return false;
    }
    return opts.fallbackOnSyntaxError !== undefined ? Boolean(opts.fallbackOnSyntaxError) : true;
  }
}

// ============================================================================
// 五、project.json -> general.properties 解析、归一化与 applyProperties 载荷构建
// ============================================================================

function parsePositiveInt(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function parseFiniteNumber(val, fallback) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function coerceBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const s = val.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true;
    if (s === 'false' || s === '0' || s === 'no' || s === 'off' || s === '') return false;
  }
  return fallback;
}

function isWeColorLikeString(val) {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (HEX_COLOR_RE.test(trimmed) && trimmed.startsWith('#')) return true;
  if (!WE_RGB_STRING_RE.test(trimmed)) return false;
  const nums = trimmed.split(/\s+/).map(Number);
  return nums.length === 3 && nums.every((n) => Number.isFinite(n) && n >= 0 && n <= 1);
}

function inferPropertyType(raw, key, warnings) {
  const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  if (rawType === 'boolean') return 'bool';
  if (KNOWN_PROPERTY_TYPES.has(rawType)) return rawType;
  if (rawType) warnings.push(`Unknown property type "${rawType}" on "${key}", inferred fallback`);
  if (Array.isArray(raw.options) && raw.options.length > 0) return 'combo';
  if (typeof raw.value === 'boolean') return 'bool';
  if (typeof raw.value === 'number' || (parseFiniteNumber(raw.min, null) !== null && parseFiniteNumber(raw.max, null) !== null)) return 'slider';
  if (typeof raw.value === 'string') return isWeColorLikeString(raw.value) ? 'color' : 'textinput';
  return 'text';
}

function parseSliderMeta(raw) {
  let min = parseFiniteNumber(raw.min, 0);
  let max = parseFiniteNumber(raw.max, 100);
  if (min > max) [min, max] = [max, min];
  const fraction = coerceBool(raw.fraction, false);
  const rawPrecision = parseFiniteNumber(raw.precision, null);
  const precision = rawPrecision !== null ? Math.max(0, Math.min(6, Math.round(rawPrecision))) : (fraction ? 2 : 0);
  const rawStep = parseFiniteNumber(raw.step, null);
  const defaultStep = fraction || precision > 0 ? Number((10 ** -precision).toFixed(precision)) : 1;
  return { min, max, step: rawStep !== null && rawStep > 0 ? rawStep : defaultStep, fraction, precision };
}

function normalizeSliderValue(val, meta, fallback) {
  const clamped = Math.max(meta.min, Math.min(meta.max, parseFiniteNumber(val, parseFiniteNumber(fallback, meta.min))));
  if (meta.precision === 0 && !meta.fraction && Number.isInteger(meta.step)) return Math.round(clamped);
  return Number(clamped.toFixed(meta.precision));
}

function parseComboOptions(rawOptions, lang) {
  if (!Array.isArray(rawOptions)) return [];
  const options = [];
  for (const item of rawOptions) {
    if (!item || typeof item !== 'object' || !hasOwn(item, 'value')) continue;
    // 严格保留 options[i].value 原始类型，绝不把 '1' 强转数字
    const origValue = item.value;
    const cleaned = sanitizeWeLabelHtml(typeof item.label === 'string' ? item.label : String(origValue ?? ''), lang);
    options.push({ label: cleaned.label || String(origValue ?? ''), value: origValue, bilingual: cleaned.bilingual });
  }
  return options;
}

function matchComboValue(rawVal, options, fallbackVal) {
  if (!Array.isArray(options) || options.length === 0) return rawVal !== undefined ? rawVal : (fallbackVal ?? '');
  for (const opt of options) if (opt.value === rawVal) return opt.value;
  if (rawVal !== undefined && rawVal !== null) {
    const rawStr = String(rawVal);
    for (const opt of options) if (String(opt.value) === rawStr) return opt.value;
  }
  if (fallbackVal !== undefined) {
    for (const opt of options) if (opt.value === fallbackVal) return opt.value;
  }
  return options[0].value;
}

function normalizeColorHexValue(val, fallback = '#000000') {
  const hex = typeof val === 'string' || Array.isArray(val) ? weColorToHex(val, null) : null;
  return hex || weColorToHex(fallback, '#000000');
}

function sanitizePlainString(val, fallback = '') {
  if (typeof val === 'string') return val.replace(/\0/g, '');
  return val == null ? fallback : String(val).replace(/\0/g, '');
}

const BLOCKED_WE_PROP_KEY_RE = /<(?:img|a\b|script|style|iframe|br|div|span)|^imgsrc(?:file|https?)/i;
const isBlockedWePropertyKey = (key) => typeof key !== 'string' || !key || key.length > 64 || BLOCKED_WE_PROP_KEY_RE.test(key);

export function parseWeProjectProperties(projectOrPath, opts = {}) {
  const lang = typeof opts.lang === 'string' && opts.lang.trim() ? opts.lang.trim() : 'zh-CN';
  const warnings = [];
  const project = typeof projectOrPath === 'string' ? readWeProjectJsonSync(projectOrPath, opts) : projectOrPath;
  if (!isPlainObject(project)) {
    return { title: '', wallpaperType: '', lang, properties: [], byKey: {}, defaults: {}, warnings: ['Invalid project object'] };
  }

  const rawProps = isPlainObject(project.general?.properties)
    ? project.general.properties
    : (isPlainObject(project.properties) && !project.general ? project.properties : null);
  const title = typeof project.title === 'string' ? project.title : '';
  const wallpaperType = typeof project.type === 'string' ? project.type.toLowerCase() : '';
  if (!rawProps) return { title, wallpaperType, lang, properties: [], byKey: {}, defaults: {}, warnings };

  const entries = [];
  let idx = 0;
  for (const key of Object.keys(rawProps)) {
    if (FORBIDDEN_KEYS.has(key)) { warnings.push(`Skipped forbidden property key "${key}"`); continue; }
    const raw = rawProps[key];
    if (!isPlainObject(raw)) { warnings.push(`Skipped non-object property "${key}"`); continue; }

    const type = inferPropertyType(raw, key, warnings);
    const isDisplayOnly = DISPLAY_ONLY_TYPES.has(type);
    const rawText = typeof raw.text === 'string' ? raw.text : '';
    if (isBlockedWePropertyKey(key)) { warnings.push(`Skipped oversized or decorative property key "${key.slice(0, 64)}"`); continue; }
    const cleaned = sanitizeWeLabelHtml(rawText, lang);
    // 过滤无真实可读文字且非分割线的纯装饰/HTML占位条目（含 bool/color/text/unknown 型 <img src=...> 或 <a> 占位）
    const isDecorativeHtmlEmpty = !cleaned.label && !cleaned.isDivider && (
      type === 'text' || type === 'unknown' || /<[a-zA-Z!?/]/.test(rawText) || /^imgsrc(?:file|https?)/i.test(key)
    );
    if (isDecorativeHtmlEmpty) {
      warnings.push(`Filtered empty decorative property "${key}"`);
      continue;
    }
    const isBuiltinSchemeColor = rawText.trim() === 'ui_browse_properties_scheme_color' || key === 'ui_browse_properties_scheme_color';
    const friendlyBuiltinLabel = isBuiltinSchemeColor && (!cleaned.label || cleaned.label === 'ui_browse_properties_scheme_color')
      ? (ZH_LANG_RE.test(String(lang || 'zh-CN')) ? '主题配色' : 'Scheme Color')
      : '';
    const order = parseFiniteNumber(raw.order, null);
    const condition = typeof raw.condition === 'string' ? raw.condition.trim() : '';

    let value = null, options = null, min = null, max = null, step = null, fraction = false, precision = null;
    if (type === 'bool') value = coerceBool(raw.value, false);
    else if (type === 'slider') {
      ({ min, max, step, fraction, precision } = parseSliderMeta(raw));
      value = normalizeSliderValue(raw.value, { min, max, step, fraction, precision }, min);
    } else if (type === 'combo') {
      options = parseComboOptions(raw.options, lang);
      value = matchComboValue(raw.value, options, undefined);
    } else if (type === 'color') value = normalizeColorHexValue(raw.value, '#000000');
    else if (STRING_VALUE_TYPES.has(type)) value = sanitizePlainString(raw.value, '');

    const descriptor = {
      key, type, order, text: friendlyBuiltinLabel || cleaned.text,
      label: friendlyBuiltinLabel || cleaned.label || (cleaned.isDivider || isDisplayOnly ? '' : key),
      isDivider: cleaned.isDivider, bilingual: cleaned.bilingual,
      value, options, min, max, step, fraction, precision, condition, isDisplayOnly,
    };
    if (type === 'file' || type === 'scenetexture' || type === 'directory') {
      const fileType = typeof raw.fileType === 'string' ? raw.fileType : (typeof raw.filetype === 'string' ? raw.filetype : '');
      if (fileType) descriptor.fileType = fileType;
    }
    entries.push({ descriptor, idx: idx++, sortOrder: order === null ? Number.POSITIVE_INFINITY : order });
  }

  entries.sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.idx - b.idx));
  const properties = [];
  const byKey = {};
  const defaults = {};
  for (const { descriptor: prop } of entries) {
    properties.push(prop);
    byKey[prop.key] = prop;
    if (!prop.isDisplayOnly) defaults[prop.key] = prop.value;
  }
  return { title, wallpaperType, lang, properties, byKey, defaults, warnings };
}

function extractSchemaProperties(schema) {
  if (Array.isArray(schema)) return schema;
  return schema && typeof schema === 'object' && Array.isArray(schema.properties) ? schema.properties : [];
}

export function normalizePropertyValues(schema, rawValues = {}) {
  const props = extractSchemaProperties(schema);
  const input = rawValues && typeof rawValues === 'object' ? rawValues : {};
  const out = {};

  for (const prop of props) {
    if (!prop || typeof prop !== 'object' || typeof prop.key !== 'string' || FORBIDDEN_KEYS.has(prop.key)) continue;
    if (DISPLAY_ONLY_TYPES.has(prop.type) || prop.isDisplayOnly) continue;
    const rawVal = hasOwn(input, prop.key) && input[prop.key] !== undefined ? input[prop.key] : prop.value;

    if (prop.type === 'bool') out[prop.key] = coerceBool(rawVal, Boolean(prop.value));
    else if (prop.type === 'slider') {
      const meta = {
        min: parseFiniteNumber(prop.min, 0),
        max: parseFiniteNumber(prop.max, 100),
        step: parseFiniteNumber(prop.step, 1),
        fraction: Boolean(prop.fraction),
        precision: parseFiniteNumber(prop.precision, prop.fraction ? 2 : 0),
      };
      out[prop.key] = normalizeSliderValue(rawVal, meta, prop.value);
    } else if (prop.type === 'combo') out[prop.key] = matchComboValue(rawVal, prop.options, prop.value);
    else if (prop.type === 'color') out[prop.key] = normalizeColorHexValue(rawVal, typeof prop.value === 'string' ? prop.value : '#000000');
    else if (STRING_VALUE_TYPES.has(prop.type)) out[prop.key] = sanitizePlainString(rawVal, typeof prop.value === 'string' ? prop.value : '');
  }
  return out;
}

export function buildWeApplyPropertiesPayload(schema, rawValues = {}) {
  const props = extractSchemaProperties(schema);
  const normalized = normalizePropertyValues(props, rawValues);
  const payload = {};
  for (const prop of props) {
    if (!prop || typeof prop !== 'object' || typeof prop.key !== 'string' || FORBIDDEN_KEYS.has(prop.key)) continue;
    if (DISPLAY_ONLY_TYPES.has(prop.type) || prop.isDisplayOnly || isBlockedWePropertyKey(prop.key)) continue;
    if (!hasOwn(normalized, prop.key)) continue;
    payload[prop.key] = prop.type === 'color' ? hexToWeColor(normalized[prop.key], '0 0 0') : normalized[prop.key];
  }
  return payload;
}
