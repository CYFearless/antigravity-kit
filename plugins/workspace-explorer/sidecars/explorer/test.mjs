import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import {
  createEntry,
  deleteEntry,
  listAllFiles,
  listDir,
  querySqlite,
  readFileSmart,
  renameEntry,
  resolveSafePath,
  searchWorkspace,
  writeFileSafe,
} from './fs-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'ws-explorer-test-'));

try {
  // 1. Path traversal & symlink escape defense
  assert.throws(() => resolveSafePath(root, '../../etc/passwd'), /escapes/i);
  assert.throws(() => resolveSafePath('/etc', ''), /blocked/i);
  symlinkSync('/etc/hosts', join(root, 'escape-link'));
  assert.throws(() => resolveSafePath(root, 'escape-link'), /escapes/i);

  // 2. CRUD & optimistic locking
  createEntry(root, 'docs', 'dir');
  createEntry(root, 'docs/readme.md', 'file');
  const firstRead = await readFileSmart(pathToFileURL(root).href, 'docs/readme.md');
  assert.equal(firstRead.kind, 'markdown');
  assert.equal(firstRead.editable, true);

  const w1 = writeFileSafe(root, 'docs/readme.md', '# 标题\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n', firstRead.mtimeMs);
  assert.equal(w1.saved, true);

  const conflict = writeFileSafe(root, 'docs/readme.md', 'overwrite', firstRead.mtimeMs - 5000, false);
  assert.equal(conflict.conflict, true);

  renameEntry(root, 'docs/readme.md', 'docs/guide.md');
  const listed = listDir(root, 'docs');
  assert.equal(listed.entries[0].name, 'guide.md');

  // 3. Index & full-text search
  writeFileSync(join(root, 'script.py'), 'def calc_alpha(x):\n    return x * 2\n', 'utf8');
  const idx = listAllFiles(root);
  assert.ok(idx.files.some((f) => f.path === 'docs/guide.md'));
  const found = searchWorkspace(root, 'calc_alpha');
  assert.equal(found.totalMatches, 1);
  assert.equal(found.results[0].path, 'script.py');

  // 4. SQLite read-only inspection & write-query rejection
  const dbPath = join(root, 'sample.sqlite3');
  execFileSync('/usr/bin/sqlite3', [dbPath, 'CREATE TABLE bars(code TEXT, close REAL); INSERT INTO bars VALUES ("000001.SZ", 12.34);']);
  const dbMeta = await readFileSmart(root, 'sample.sqlite3');
  assert.equal(dbMeta.kind, 'sqlite');
  assert.equal(dbMeta.tables[0].name, 'bars');
  assert.equal(dbMeta.tables[0].count, 1);
  const qRes = await querySqlite(root, 'sample.sqlite3', { table: 'bars' });
  assert.equal(qRes.rows[0].code, '000001.SZ');
  await assert.rejects(() => querySqlite(root, 'sample.sqlite3', { sql: 'DROP TABLE bars' }), /read-only/i);

  // 5. Optional PPTX inspection when EXPLORER_TEST_PPTX=/abs/path/to/file.pptx is provided
  if (process.env.EXPLORER_TEST_PPTX) {
    const dir = dirname(process.env.EXPLORER_TEST_PPTX);
    const base = basename(process.env.EXPLORER_TEST_PPTX);
    const pptxRes = await readFileSmart(dir, base);
    assert.equal(pptxRes.kind, 'pptx');
    assert.ok(pptxRes.slides.length > 0, 'Expected extracted slides from PPTX');
  }

  // 6. Markdown XSS sanitization, KaTeX math rendering, table rendering, outline, CSV parsing
  const sandbox = { window: {} };
  vm.runInNewContext(readFileSync(join(__dirname, 'vendor/katex/katex.min.js'), 'utf8'), sandbox);
  if (sandbox.katex && !sandbox.window.katex) sandbox.window.katex = sandbox.katex;
  vm.runInNewContext(readFileSync(join(__dirname, 'markdown.js'), 'utf8'), sandbox);
  const R = sandbox.window.ExplorerRender;
  const html = R.renderMarkdown('# 标题\n\n[xss](javascript:alert(1))\n\n<script>alert(1)</script>\n\n| K | V |\n| --- | --- |\n| a | b |');
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('<table>'));

  const mathMd = [
    '行内 $a < x_j \\le b$ 与中文 $R=(卖出净收入)/买入$ 以及 \\(C^{raw}_t\\ge5\\) 和 \\(\\sigma<0.005\\)。',
    '多行段落第2行。',
    '',
    '$$Z_t(x)=\\frac{x_t-\\mu}{\\sigma}$$',
    '',
    '\\[',
    'P^{(t)}_{i,s}=P^{raw}_{i,s}\\frac{F_{i,s}}{F_{i,t}},\\qquad s\\le t',
    '\\]',
    '',
    '```math',
    '\\sum_{j=0}^{4} f_{t-j}',
    '```',
    '',
    '| 因子 | 公式 | 价格 |',
    '| --- | --- | --- |',
    '| 冲击 | $\\sum_{j=0}^4 f_{t-j}$ | $100 and $200 |',
    '',
    '预算 $100 and $200 与转义 \\$50 以及代码 `$x$` 不应被当作公式。',
    '',
    'XSS测试 $\\href{javascript:alert(1)}{x}$。',
  ].join('\n');
  const mathHtml = R.renderMarkdown(mathMd);
  assert.ok(!mathHtml.includes('katex-error'), 'Expected zero KaTeX parse errors');
  assert.ok(mathHtml.includes('class="md-math-inline"'), 'Expected inline math span');
  assert.ok(mathHtml.includes('class="md-math-block"'), 'Expected display math block');
  assert.ok(mathHtml.includes('katex-display'), 'Expected KaTeX display rendering');
  assert.ok(mathHtml.includes('<br />'), 'Expected multi-line paragraph line break');
  assert.ok(!mathHtml.includes('&lt;br /&gt;'), 'Must not escape <br />');
  assert.ok(mathHtml.includes('$100 and $200'), 'Currency must remain literal text');
  assert.ok(mathHtml.includes('$50'), 'Escaped dollar must render as literal $50');
  assert.ok(mathHtml.includes('<code>$x$</code>'), 'Inline code must stay literal');
  assert.ok(!/<a\b[^>]*javascript:/i.test(mathHtml), 'KaTeX trust:false must block javascript: links');
  const outline = R.extractOutline('text', '.py', 'class Alpha:\n    def run(self):\n        pass\n');
  assert.equal(outline.length, 2);
  const tbl = R.parseTableData('a,b\n"1,2",3\n', '.csv');
  assert.deepEqual([...tbl.rows[0]], ['1,2', '3']);

  // 7. Delete entry & guard root delete
  deleteEntry(root, 'script.py');
  assert.throws(() => deleteEntry(root, ''), /Cannot delete workspace root/);

  console.log('ALL TESTS PASSED (security, CRUD, search, sqlite, pptx, markdown/XSS/KaTeX, csv)');
} finally {
  rmSync(root, { recursive: true, force: true });
}
