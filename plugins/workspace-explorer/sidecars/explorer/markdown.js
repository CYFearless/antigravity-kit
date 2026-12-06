(function (global) {
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^(https?:|mailto:|#)/i.test(s)) return s;
    if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return '';
    return s;
  }

  const KW_SETS = {
    py: /\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b/g,
    js: /\b(async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield)\b/g,
    sql: /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|UNION|ALL|AS|AND|OR|NOT|IN|IS|NULL|CASE|WHEN|THEN|ELSE|END|CREATE|TABLE|VIEW|INDEX|INSERT|INTO|VALUES|UPDATE|SET|DELETE|DROP|ALTER|DISTINCT|WITH|PRAGMA|EXPLAIN|ASC|DESC|BETWEEN|LIKE|EXISTS|COALESCE|COUNT|SUM|AVG|MIN|MAX)\b/gi,
    sh: /\b(if|then|else|elif|fi|for|in|do|done|while|case|esac|function|local|export|return|exit|set|unset|echo|printf|cd|source)\b/g,
  };

  function langFamily(extOrLang) {
    const k = String(extOrLang || '').toLowerCase().replace(/^\./, '');
    if (k === 'py' || k === 'python') return 'py';
    if (k === 'sql' || k === 'sqlite') return 'sql';
    if (k === 'sh' || k === 'bash' || k === 'zsh' || k === 'shell') return 'sh';
    if (['js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'javascript', 'typescript'].includes(k)) return 'js';
    if (k === 'json' || k === 'jsonl') return 'json';
    if (k === 'yml' || k === 'yaml') return 'yaml';
    return 'plain';
  }

  function highlightLine(rawLine, family) {
    const line = String(rawLine ?? '');
    if (!line) return '';
    if (family === 'plain') return escapeHtml(line);

    if (family === 'json') {
      const escaped = escapeHtml(line);
      return escaped
        .replace(/(&quot;(?:\\.|[^&]|&(?!quot;))*&quot;)(\s*:)/g, '<span class="tok-fn">$1</span>$2')
        .replace(/:\s*(&quot;(?:\\.|[^&]|&(?!quot;))*&quot;)/g, ': <span class="tok-str">$1</span>')
        .replace(/\b(true|false|null)\b/g, '<span class="tok-kw">$1</span>')
        .replace(/\b(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g, '<span class="tok-num">$1</span>');
    }

    if (family === 'yaml') {
      if (/^\s*#/.test(line)) return `<span class="tok-com">${escapeHtml(line)}</span>`;
      const m = /^(\s*[^:#]+?)(:)(.*)$/.exec(line);
      if (m) {
        return `<span class="tok-fn">${escapeHtml(m[1])}</span>${m[2]}<span class="tok-str">${escapeHtml(m[3])}</span>`;
      }
      return escapeHtml(line);
    }

    // Tokenize comments and strings first so keywords inside them are not re-highlighted.
    const tokens = [];
    const commentStart = family === 'py' || family === 'sh' ? '#' : family === 'sql' ? '--' : '//';
    let i = 0;
    let buf = '';
    const flushBuf = () => {
      if (!buf) return;
      let seg = escapeHtml(buf);
      const kw = KW_SETS[family];
      if (kw) seg = seg.replace(kw, '<span class="tok-kw">$&</span>');
      seg = seg.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
      tokens.push(seg);
      buf = '';
    };

    while (i < line.length) {
      if (line.startsWith(commentStart, i)) {
        flushBuf();
        tokens.push(`<span class="tok-com">${escapeHtml(line.slice(i))}</span>`);
        i = line.length;
        break;
      }
      const ch = line[i];
      if (ch === '"' || ch === "'" || (family === 'js' && ch === '`')) {
        flushBuf();
        let j = i + 1;
        while (j < line.length) {
          if (line[j] === '\\') { j += 2; continue; }
          if (line[j] === ch) { j++; break; }
          j++;
        }
        tokens.push(`<span class="tok-str">${escapeHtml(line.slice(i, j))}</span>`);
        i = j;
        continue;
      }
      buf += ch;
      i++;
    }
    flushBuf();
    return tokens.join('');
  }

  function highlightCode(code, extOrLang) {
    const family = langFamily(extOrLang);
    return String(code ?? '').split(/\r?\n/).map((line) => highlightLine(line, family)).join('\n');
  }

  function slugify(text, used) {
    const base = String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section';
    let id = base;
    let n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    used.add(id);
    return id;
  }

  function renderMathExpr(tex, displayMode) {
    const src = String(tex ?? '').trim();
    if (!src) return '';
    const isDisplay = Boolean(displayMode);
    if (global.katex && typeof global.katex.renderToString === 'function') {
      const rendered = global.katex.renderToString(src, {
        displayMode: isDisplay,
        throwOnError: false,
        strict: false,
        trust: false,
      });
      return isDisplay
        ? `<div class="md-math-block">${rendered}</div>`
        : `<span class="md-math-inline">${rendered}</span>`;
    }
    return isDisplay
      ? `<div class="md-math-block md-math-fallback"><code>${escapeHtml(src)}</code></div>`
      : `<span class="md-math-inline md-math-fallback"><code>${escapeHtml(src)}</code></span>`;
  }

  function findClosingDollar(text, startIdx) {
    for (let j = startIdx; j < text.length; j++) {
      const ch = text[j];
      if (ch === '\n' || ch === '\r') return -1;
      if (ch === '\\') { j++; continue; }
      if (ch === '$') {
        if (j === startIdx) return -1;
        if (/\s/.test(text[j - 1])) {
          if (j + 1 < text.length && !/\s/.test(text[j + 1]) && text[j + 1] !== '$') return -1;
          continue;
        }
        if (j + 1 < text.length && /[0-9]/.test(text[j + 1])) continue;
        return j;
      }
    }
    return -1;
  }

  function extractInlineDollarMath(text, onMatch) {
    let out = '';
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\' && i + 1 < text.length) {
        out += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === '$' && text[i + 1] !== '$') {
        const next = text[i + 1];
        if (next && !/\s/.test(next)) {
          const end = findClosingDollar(text, i + 1);
          if (end > i + 1) {
            out += onMatch(text.slice(i + 1, end));
            i = end + 1;
            continue;
          }
        }
      }
      out += ch;
      i++;
    }
    return out;
  }

  function renderInline(raw) {
    const slots = [];
    const putSlot = (html) => {
      const idx = slots.length;
      slots.push(html);
      return `\u0000SLOT${idx}\u0000`;
    };

    let s = String(raw || '').replace(/`([^`]+)`/g, (_, code) => putSlot(`<code>${escapeHtml(code)}</code>`));

    // Display math inside inline/table contexts
    s = s.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => putSlot(renderMathExpr(tex, true)));
    s = s.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => putSlot(renderMathExpr(tex, true)));

    // Inline math: \( ... \) and $ ... $
    s = s.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => putSlot(renderMathExpr(tex, false)));
    s = extractInlineDollarMath(s, (tex) => putSlot(renderMathExpr(tex, false)));

    // Escaped literal dollar outside math/code
    s = s.replace(/\\\$/g, () => putSlot('$'));

    s = escapeHtml(s);

    // Images ![alt](src)
    s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
      const clean = safeUrl(url);
      if (!clean) return escapeHtml(alt);
      const isRel = !/^(https?:|mailto:|#)/i.test(clean);
      if (isRel) {
        return `<img alt="${alt}" data-rel-src="${escapeHtml(clean)}" src="" />`;
      }
      return `<img alt="${alt}" src="${escapeHtml(clean)}" />`;
    });

    // Links [text](url)
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
      const clean = safeUrl(url);
      if (!clean) return label;
      const isExternal = /^https?:/i.test(clean);
      if (isExternal) {
        return `<a href="${escapeHtml(clean)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
      return `<a href="#" data-md-link="${escapeHtml(clean)}">${label}</a>`;
    });

    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[^\*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/\n/g, '<br />');

    return s.replace(/\u0000SLOT(\d+)\u0000/g, (_, i) => slots[Number(i)]);
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

    const cells = [];
    let cur = '';
    let inCode = false;
    let inParenMath = false;
    let dollarEnd = -1;

    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (!inCode && dollarEnd === -1 && !inParenMath && ch === '\\') {
        if (trimmed[i + 1] === '|') {
          cur += '|';
          i++;
          continue;
        }
        if (trimmed[i + 1] === '(') {
          inParenMath = true;
          cur += '\\(';
          i++;
          continue;
        }
      }
      if (inParenMath && ch === '\\' && trimmed[i + 1] === ')') {
        inParenMath = false;
        cur += '\\)';
        i++;
        continue;
      }
      if (dollarEnd === -1 && !inParenMath && ch === '`') {
        inCode = !inCode;
        cur += ch;
        continue;
      }
      if (!inCode && !inParenMath && dollarEnd === -1 && ch === '$' && trimmed[i + 1] !== '$' && !(i > 0 && trimmed[i - 1] === '\\')) {
        const next = trimmed[i + 1];
        if (next && !/\s/.test(next)) {
          const end = findClosingDollar(trimmed, i + 1);
          if (end > i + 1) dollarEnd = end;
        }
        cur += ch;
        continue;
      }
      if (dollarEnd !== -1) {
        cur += ch;
        if (i === dollarEnd) dollarEnd = -1;
        continue;
      }
      if (!inCode && !inParenMath && ch === '|') {
        cells.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  }

  function isTableSep(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
  }

  function renderMarkdown(md) {
    const lines = String(md ?? '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    const usedIds = new Set();
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (!line.trim()) { i++; continue; }

      // Fenced code block
      const fence = /^(`{3,}|~{3,})\s*([^\s`~]*)/.exec(line.trim());
      if (fence) {
        const marker = fence[1][0];
        const len = fence[1].length;
        const lang = fence[2] || '';
        const codeLines = [];
        i++;
        while (i < lines.length && !(lines[i].trim().startsWith(marker.repeat(len)))) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const rawCode = codeLines.join('\n');
        if (lang.toLowerCase() === 'math') {
          out.push(renderMathExpr(rawCode, true));
          continue;
        }
        const highlighted = highlightCode(rawCode, lang);
        out.push(
          `<div class="md-code-block"><div class="md-code-head"><span>${escapeHtml(lang || 'text')}</span><button class="icon-btn copy-code-btn" data-copy-code="${escapeHtml(rawCode)}">复制</button></div><pre><code>${highlighted}</code></pre></div>`
        );
        continue;
      }

      // Block display math: $$ ... $$ or \[ ... \]
      const trimmedLine = line.trim();
      const singleDollarBlock = /^\$\$(.+?)\$\$\s*$/.exec(trimmedLine);
      if (singleDollarBlock) {
        out.push(renderMathExpr(singleDollarBlock[1], true));
        i++;
        continue;
      }
      if (trimmedLine.startsWith('$$') && !trimmedLine.slice(2).includes('$$')) {
        let closeIdx = -1;
        for (let k = i + 1; k < lines.length; k++) {
          if (lines[k].includes('$$')) { closeIdx = k; break; }
        }
        if (closeIdx !== -1) {
          const mathLines = [trimmedLine.slice(2)];
          for (let k = i + 1; k < closeIdx; k++) mathLines.push(lines[k]);
          const closePos = lines[closeIdx].indexOf('$$');
          mathLines.push(lines[closeIdx].slice(0, closePos));
          out.push(renderMathExpr(mathLines.join('\n'), true));
          i = closeIdx + 1;
          continue;
        }
      }

      const singleBracketBlock = /^\\\[(.+?)\\\]\s*$/.exec(trimmedLine);
      if (singleBracketBlock) {
        out.push(renderMathExpr(singleBracketBlock[1], true));
        i++;
        continue;
      }
      if (trimmedLine.startsWith('\\[') && !trimmedLine.slice(2).includes('\\]')) {
        let closeIdx = -1;
        for (let k = i + 1; k < lines.length; k++) {
          if (lines[k].includes('\\]')) { closeIdx = k; break; }
        }
        if (closeIdx !== -1) {
          const mathLines = [trimmedLine.slice(2)];
          for (let k = i + 1; k < closeIdx; k++) mathLines.push(lines[k]);
          const closePos = lines[closeIdx].indexOf('\\]');
          mathLines.push(lines[closeIdx].slice(0, closePos));
          out.push(renderMathExpr(mathLines.join('\n'), true));
          i = closeIdx + 1;
          continue;
        }
      }

      // Heading
      const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (heading) {
        const lvl = heading[1].length;
        const text = heading[2];
        const id = slugify(text, usedIds);
        out.push(`<h${lvl} id="${escapeHtml(id)}">${renderInline(text)}</h${lvl}>`);
        i++;
        continue;
      }

      // Horizontal rule
      if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) {
        out.push('<hr />');
        i++;
        continue;
      }

      // GFM Table
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitTableRow(line);
        const aligns = splitTableRow(lines[i + 1]).map((cell) => {
          const left = cell.startsWith(':');
          const right = cell.endsWith(':');
          if (left && right) return 'center';
          if (right) return 'right';
          return 'left';
        });
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${renderInline(h)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows.map((r) => `<tr>${headers.map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${renderInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`;
        out.push(`<div class="md-table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${renderMarkdown(quoteLines.join('\n'))}</blockquote>`);
        continue;
      }

      // Unordered or ordered list
      const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
      const ol = /^\s*\d+\.\s+(.*)$/.exec(line);
      if (ul || ol) {
        const tag = ul ? 'ul' : 'ol';
        const pat = ul ? /^\s*[-*+]\s+(.*)$/ : /^\s*\d+\.\s+(.*)$/;
        const items = [];
        while (i < lines.length) {
          const m = pat.exec(lines[i]);
          if (!m) break;
          let itemText = m[1];
          const task = /^\[( |x|X)\]\s+(.*)$/.exec(itemText);
          if (task) {
            const checked = task[1].toLowerCase() === 'x' ? 'checked' : '';
            items.push(`<li style="list-style:none;margin-left:-16px"><input type="checkbox" disabled ${checked} /> ${renderInline(task[2])}</li>`);
          } else {
            items.push(`<li>${renderInline(itemText)}</li>`);
          }
          i++;
        }
        out.push(`<${tag}>${items.join('')}</${tag}>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !/^(`{3,}|~{3,})/.test(lines[i].trim()) &&
        !/^\s*\$\$/.test(lines[i]) &&
        !/^\s*\\\[/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
      ) {
        pLines.push(lines[i]);
        i++;
      }
      out.push(`<p>${renderInline(pLines.join('\n'))}</p>`);
    }

    return out.join('\n');
  }

  function extractOutline(kind, ext, content) {
    const items = [];
    const lines = String(content ?? '').split(/\r?\n/);
    if (kind === 'markdown') {
      const used = new Set();
      let inFence = false;
      for (let i = 0; i < lines.length; i++) {
        if (/^(`{3,}|~{3,})/.test(lines[i].trim())) { inFence = !inFence; continue; }
        if (inFence) continue;
        const m = /^(#{1,4})\s+(.+?)\s*#*$/.exec(lines[i]);
        if (m) {
          items.push({
            level: m[1].length,
            tag: `H${m[1].length}`,
            label: m[2].replace(/[`*_]/g, ''),
            id: slugify(m[2], used),
            line: i + 1,
          });
        }
      }
      return items;
    }

    const e = String(ext || '').toLowerCase();
    for (let i = 0; i < lines.length && items.length < 200; i++) {
      const line = lines[i];
      let m;
      if (e === '.py') {
        m = /^(\s*)(async\s+def|def|class)\s+([A-Za-z_]\w*)/.exec(line);
        if (m) items.push({ level: m[1].length > 0 ? 2 : 1, tag: m[2] === 'class' ? 'CLS' : 'DEF', label: m[3], line: i + 1 });
      } else if (['.js', '.mjs', '.cjs', '.ts', '.tsx'].includes(e)) {
        m = /^\s*(?:export\s+)?(?:async\s+)?(function|class)\s+([A-Za-z_$][\w$]*)/.exec(line);
        if (m) items.push({ level: 1, tag: m[1] === 'class' ? 'CLS' : 'FN', label: m[2], line: i + 1 });
      } else if (e === '.sql') {
        m = /^\s*CREATE\s+(?:TEMP\s+|TEMPORARY\s+)?(TABLE|VIEW|INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/i.exec(line);
        if (m) items.push({ level: 1, tag: m[1].toUpperCase(), label: m[2], line: i + 1 });
      } else if (e === '.sh' || e === '.zsh') {
        m = /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\s*\)/.exec(line);
        if (m) items.push({ level: 1, tag: 'FN', label: m[1], line: i + 1 });
      }
    }
    return items;
  }

  function parseCsvRows(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') { inQuotes = false; }
        else { cell += ch; }
      } else {
        if (ch === '"') { inQuotes = true; }
        else if (ch === delimiter) { row.push(cell); cell = ''; }
        else if (ch === '\r') { continue; }
        else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; if (rows.length >= 1001) break; }
        else { cell += ch; }
      }
    }
    if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
    return rows;
  }

  function parseTableData(content, ext) {
    const e = String(ext || '').toLowerCase();
    if (e === '.jsonl') {
      const lines = String(content || '').split(/\r?\n/).filter((l) => l.trim()).slice(0, 500);
      const objs = [];
      const keySet = new Set();
      for (const l of lines) {
        try {
          const obj = JSON.parse(l);
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            objs.push(obj);
            Object.keys(obj).forEach((k) => keySet.add(k));
          }
        } catch {}
      }
      const headers = [...keySet];
      const rows = objs.map((o) => headers.map((h) => {
        const v = o[h];
        return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      }));
      return { headers, rows };
    }
    const delim = e === '.tsv' ? '\t' : ',';
    const parsed = parseCsvRows(String(content || ''), delim);
    if (!parsed.length) return { headers: [], rows: [] };
    return { headers: parsed[0], rows: parsed.slice(1) };
  }

  global.ExplorerRender = {
    escapeHtml,
    langFamily,
    highlightLine,
    highlightCode,
    renderMarkdown,
    extractOutline,
    parseTableData,
  };
})(window);
