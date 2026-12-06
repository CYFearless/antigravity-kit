(function () {
  const R = window.ExplorerRender;
  const $ = (id) => document.getElementById(id);

  const state = {
    roots: [],
    activeRoot: '',
    showHidden: false,
    sidebarMode: 'files',
    sidebarCollapsed: false,
    expandedDirs: new Set(['']),
    dirCache: new Map(),
    fileIndex: [],
    fileIndexLoadedFor: '',
    tabs: [],
    activeTabId: null,
    selectedLines: null, // { tabId, start, end }
    jumpLine: null,
    findQuery: '',
    findIdx: 0,
    findHits: [],
    searchCase: false,
    searchRegex: false,
    quickOpenIdx: 0,
    quickOpenItems: [],
    quotePayload: null,
    blobUrls: new Map(),
  };

  const FILE_BADGE = {
    '.md': ['MD', '#60a5fa'],
    '.markdown': ['MD', '#60a5fa'],
    '.py': ['PY', '#facc15'],
    '.sql': ['SQL', '#c084fc'],
    '.json': ['{}', '#fbbf24'],
    '.jsonl': ['JL', '#fbbf24'],
    '.js': ['JS', '#facc15'],
    '.mjs': ['JS', '#facc15'],
    '.ts': ['TS', '#38bdf8'],
    '.sh': ['SH', '#34d399'],
    '.zsh': ['SH', '#34d399'],
    '.csv': ['CSV', '#34d399'],
    '.tsv': ['TSV', '#34d399'],
    '.sqlite': ['DB', '#f472b6'],
    '.sqlite3': ['DB', '#f472b6'],
    '.db': ['DB', '#f472b6'],
    '.parquet': ['PQ', '#fb923c'],
    '.pptx': ['PPT', '#f97316'],
    '.pdf': ['PDF', '#f87171'],
    '.png': ['IMG', '#a78bfa'],
    '.jpg': ['IMG', '#a78bfa'],
    '.jpeg': ['IMG', '#a78bfa'],
    '.webp': ['IMG', '#a78bfa'],
    '.svg': ['SVG', '#a78bfa'],
    '.log': ['LOG', '#94a3b8'],
    '.yml': ['YML', '#f472b6'],
    '.yaml': ['YML', '#f472b6'],
    '.html': ['HTM', '#fb923c'],
    '.css': ['CSS', '#38bdf8'],
  };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2200);
  }

  async function api(path, payload) {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await fetcher(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function apiBlob(path, payload) {
    const fetcher = window.sidecar?.fetch ? window.sidecar.fetch.bind(window.sidecar) : fetch;
    const res = await fetcher(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.blob();
  }

  // Custom in-DOM prompt & confirm so actions never rely on window.prompt/confirm inside sandboxed iframes.
  function uiDialog({ title = '提示', message = '', defaultValue = null, danger = false }) {
    return new Promise((resolve) => {
      const modal = $('dialog-modal');
      const input = $('dialog-input');
      const okBtn = $('dialog-ok');
      const cancelBtn = $('dialog-cancel');
      const closeBtn = $('dialog-close');
      $('dialog-title').textContent = title;
      $('dialog-message').textContent = message;
      const isPrompt = defaultValue !== null;
      input.hidden = !isPrompt;
      input.value = isPrompt ? String(defaultValue) : '';
      okBtn.style.background = danger ? '#ef4444' : '';
      okBtn.style.borderColor = danger ? '#ef4444' : '';
      modal.hidden = false;
      setTimeout(() => {
        if (isPrompt) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
        else { okBtn.focus(); }
      }, 0);

      const finish = (val) => {
        modal.hidden = true;
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        closeBtn.onclick = null;
        modal.onclick = null;
        input.onkeydown = null;
        resolve(val);
      };
      okBtn.onclick = () => finish(isPrompt ? input.value : true);
      cancelBtn.onclick = () => finish(isPrompt ? null : false);
      closeBtn.onclick = () => finish(isPrompt ? null : false);
      modal.onclick = (e) => { if (e.target === modal) finish(isPrompt ? null : false); };
      input.onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); finish(input.value); }
        if (e.key === 'Escape') { e.preventDefault(); finish(null); }
      };
    });
  }

  function badgeHtml(kind, ext) {
    if (kind === 'dir') {
      return '<span class="file-badge" style="color:#eab308;font-size:12px">📁</span>';
    }
    const [label, color] = FILE_BADGE[ext] || ['📄', '#9ca3af'];
    if (label === '📄') return '<span class="file-badge" style="font-size:11px">📄</span>';
    return `<span class="file-badge" style="background:${color}22;color:${color}">${label}</span>`;
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function rootBaseName(rootUri) {
    const clean = String(rootUri || '').replace(/^file:\/\//, '').replace(/\/+$/, '');
    const seg = clean.split('/').pop() || clean;
    try { return decodeURIComponent(seg); } catch { return seg; }
  }

  function getActiveTab() {
    return state.tabs.find((t) => t.id === state.activeTabId) || null;
  }

  function tabKey(root, relPath) {
    return `${root}::${relPath}`;
  }

  function toFileUri(absPath) {
    const norm = String(absPath || '').replace(/\\/g, '/');
    return 'file://' + encodeURI(norm.startsWith('/') ? norm : '/' + norm);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      toast(label || '已复制');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      toast(label || '已复制');
    }
  }

  // ---------------- Workspace & Tree ----------------
  function extractWorkspaceUrisFromMeta(data) {
    const metaEvent = data?.response?.conversationMetadata || data?.response?.conversation_metadata;
    const meta = metaEvent?.metadata || {};
    const out = [];
    if (Array.isArray(meta.workspaceUris)) out.push(...meta.workspaceUris);
    if (Array.isArray(meta.workspace_uris)) out.push(...meta.workspace_uris);
    if (Array.isArray(meta.workspaces)) {
      for (const w of meta.workspaces) {
        const u = w?.workspaceFolderAbsoluteUri || w?.workspace_folder_absolute_uri;
        if (u) out.push(u);
      }
    }
    return [...new Set(out.filter(Boolean))];
  }

  async function resolveWorkspacesFallback() {
    const convId = window.sidecar?.conversationId || new URLSearchParams(window.location.search).get('conversationId') || '';
    if (convId && window.sidecar?.agent?.getConversationMetadata) {
      try {
        const meta = await window.sidecar.agent.getConversationMetadata(convId);
        const uris = extractWorkspaceUrisFromMeta(meta);
        if (uris.length > 0) return uris;
      } catch {}
    }
    const qRoot = new URLSearchParams(window.location.search).get('root');
    if (qRoot) return [qRoot];
    try {
      const saved = localStorage.getItem('ex_last_root');
      if (saved) return [saved];
    } catch {}
    return [];
  }

  async function openCustomFolder() {
    const cur = state.activeRoot ? state.activeRoot.replace(/^file:\/\//, '') : '/Users/';
    const input = await uiDialog({
      title: '打开本地文件夹',
      message: '输入本机项目绝对路径（例如 /Users/you/Projects/my-project）：',
      defaultValue: decodeURIComponent(cur),
    });
    if (!input || !input.trim()) return;
    const candidate = input.trim();
    try {
      const check = await api('/api/list', { root: candidate, path: '', showHidden: state.showHidden });
      const merged = [...new Set([check.root, ...state.roots])];
      state.activeRoot = check.root;
      try { localStorage.setItem('ex_last_root', check.root); } catch {}
      await applyWorkspaces(merged);
      toast(`已切换到 ${check.rootName}`);
    } catch (err) {
      toast(`无法打开目录: ${err.message}`);
    }
  }

  async function applyWorkspaces(uris) {
    const clean = [...new Set((Array.isArray(uris) ? uris : []).filter(Boolean))];
    state.roots = clean;
    const sel = $('root-select');
    sel.innerHTML = '';
    if (clean.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '未检测到工作区';
      sel.appendChild(opt);
      state.activeRoot = '';
      $('tree-root').innerHTML = `
        <div class="tree-empty">
          <div style="margin-bottom:8px">当前对话未绑定工作区目录。</div>
          <button class="action-btn primary" id="btn-empty-open-dir">打开本地目录…</button>
        </div>
      `;
      $('btn-empty-open-dir')?.addEventListener('click', () => { void openCustomFolder(); });
      renderViewport();
      return;
    }
    for (const u of clean) {
      const opt = document.createElement('option');
      opt.value = u;
      opt.textContent = rootBaseName(u);
      sel.appendChild(opt);
    }
    if (!clean.includes(state.activeRoot)) {
      state.activeRoot = clean[0];
      state.expandedDirs = new Set(['']);
      state.dirCache.clear();
      state.fileIndex = [];
      state.fileIndexLoadedFor = '';
    }
    sel.value = state.activeRoot;
    try { localStorage.setItem('ex_last_root', state.activeRoot); } catch {}
    try {
      await loadDir('');
      renderTree();
      renderViewport();
    } catch (err) {
      $('tree-root').innerHTML = `
        <div class="tree-empty">
          <div style="color:#f87171;margin-bottom:8px">加载目录失败：${R.escapeHtml(err.message)}</div>
          <button class="action-btn" id="btn-retry-root">重试</button>
          <button class="action-btn" id="btn-pick-other-root" style="margin-left:6px">手动选目录</button>
        </div>
      `;
      $('btn-retry-root')?.addEventListener('click', () => { void applyWorkspaces(clean); });
      $('btn-pick-other-root')?.addEventListener('click', () => { void openCustomFolder(); });
      renderViewport();
    }
  }

  async function loadDir(relPath, force = false) {
    if (!state.activeRoot) return null;
    if (!force && state.dirCache.has(relPath)) return state.dirCache.get(relPath);
    const data = await api('/api/list', {
      root: state.activeRoot,
      path: relPath,
      showHidden: state.showHidden,
    });
    state.dirCache.set(relPath, data);
    return data;
  }

  async function ensureFileIndex(force = false) {
    if (!state.activeRoot) return [];
    const key = `${state.activeRoot}|${state.showHidden}`;
    if (!force && state.fileIndexLoadedFor === key && state.fileIndex.length > 0) {
      return state.fileIndex;
    }
    const res = await api('/api/index', { root: state.activeRoot, showHidden: state.showHidden });
    state.fileIndex = res.files || [];
    state.fileIndexLoadedFor = key;
    return state.fileIndex;
  }

  async function refreshTree() {
    state.dirCache.clear();
    state.fileIndexLoadedFor = '';
    const dirs = [...state.expandedDirs];
    for (const d of dirs) {
      try { await loadDir(d, true); } catch { state.expandedDirs.delete(d); }
    }
    renderTree();
  }

  function renderTree() {
    const container = $('tree-root');
    if (!state.activeRoot) return;
    const filter = $('tree-filter').value.trim().toLowerCase();
    const activeTab = getActiveTab();
    const activeRel = activeTab && activeTab.root === state.activeRoot ? activeTab.path : '';

    if (filter) {
      const matches = state.fileIndex
        .filter((f) => f.path.toLowerCase().includes(filter) || f.name.toLowerCase().includes(filter))
        .slice(0, 150);
      if (!matches.length) {
        container.innerHTML = '<div class="tree-empty">没有匹配的文件</div>';
        return;
      }
      container.innerHTML = matches.map((f) => `
        <div class="tree-row ${f.path === activeRel ? 'selected' : ''}" data-kind="file" data-path="${R.escapeHtml(f.path)}" style="padding-left:10px" title="${R.escapeHtml(f.path)}">
          ${badgeHtml('file', f.ext)}
          <span class="tree-name">${R.escapeHtml(f.name)} <span style="color:var(--ex-muted);font-size:11px">${R.escapeHtml(f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '')}</span></span>
          <button class="tree-row-hover-btn" data-copy-ref="${R.escapeHtml(f.path)}" title="复制 @路径">@</button>
        </div>
      `).join('');
      return;
    }

    const parts = [];
    function walk(dirPath, depth) {
      const cached = state.dirCache.get(dirPath);
      if (!cached) return;
      for (const entry of cached.entries) {
        const pad = 8 + depth * 14;
        const isDir = entry.kind === 'dir';
        const isOpen = isDir && state.expandedDirs.has(entry.path);
        const isSel = !isDir && entry.path === activeRel;
        parts.push(`
          <div class="tree-row ${isSel ? 'selected' : ''}" data-kind="${entry.kind}" data-path="${R.escapeHtml(entry.path)}" style="padding-left:${pad}px" title="${R.escapeHtml(entry.path)}">
            <span class="tree-chev">${isDir ? (isOpen ? '▾' : '▸') : ''}</span>
            ${badgeHtml(entry.kind, entry.ext)}
            <span class="tree-name">${R.escapeHtml(entry.name)}</span>
            <button class="tree-row-hover-btn" data-copy-ref="${R.escapeHtml(entry.path)}" title="复制 @路径">@</button>
          </div>
        `);
        if (isOpen) {
          walk(entry.path, depth + 1);
        }
      }
      if (cached.truncated) {
        parts.push(`<div class="tree-empty" style="padding-left:${18 + depth * 14}px">… 仅显示前 ${cached.entries.length} / ${cached.total} 项</div>`);
      }
    }
    walk('', 0);
    container.innerHTML = parts.length ? parts.join('') : '<div class="tree-empty">空目录</div>';
  }

  // ---------------- Tabs & File Loading ----------------
  async function openFile(relPath, opts = {}) {
    if (!state.activeRoot || !relPath) return;
    const root = opts.root || state.activeRoot;
    const id = tabKey(root, relPath);
    let tab = state.tabs.find((t) => t.id === id);

    if (tab && !opts.reload) {
      state.activeTabId = id;
      state.jumpLine = opts.line || null;
      renderAll();
      scrollToJumpLine();
      return;
    }

    try {
      const data = await api('/api/read', { root, path: relPath });
      const defaultMode =
        data.kind === 'markdown' ? 'preview' :
        data.kind === 'table' ? 'table' :
        data.kind === 'text' ? 'code' :
        data.kind;

      let blobUrl = null;
      if (data.kind === 'image' || data.kind === 'pdf') {
        const blob = await apiBlob('/api/raw', { root, path: relPath });
        revokeTabBlob(id);
        blobUrl = URL.createObjectURL(blob);
        state.blobUrls.set(id, blobUrl);
      }

      const nextTab = {
        id,
        root,
        path: data.path,
        absPath: data.absPath,
        name: data.name,
        ext: data.ext,
        kind: data.kind,
        size: data.size,
        mtimeMs: data.mtimeMs,
        editable: Boolean(data.editable),
        truncated: Boolean(data.truncated),
        content: data.content ?? '',
        originalContent: data.content ?? '',
        dirty: false,
        mode: tab ? tab.mode : defaultMode,
        wrap: tab ? tab.wrap : false,
        diskChanged: false,
        blobUrl,
        zoom: 1,
        tables: data.tables || [],
        sqliteActiveTable: data.tables?.[0]?.name || '',
        sqliteRows: null,
        sqliteCols: null,
        sqliteSql: '',
        sqliteError: '',
        slides: data.slides || [],
        tableFilter: '',
        note: data.note || '',
      };

      if (tab) {
        const idx = state.tabs.indexOf(tab);
        state.tabs[idx] = nextTab;
      } else {
        state.tabs.push(nextTab);
      }
      state.activeTabId = id;
      state.selectedLines = null;
      state.jumpLine = opts.line || null;

      if (nextTab.kind === 'sqlite' && nextTab.sqliteActiveTable) {
        void runSqliteQuery(nextTab, { table: nextTab.sqliteActiveTable });
      }
      renderAll();
      scrollToJumpLine();
    } catch (err) {
      toast(`打开失败: ${err.message}`);
    }
  }

  function revokeTabBlob(id) {
    const prev = state.blobUrls.get(id);
    if (prev) {
      URL.revokeObjectURL(prev);
      state.blobUrls.delete(id);
    }
  }

  async function closeTab(id) {
    const idx = state.tabs.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const tab = state.tabs[idx];
    if (tab.dirty) {
      const ok = await uiDialog({
        title: '关闭未保存文件',
        message: `「${tab.name}」有未保存的修改，确定放弃修改并关闭？`,
        danger: true,
      });
      if (!ok) return;
    }
    revokeTabBlob(id);
    state.tabs.splice(idx, 1);
    if (state.activeTabId === id) {
      const next = state.tabs[idx] || state.tabs[idx - 1] || null;
      state.activeTabId = next ? next.id : null;
    }
    state.selectedLines = null;
    renderAll();
  }

  async function saveActiveTab(force = false) {
    const tab = getActiveTab();
    if (!tab || !tab.editable) return;
    try {
      const res = await api('/api/write', {
        root: tab.root,
        path: tab.path,
        content: tab.content,
        expectedMtimeMs: tab.mtimeMs,
        force,
      });
      if (res.conflict) {
        tab.diskChanged = true;
        renderDiskBanner();
        toast('文件在磁盘上已被外部修改，请先选择重载或覆盖保存');
        return;
      }
      tab.mtimeMs = res.mtimeMs;
      tab.size = res.size;
      tab.originalContent = tab.content;
      tab.dirty = false;
      tab.diskChanged = false;
      renderTabs();
      renderToolbar();
      renderDiskBanner();
      toast(`已保存 ${tab.name}`);
    } catch (err) {
      toast(`保存失败: ${err.message}`);
    }
  }

  async function checkActiveTabDiskSync() {
    const tab = getActiveTab();
    if (!tab || !['markdown', 'text', 'table'].includes(tab.kind)) return;
    try {
      const fresh = await api('/api/read', { root: tab.root, path: tab.path });
      if (Math.abs(fresh.mtimeMs - tab.mtimeMs) > 10) {
        if (!tab.dirty) {
          tab.content = fresh.content ?? '';
          tab.originalContent = tab.content;
          tab.mtimeMs = fresh.mtimeMs;
          tab.size = fresh.size;
          renderOutline();
          renderViewport();
          toast(`已自动同步最新内容: ${tab.name}`);
        } else {
          tab.diskChanged = true;
          renderDiskBanner();
        }
      }
    } catch {}
  }

  async function runSqliteQuery(tab, { table = '', sql = '' }) {
    tab.sqliteError = '';
    try {
      const res = await api('/api/sqlite/query', {
        root: tab.root,
        path: tab.path,
        table,
        sql,
        limit: 200,
      });
      if (table) tab.sqliteActiveTable = table;
      tab.sqliteRows = res.rows || [];
      tab.sqliteCols = res.columns || null;
      if (getActiveTab()?.id === tab.id) renderViewport();
    } catch (err) {
      tab.sqliteError = err.message;
      if (getActiveTab()?.id === tab.id) renderViewport();
    }
  }

  // ---------------- Renderers ----------------
  function renderAll() {
    renderTree();
    renderTabs();
    renderToolbar();
    renderDiskBanner();
    renderOutline();
    renderViewport();
    const active = getActiveTab();
    window.sidecar?.ui?.setTabTitle?.(active ? `${active.name} · Explorer` : 'Explorer');
  }

  function renderTabs() {
    const bar = $('tab-bar');
    bar.innerHTML = state.tabs.map((t) => `
      <div class="tab ${t.id === state.activeTabId ? 'active' : ''}" data-tab-id="${R.escapeHtml(t.id)}" title="${R.escapeHtml(t.path)}">
        ${badgeHtml('file', t.ext)}
        <span class="tab-title">${R.escapeHtml(t.name)}</span>
        ${t.dirty ? '<span class="tab-dirty" title="未保存"></span>' : ''}
        <button class="tab-close" data-close-tab="${R.escapeHtml(t.id)}" title="关闭">×</button>
      </div>
    `).join('');
  }

  function renderToolbar() {
    const tab = getActiveTab();
    const tb = $('toolbar');
    if (!tab) { tb.hidden = true; return; }
    tb.hidden = false;

    const segs = [rootBaseName(tab.root), ...tab.path.split('/')];
    $('breadcrumbs').innerHTML = segs.map((s, idx) => {
      const isLast = idx === segs.length - 1;
      const sep = idx === 0 ? '' : '<span class="crumb-sep">›</span>';
      return `${sep}<span class="${isLast ? 'crumb-leaf' : ''}">${R.escapeHtml(s)}</span>`;
    }).join('') + `<span style="margin-left:8px;opacity:0.65">${formatSize(tab.size)}</span>`;

    const modes = $('view-modes');
    if (tab.kind === 'markdown') {
      modes.hidden = false;
      modes.innerHTML = [
        ['preview', '预览'],
        ['edit', '源码'],
        ['split', '分栏'],
      ].map(([m, label]) => `<button class="seg-btn ${tab.mode === m ? 'active' : ''}" data-mode="${m}">${label}</button>`).join('');
    } else if (tab.kind === 'text') {
      modes.hidden = false;
      const btns = [['code', '代码']];
      if (tab.editable) btns.push(['edit', '编辑']);
      modes.innerHTML = btns.map(([m, label]) => `<button class="seg-btn ${tab.mode === m ? 'active' : ''}" data-mode="${m}">${label}</button>`).join('') +
        `<button class="seg-btn ${tab.wrap ? 'active' : ''}" data-toggle-wrap="1" title="自动换行">换行</button>`;
    } else if (tab.kind === 'table') {
      modes.hidden = false;
      const btns = [['table', '表格'], ['code', '源码']];
      if (tab.editable) btns.push(['edit', '编辑']);
      modes.innerHTML = btns.map(([m, label]) => `<button class="seg-btn ${tab.mode === m ? 'active' : ''}" data-mode="${m}">${label}</button>`).join('');
    } else {
      modes.hidden = true;
      modes.innerHTML = '';
    }

    $('btn-save').hidden = !(tab.editable && tab.dirty);
  }

  function renderDiskBanner() {
    const tab = getActiveTab();
    const banner = $('disk-banner');
    if (!tab || !tab.diskChanged) { banner.hidden = true; return; }
    banner.hidden = false;
    $('disk-banner-text').textContent = `「${tab.name}」在磁盘上已被外部更新（例如 Agent 修改了该文件）。`;
  }

  function renderOutline() {
    const tab = getActiveTab();
    const list = $('outline-list');
    const count = $('outline-count');
    if (!tab || !['markdown', 'text'].includes(tab.kind)) {
      count.textContent = '0';
      list.innerHTML = '<div class="tree-empty">当前文件无大纲</div>';
      return;
    }
    const items = R.extractOutline(tab.kind, tab.ext, tab.content);
    count.textContent = String(items.length);
    if (!items.length) {
      list.innerHTML = '<div class="tree-empty">未检测到标题或符号</div>';
      return;
    }
    list.innerHTML = items.map((it) => `
      <div class="outline-item" data-outline-line="${it.line}" data-outline-id="${R.escapeHtml(it.id || '')}" style="padding-left:${8 + (it.level - 1) * 12}px" title="L${it.line} ${R.escapeHtml(it.label)}">
        <span class="outline-tag">${R.escapeHtml(it.tag)}</span>
        <span>${R.escapeHtml(it.label)}</span>
      </div>
    `).join('');
  }

  function renderViewport() {
    const vp = $('viewport');
    const tab = getActiveTab();
    if (!tab) {
      const rootData = state.dirCache.get('');
      const quickFiles = (rootData?.entries || []).filter((e) => e.kind === 'file').slice(0, 8);
      const quickHtml = quickFiles.length
        ? `<div class="empty-tips" style="margin-top:10px;max-width:560px">${quickFiles.map((f) => `<button class="kbd-pill" data-open-rel="${R.escapeHtml(f.path)}">${R.escapeHtml(f.name)}</button>`).join('')}</div>`
        : '';
      vp.innerHTML = `
        <div class="empty-state">
          <div class="empty-title">${state.activeRoot ? R.escapeHtml(rootBaseName(state.activeRoot)) : 'Workspace Explorer'}</div>
          <div>点击左侧文件树打开文档，或在下方快速进入根目录文件。</div>
          <div class="empty-tips">
            <button class="kbd-pill" data-action="quick-open">⌘P 快速打开文件</button>
            <button class="kbd-pill" data-action="search">⌘⇧F 全局内容搜索</button>
            <button class="kbd-pill" data-action="open-folder">📁 切换目录</button>
          </div>
          ${quickHtml}
        </div>
      `;
      return;
    }

    if (tab.kind === 'markdown') {
      if (tab.mode === 'preview') {
        vp.innerHTML = `<article class="md-wrap">${R.renderMarkdown(tab.content)}</article>`;
        hydrateMarkdownImages(vp, tab);
      } else if (tab.mode === 'edit') {
        renderEditorInto(vp, tab);
      } else {
        vp.innerHTML = '<div class="split-view"><div class="split-pane" id="split-edit"></div><div class="split-pane" id="split-preview"></div></div>';
        renderEditorInto($('split-edit'), tab, () => {
          const sp = $('split-preview');
          if (sp) {
            sp.innerHTML = `<article class="md-wrap">${R.renderMarkdown(tab.content)}</article>`;
            hydrateMarkdownImages(sp, tab);
          }
        });
        const sp = $('split-preview');
        sp.innerHTML = `<article class="md-wrap">${R.renderMarkdown(tab.content)}</article>`;
        hydrateMarkdownImages(sp, tab);
      }
      return;
    }

    if (tab.kind === 'text' || (tab.kind === 'table' && tab.mode !== 'table')) {
      if (tab.mode === 'edit') {
        renderEditorInto(vp, tab);
      } else {
        renderCodeViewer(vp, tab);
      }
      return;
    }

    if (tab.kind === 'table') {
      renderTableViewer(vp, tab);
      return;
    }

    if (tab.kind === 'sqlite') {
      renderSqliteViewer(vp, tab);
      return;
    }

    if (tab.kind === 'pptx') {
      renderPptxViewer(vp, tab);
      return;
    }

    if (tab.kind === 'image') {
      vp.innerHTML = `
        <div class="image-view">
          <div class="table-subbar">
            <button class="action-btn" data-zoom="out">缩小</button>
            <button class="action-btn" data-zoom="reset">适应 / 100%</button>
            <button class="action-btn" data-zoom="in">放大</button>
            <span id="img-dims" style="color:var(--ex-muted);font-size:12px"></span>
          </div>
          <div class="image-stage">
            <img id="preview-img" src="${tab.blobUrl}" alt="${R.escapeHtml(tab.name)}" style="transform:scale(${tab.zoom});transform-origin:center" />
          </div>
        </div>
      `;
      const img = $('preview-img');
      img?.addEventListener('load', () => {
        const dims = $('img-dims');
        if (dims) dims.textContent = `${img.naturalWidth} × ${img.naturalHeight} px · ${formatSize(tab.size)}`;
      });
      return;
    }

    if (tab.kind === 'pdf') {
      vp.innerHTML = `<iframe class="pdf-frame" src="${tab.blobUrl}" title="${R.escapeHtml(tab.name)}"></iframe>`;
      return;
    }

    vp.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">${R.escapeHtml(tab.name)}</div>
        <div>${R.escapeHtml(tab.note || `二进制文件 (${formatSize(tab.size)})，不支持直接文本预览。`)}</div>
        <div class="empty-tips">
          <button class="kbd-pill" data-open-sys="1">用系统默认应用打开</button>
          <button class="kbd-pill" data-reveal-sys="1">在 Finder 中显示</button>
        </div>
      </div>
    `;
  }

  function hydrateMarkdownImages(container, tab) {
    const baseDir = tab.path.includes('/') ? tab.path.slice(0, tab.path.lastIndexOf('/')) : '';
    container.querySelectorAll('img[data-rel-src]').forEach(async (img) => {
      const rel = img.getAttribute('data-rel-src') || '';
      const resolved = resolveRelativePath(baseDir, rel);
      try {
        const blob = await apiBlob('/api/raw', { root: tab.root, path: resolved });
        img.src = URL.createObjectURL(blob);
      } catch {}
    });
  }

  function resolveRelativePath(baseDir, target) {
    const clean = String(target || '').split('#')[0].split('?')[0];
    if (clean.startsWith('/')) return clean.slice(1);
    const segs = (baseDir ? baseDir.split('/') : []).concat(clean.split('/'));
    const out = [];
    for (const s of segs) {
      if (!s || s === '.') continue;
      if (s === '..') out.pop();
      else out.push(s);
    }
    return out.join('/');
  }

  function renderCodeViewer(container, tab) {
    const lines = tab.content.split(/\r?\n/);
    const fam = R.langFamily(tab.ext);
    const sel = state.selectedLines && state.selectedLines.tabId === tab.id ? state.selectedLines : null;
    const minL = sel ? Math.min(sel.start, sel.end) : -1;
    const maxL = sel ? Math.max(sel.start, sel.end) : -1;
    const truncNote = tab.truncated
      ? `<div class="banner"><span>文件超过 2 MB，当前仅只读预览前 512 KB。</span></div>`
      : '';

    const html = lines.map((raw, idx) => {
      const n = idx + 1;
      const isSel = n >= minL && n <= maxL;
      const isJump = state.jumpLine === n;
      return `<div class="code-line ${isSel ? 'selected' : ''} ${isJump ? 'jump-hit' : ''}" data-line="${n}"><span class="line-num" data-line-num="${n}">${n}</span><span class="line-text">${R.highlightLine(raw, fam) || ' '}</span></div>`;
    }).join('');

    const pill = sel
      ? `<button class="floating-quote-pill" id="btn-float-quote">💬 引用 L${minL}${maxL !== minL ? '-L' + maxL : ''} 到对话</button>`
      : '';

    container.innerHTML = `${truncNote}<div class="code-viewer ${tab.wrap ? 'wrap' : ''}">${html}</div>${pill}`;
  }

  function renderEditorInto(container, tab, onLiveChange) {
    const linesCount = tab.content.split(/\r?\n/).length;
    const nums = Array.from({ length: linesCount }, (_, i) => i + 1).join('\n');
    container.innerHTML = `
      <div class="editor-wrap">
        <pre class="editor-gutter" id="ed-gutter">${nums}</pre>
        <textarea class="editor-textarea" id="ed-area" spellcheck="false"></textarea>
      </div>
    `;
    const area = container.querySelector('#ed-area');
    const gutter = container.querySelector('#ed-gutter');
    area.value = tab.content;

    area.addEventListener('scroll', () => { gutter.scrollTop = area.scrollTop; });
    area.addEventListener('input', () => {
      tab.content = area.value;
      tab.dirty = tab.content !== tab.originalContent;
      const lc = tab.content.split(/\r?\n/).length;
      gutter.textContent = Array.from({ length: lc }, (_, i) => i + 1).join('\n');
      renderTabs();
      renderToolbar();
      renderOutline();
      if (onLiveChange) onLiveChange();
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = area.selectionStart;
        const end = area.selectionEnd;
        area.setRangeText('  ', start, end, 'end');
        area.dispatchEvent(new Event('input'));
      }
    });
  }

  function renderTableViewer(container, tab) {
    const parsed = R.parseTableData(tab.content, tab.ext);
    const q = (tab.tableFilter || '').trim().toLowerCase();
    const filtered = q
      ? parsed.rows.filter((r) => r.some((c) => String(c).toLowerCase().includes(q)))
      : parsed.rows;
    const shown = filtered.slice(0, 500);

    container.innerHTML = `
      <div class="table-view">
        <div class="table-subbar">
          <input id="csv-filter" class="input-sm" style="max-width:260px" type="search" placeholder="筛选表格行…" value="${R.escapeHtml(tab.tableFilter)}" />
          <span style="font-size:12px;color:var(--ex-muted)">显示 ${shown.length} / ${filtered.length} 行 · ${parsed.headers.length} 列${tab.truncated ? '（已截断前 512 KB）' : ''}</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr>${parsed.headers.map((h) => `<th>${R.escapeHtml(h)}</th>`).join('')}</tr></thead>
            <tbody>${shown.map((r) => `<tr>${parsed.headers.map((_, i) => `<td>${R.escapeHtml(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      </div>
    `;
    const input = $('csv-filter');
    input?.addEventListener('input', () => {
      tab.tableFilter = input.value;
      renderTableViewer(container, tab);
      const nextInput = $('csv-filter');
      if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length); }
    });
  }

  function renderSqliteViewer(container, tab) {
    const tablesHtml = tab.tables.length
      ? tab.tables.map((t) => `
          <div class="sqlite-table-item ${t.name === tab.sqliteActiveTable ? 'active' : ''}" data-sql-table="${R.escapeHtml(t.name)}">
            <span>${t.type === 'view' ? '👁 ' : '▦ '}${R.escapeHtml(t.name)}</span>
            <span class="sqlite-count">${t.count != null ? t.count.toLocaleString() : t.type}</span>
          </div>
        `).join('')
      : '<div class="tree-empty">无数据表</div>';

    let bodyHtml = '<div class="empty-state">请选择左侧数据表或运行只读 SELECT 查询</div>';
    if (tab.sqliteError) {
      bodyHtml = `<div class="empty-state" style="color:#f87171">${R.escapeHtml(tab.sqliteError)}</div>`;
    } else if (Array.isArray(tab.sqliteRows)) {
      const cols = tab.sqliteRows.length
        ? Object.keys(tab.sqliteRows[0])
        : (tab.sqliteCols || []).map((c) => c.name);
      bodyHtml = tab.sqliteRows.length
        ? `<table class="data-table"><thead><tr>${cols.map((c) => `<th>${R.escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${tab.sqliteRows.map((row) => `<tr>${cols.map((c) => `<td>${R.escapeHtml(row[c] ?? 'NULL')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
        : '<div class="empty-state">查询结果为空（0 行）</div>';
    }

    container.innerHTML = `
      <div class="sqlite-layout">
        <div class="sqlite-tables">${tablesHtml}</div>
        <div class="sqlite-main">
          <div class="sql-bar">
            <input id="sql-query-input" class="sql-input" placeholder="输入只读 SQL（如 SELECT * FROM 表名 LIMIT 50）" value="${R.escapeHtml(tab.sqliteSql)}" />
            <button id="sql-run-btn" class="action-btn primary">只读查询</button>
          </div>
          <div class="table-scroll">${bodyHtml}</div>
        </div>
      </div>
    `;
  }

  function renderPptxViewer(container, tab) {
    const cards = tab.slides.map((s) => `
      <section class="slide-card">
        <div class="slide-num">SLIDE ${s.index}</div>
        <div class="slide-title">${R.escapeHtml(s.title)}</div>
        ${s.texts.length > 1 ? `<ul class="slide-bullets">${s.texts.slice(1).map((t) => `<li>${R.escapeHtml(t)}</li>`).join('')}</ul>` : ''}
        ${s.notes?.length ? `<div class="slide-notes"><strong>备注：</strong>${R.escapeHtml(s.notes.join(' '))}</div>` : ''}
      </section>
    `).join('');
    container.innerHTML = `
      <div class="pptx-wrap">
        <div class="pptx-header">
          <div><strong>${R.escapeHtml(tab.name)}</strong> · 共 ${tab.slides.length} 页幻灯片文本大纲</div>
          <div style="display:flex;gap:6px">
            <button class="action-btn primary" data-open-sys="1">用 Keynote / PowerPoint 打开</button>
            <button class="action-btn" data-reveal-sys="1">Finder 定位</button>
          </div>
        </div>
        ${cards || '<div class="tree-empty">未提取到文本内容</div>'}
      </div>
    `;
  }

  function scrollToJumpLine() {
    if (!state.jumpLine) return;
    const el = $('viewport').querySelector(`.code-line[data-line="${state.jumpLine}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  }

  // ---------------- Search ----------------
  async function runSearch() {
    const query = $('search-input').value.trim();
    const meta = $('search-meta');
    const out = $('search-results');
    if (!state.activeRoot || !query) {
      meta.textContent = '输入关键词回车搜索';
      out.innerHTML = '';
      return;
    }
    meta.textContent = '搜索中…';
    try {
      const res = await api('/api/search', {
        root: state.activeRoot,
        query,
        caseSensitive: state.searchCase,
        regex: state.searchRegex,
      });
      meta.textContent = `找到 ${res.totalMatches} 处匹配（${res.results.length} 个文件${res.truncated ? '，已达上限' : ''}）`;
      if (!res.results.length) {
        out.innerHTML = '<div class="tree-empty">无匹配结果</div>';
        return;
      }
      out.innerHTML = res.results.map((g) => `
        <div class="search-file-group">
          <div class="search-file-head" data-search-file="${R.escapeHtml(g.path)}">
            <span>${R.escapeHtml(g.name)}</span>
            <span class="search-file-path">${R.escapeHtml(g.path)}</span>
          </div>
          ${g.matches.map((m) => `
            <div class="search-hit" data-search-file="${R.escapeHtml(g.path)}" data-search-line="${m.line}">
              <span class="search-line-no">${m.line}</span>${R.escapeHtml(m.preview.trim())}
            </div>
          `).join('')}
        </div>
      `).join('');
    } catch (err) {
      meta.textContent = `搜索出错: ${err.message}`;
    }
  }

  // ---------------- Quick Open (Cmd+P) ----------------
  async function openQuickOpen() {
    if (!state.activeRoot) return;
    $('quick-open').hidden = false;
    const input = $('quick-open-input');
    input.value = '';
    input.focus();
    await ensureFileIndex();
    renderQuickOpenList('');
  }

  function renderQuickOpenList(query) {
    const q = query.trim().toLowerCase();
    const scored = [];
    for (const f of state.fileIndex) {
      if (!q) {
        scored.push({ f, score: 0 });
      } else {
        const nameL = f.name.toLowerCase();
        const pathL = f.path.toLowerCase();
        if (nameL === q) scored.push({ f, score: 100 });
        else if (nameL.startsWith(q)) scored.push({ f, score: 80 });
        else if (nameL.includes(q)) scored.push({ f, score: 60 });
        else if (pathL.includes(q)) scored.push({ f, score: 40 });
      }
    }
    scored.sort((a, b) => b.score - a.score || a.f.path.length - b.f.path.length);
    state.quickOpenItems = scored.slice(0, 60).map((s) => s.f);
    state.quickOpenIdx = 0;
    paintQuickOpen();
  }

  function paintQuickOpen() {
    const list = $('quick-open-list');
    if (!state.quickOpenItems.length) {
      list.innerHTML = '<div class="tree-empty">无匹配文件</div>';
      return;
    }
    list.innerHTML = state.quickOpenItems.map((f, idx) => `
      <div class="quick-open-item ${idx === state.quickOpenIdx ? 'active' : ''}" data-qo-idx="${idx}">
        ${badgeHtml('file', f.ext)}
        <span>${R.escapeHtml(f.name)}</span>
        <span class="quick-open-path">${R.escapeHtml(f.path)}</span>
      </div>
    `).join('');
  }

  // ---------------- In-file Find (Cmd+F) ----------------
  function openFindBar() {
    if (!getActiveTab()) return;
    $('find-bar').hidden = false;
    const input = $('find-input');
    input.focus();
    input.select();
  }

  function runInFileFind(dir = 0) {
    const tab = getActiveTab();
    const q = $('find-input').value;
    if (!tab || !q) {
      $('find-count').textContent = '0 / 0';
      return;
    }
    const ed = $('viewport').querySelector('#ed-area');
    if (ed) {
      const hay = ed.value.toLowerCase();
      const needle = q.toLowerCase();
      const positions = [];
      let pos = 0;
      while ((pos = hay.indexOf(needle, pos)) !== -1) {
        positions.push(pos);
        pos += needle.length;
      }
      if (!positions.length) { $('find-count').textContent = '0 / 0'; return; }
      state.findIdx = (state.findIdx + dir + positions.length) % positions.length;
      const start = positions[state.findIdx];
      ed.focus();
      ed.setSelectionRange(start, start + q.length);
      $('find-count').textContent = `${state.findIdx + 1} / ${positions.length}`;
      return;
    }

    const lines = tab.content.split(/\r?\n/);
    const needle = q.toLowerCase();
    const hits = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) hits.push(i + 1);
    }
    if (!hits.length) { $('find-count').textContent = '0 / 0'; return; }
    state.findIdx = (state.findIdx + dir + hits.length) % hits.length;
    const targetLine = hits[state.findIdx];
    $('find-count').textContent = `${state.findIdx + 1} / ${hits.length}`;
    if (tab.mode === 'code') {
      state.jumpLine = targetLine;
      renderViewport();
      scrollToJumpLine();
    } else {
      window.find(q, false, dir < 0, true);
    }
  }

  // ---------------- Quote to Chat ----------------
  function openQuoteModal() {
    const tab = getActiveTab();
    if (!tab) return;
    let selection = '';
    let rangeLabel = '';
    const sel = state.selectedLines && state.selectedLines.tabId === tab.id ? state.selectedLines : null;
    if (sel && tab.content) {
      const a = Math.min(sel.start, sel.end);
      const b = Math.max(sel.start, sel.end);
      selection = tab.content.split(/\r?\n/).slice(a - 1, b).join('\n');
      rangeLabel = a === b ? `#L${a}` : `#L${a}-L${b}`;
    } else {
      const domSel = window.getSelection()?.toString()?.trim();
      if (domSel) selection = domSel;
    }
    state.quotePayload = { tab, selection, rangeLabel };
    $('quote-target').textContent = `引用 @${tab.path}${rangeLabel}`;
    $('quote-snippet').textContent = selection || `整个文件：${tab.path}`;
    $('quote-comment').value = '';
    $('quote-modal').hidden = false;
    $('quote-comment').focus();
  }

  // ---------------- Context Menu ----------------
  function showContextMenu(x, y, relPath, kind) {
    const menu = $('ctx-menu');
    const isDir = kind === 'dir';
    menu.innerHTML = `
      ${!isDir ? `<button class="ctx-item" data-ctx="open">打开文件</button>` : ''}
      <button class="ctx-item" data-ctx="copy-ref">复制 @相对路径</button>
      <button class="ctx-item" data-ctx="copy-abs">复制绝对路径</button>
      <div class="ctx-sep"></div>
      ${isDir ? `<button class="ctx-item" data-ctx="new-file">在此新建文件…</button><button class="ctx-item" data-ctx="new-dir">在此新建文件夹…</button><div class="ctx-sep"></div>` : ''}
      <button class="ctx-item" data-ctx="rename">重命名…</button>
      <button class="ctx-item" data-ctx="reveal">在 Finder 中显示</button>
      <div class="ctx-sep"></div>
      <button class="ctx-item danger" data-ctx="delete">删除</button>
    `;
    menu.dataset.path = relPath;
    menu.dataset.kind = kind;
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(x, window.innerWidth - rect.width - 8)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - rect.height - 8)}px`;
  }

  async function handleCreate(kind, baseDir = '') {
    if (!state.activeRoot) { toast('请先选择一个工作区目录'); return; }
    const raw = await uiDialog({
      title: kind === 'dir' ? '新建文件夹' : '新建文件',
      message: kind === 'dir' ? '输入新文件夹相对路径：' : '输入新文件相对路径（如 notes/todo.md）：',
      defaultValue: baseDir ? `${baseDir}/` : '',
    });
    if (!raw || !raw.trim()) return;
    try {
      const res = await api('/api/create', { root: state.activeRoot, path: raw.trim(), kind });
      if (baseDir) state.expandedDirs.add(baseDir);
      await refreshTree();
      if (kind === 'file') await openFile(res.path);
      toast(`已创建 ${res.path}`);
    } catch (err) {
      toast(`创建失败: ${err.message}`);
    }
  }

  // ---------------- Event Wiring ----------------
  function setSidebarMode(mode) {
    state.sidebarMode = mode;
    $('mode-files').classList.toggle('active', mode === 'files');
    $('mode-search').classList.toggle('active', mode === 'search');
    $('pane-files').hidden = mode !== 'files';
    $('pane-search').hidden = mode !== 'search';
    if (mode === 'search') $('search-input').focus();
  }

  function setSidebarCollapsed(collapsed) {
    state.sidebarCollapsed = collapsed;
    $('sidebar').classList.toggle('collapsed', collapsed);
    $('splitter').hidden = collapsed;
    $('btn-expand-sidebar').hidden = !collapsed;
    try { localStorage.setItem('ex_sb_collapsed', collapsed ? '1' : '0'); } catch {}
  }

  function bindEvents() {
    $('mode-files').addEventListener('click', () => setSidebarMode('files'));
    $('mode-search').addEventListener('click', () => setSidebarMode('search'));
    $('btn-toggle-sidebar').addEventListener('click', () => setSidebarCollapsed(true));
    $('btn-expand-sidebar').addEventListener('click', () => setSidebarCollapsed(false));
    $('btn-quick-open').addEventListener('click', openQuickOpen);
    $('btn-tab-add').addEventListener('click', openQuickOpen);

    $('root-select').addEventListener('change', async (e) => {
      state.activeRoot = e.target.value;
      state.expandedDirs = new Set(['']);
      state.dirCache.clear();
      state.fileIndexLoadedFor = '';
      await loadDir('');
      renderTree();
    });

    $('btn-open-folder').addEventListener('click', () => { void openCustomFolder(); });
    $('btn-new-file').addEventListener('click', () => { void handleCreate('file'); });
    $('btn-new-dir').addEventListener('click', () => { void handleCreate('dir'); });
    $('btn-refresh-tree').addEventListener('click', async () => { await refreshTree(); toast('目录已刷新'); });
    $('btn-collapse-all').addEventListener('click', () => { state.expandedDirs = new Set(['']); renderTree(); });
    $('btn-toggle-hidden').addEventListener('click', async () => {
      state.showHidden = !state.showHidden;
      $('btn-toggle-hidden').classList.toggle('active', state.showHidden);
      await refreshTree();
    });

    $('tree-filter').addEventListener('input', async () => {
      if ($('tree-filter').value.trim()) await ensureFileIndex();
      renderTree();
    });

    $('outline-toggle').addEventListener('click', () => {
      $('outline-panel').classList.toggle('collapsed');
    });

    $('outline-list').addEventListener('click', (e) => {
      const item = e.target.closest('.outline-item');
      if (!item) return;
      const tab = getActiveTab();
      if (!tab) return;
      const id = item.dataset.outlineId;
      const line = Number(item.dataset.outlineLine);
      if (tab.kind === 'markdown' && (tab.mode === 'preview' || tab.mode === 'split') && id) {
        const el = $('viewport').querySelector(`[id="${CSS.escape(id)}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (line) {
        state.jumpLine = line;
        if (tab.mode === 'code') {
          renderViewport();
          scrollToJumpLine();
        } else {
          const ed = $('viewport').querySelector('#ed-area');
          if (ed) {
            const pos = tab.content.split(/\r?\n/).slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
            ed.focus();
            ed.setSelectionRange(pos, pos);
          }
        }
      }
    });

    // Tree click & contextmenu
    $('tree-root').addEventListener('click', async (e) => {
      const copyBtn = e.target.closest('[data-copy-ref]');
      if (copyBtn) {
        e.stopPropagation();
        await copyText(`@${copyBtn.dataset.copyRef}`, `已复制 @${copyBtn.dataset.copyRef}`);
        return;
      }
      const row = e.target.closest('.tree-row');
      if (!row) return;
      const relPath = row.dataset.path;
      const kind = row.dataset.kind;
      if (kind === 'dir') {
        if (state.expandedDirs.has(relPath)) {
          state.expandedDirs.delete(relPath);
        } else {
          state.expandedDirs.add(relPath);
          await loadDir(relPath);
        }
        renderTree();
      } else {
        await openFile(relPath);
      }
    });

    $('tree-root').addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.tree-row');
      if (!row) return;
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, row.dataset.path, row.dataset.kind);
    });

    $('ctx-menu').addEventListener('click', async (e) => {
      const btn = e.target.closest('.ctx-item');
      if (!btn) return;
      const menu = $('ctx-menu');
      const relPath = menu.dataset.path;
      const action = btn.dataset.ctx;
      menu.hidden = true;
      if (action === 'open') await openFile(relPath);
      else if (action === 'copy-ref') await copyText(`@${relPath}`, `已复制 @${relPath}`);
      else if (action === 'copy-abs') {
        const cleanRoot = state.activeRoot.replace(/^file:\/\//, '').replace(/\/+$/, '');
        await copyText(`${decodeURIComponent(cleanRoot)}/${relPath}`, '已复制绝对路径');
      }
      else if (action === 'new-file') await handleCreate('file', relPath);
      else if (action === 'new-dir') await handleCreate('dir', relPath);
      else if (action === 'rename') {
        const next = await uiDialog({
          title: '重命名',
          message: '输入新的相对路径：',
          defaultValue: relPath,
        });
        if (next && next.trim() && next.trim() !== relPath) {
          try {
            await api('/api/rename', { root: state.activeRoot, oldPath: relPath, newPath: next.trim() });
            await refreshTree();
            toast('已重命名');
          } catch (err) { toast(`重命名失败: ${err.message}`); }
        }
      } else if (action === 'reveal') {
        try { await api('/api/open-system', { root: state.activeRoot, path: relPath, reveal: true }); }
        catch (err) { toast(err.message); }
      } else if (action === 'delete') {
        const ok = await uiDialog({
          title: '确认删除',
          message: `确定永久删除「${relPath}」？此操作不经过废纸篓且不可撤销。`,
          danger: true,
        });
        if (ok) {
          try {
            await api('/api/delete', { root: state.activeRoot, path: relPath });
            await closeTab(tabKey(state.activeRoot, relPath));
            await refreshTree();
            toast('已删除');
          } catch (err) { toast(`删除失败: ${err.message}`); }
        }
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#ctx-menu')) $('ctx-menu').hidden = true;
    });

    // Search pane
    $('search-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') runSearch(); });
    $('search-case').addEventListener('click', () => {
      state.searchCase = !state.searchCase;
      $('search-case').classList.toggle('active', state.searchCase);
      if ($('search-input').value.trim()) runSearch();
    });
    $('search-regex').addEventListener('click', () => {
      state.searchRegex = !state.searchRegex;
      $('search-regex').classList.toggle('active', state.searchRegex);
      if ($('search-input').value.trim()) runSearch();
    });
    $('search-results').addEventListener('click', async (e) => {
      const hit = e.target.closest('[data-search-file]');
      if (!hit) return;
      const line = hit.dataset.searchLine ? Number(hit.dataset.searchLine) : null;
      await openFile(hit.dataset.searchFile, { line });
    });

    // Tabs
    $('tab-bar').addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-close-tab]');
      if (closeBtn) { e.stopPropagation(); closeTab(closeBtn.dataset.closeTab); return; }
      const tabEl = e.target.closest('.tab');
      if (!tabEl) return;
      state.activeTabId = tabEl.dataset.tabId;
      state.selectedLines = null;
      state.jumpLine = null;
      renderAll();
    });
    $('tab-bar').addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const tabEl = e.target.closest('.tab');
      if (tabEl) closeTab(tabEl.dataset.tabId);
    });

    // Toolbar
    $('view-modes').addEventListener('click', (e) => {
      const tab = getActiveTab();
      if (!tab) return;
      const wrapBtn = e.target.closest('[data-toggle-wrap]');
      if (wrapBtn) { tab.wrap = !tab.wrap; renderToolbar(); renderViewport(); return; }
      const btn = e.target.closest('[data-mode]');
      if (!btn) return;
      tab.mode = btn.dataset.mode;
      renderToolbar();
      renderViewport();
    });

    $('btn-quote').addEventListener('click', openQuoteModal);
    $('btn-open-native').addEventListener('click', () => {
      const tab = getActiveTab();
      if (!tab) return;
      if (window.sidecar?.ui?.toggleAuxPane) {
        window.sidecar.ui.toggleAuxPane({ tabType: 'fileView', uri: toFileUri(tab.absPath) });
      } else {
        toast('当前环境不支持原生标签跳转');
      }
    });
    $('btn-save').addEventListener('click', () => saveActiveTab(false));
    $('btn-find').addEventListener('click', openFindBar);
    $('btn-reload-file').addEventListener('click', () => {
      const tab = getActiveTab();
      if (tab) openFile(tab.path, { root: tab.root, reload: true });
    });
    $('btn-reveal').addEventListener('click', async () => {
      const tab = getActiveTab();
      if (!tab) return;
      try { await api('/api/open-system', { root: tab.root, path: tab.path, reveal: true }); }
      catch (err) { toast(err.message); }
    });

    $('btn-banner-reload').addEventListener('click', () => {
      const tab = getActiveTab();
      if (tab) openFile(tab.path, { root: tab.root, reload: true });
    });
    $('btn-banner-force').addEventListener('click', () => saveActiveTab(true));
    $('btn-banner-dismiss').addEventListener('click', () => {
      const tab = getActiveTab();
      if (tab) { tab.diskChanged = false; renderDiskBanner(); }
    });

    // Find bar
    $('find-input').addEventListener('input', () => { state.findIdx = -1; runInFileFind(1); });
    $('find-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); runInFileFind(e.shiftKey ? -1 : 1); }
      if (e.key === 'Escape') { $('find-bar').hidden = true; }
    });
    $('find-prev').addEventListener('click', () => runInFileFind(-1));
    $('find-next').addEventListener('click', () => runInFileFind(1));
    $('find-close').addEventListener('click', () => { $('find-bar').hidden = true; });

    // Viewport delegated events
    $('viewport').addEventListener('click', async (e) => {
      const tab = getActiveTab();
      const openRel = e.target.closest('[data-open-rel]');
      if (openRel) { await openFile(openRel.dataset.openRel); return; }

      const emptyAct = e.target.closest('[data-action]');
      if (emptyAct) {
        if (emptyAct.dataset.action === 'quick-open') openQuickOpen();
        if (emptyAct.dataset.action === 'search') { setSidebarCollapsed(false); setSidebarMode('search'); }
        if (emptyAct.dataset.action === 'open-folder') void openCustomFolder();
        return;
      }

      const copyCode = e.target.closest('[data-copy-code]');
      if (copyCode) { await copyText(copyCode.dataset.copyCode, '已复制代码块'); return; }

      const mdLink = e.target.closest('[data-md-link]');
      if (mdLink && tab) {
        e.preventDefault();
        const href = mdLink.dataset.mdLink;
        if (href.startsWith('#')) {
          const target = $('viewport').querySelector(`[id="${CSS.escape(href.slice(1))}"]`);
          if (target) target.scrollIntoView({ behavior: 'smooth' });
        } else {
          const baseDir = tab.path.includes('/') ? tab.path.slice(0, tab.path.lastIndexOf('/')) : '';
          await openFile(resolveRelativePath(baseDir, href), { root: tab.root });
        }
        return;
      }

      const lineNum = e.target.closest('[data-line-num]');
      if (lineNum && tab) {
        const n = Number(lineNum.dataset.lineNum);
        if (e.shiftKey && state.selectedLines && state.selectedLines.tabId === tab.id) {
          state.selectedLines = { tabId: tab.id, start: state.selectedLines.start, end: n };
        } else {
          state.selectedLines = { tabId: tab.id, start: n, end: n };
        }
        renderViewport();
        return;
      }

      if (e.target.closest('#btn-float-quote')) { openQuoteModal(); return; }

      const sqlTable = e.target.closest('[data-sql-table]');
      if (sqlTable && tab) {
        tab.sqliteSql = '';
        await runSqliteQuery(tab, { table: sqlTable.dataset.sqlTable });
        return;
      }

      if (e.target.closest('#sql-run-btn') && tab) {
        const sql = $('sql-query-input')?.value || '';
        tab.sqliteSql = sql;
        await runSqliteQuery(tab, { sql });
        return;
      }

      const zoomBtn = e.target.closest('[data-zoom]');
      if (zoomBtn && tab) {
        const z = zoomBtn.dataset.zoom;
        tab.zoom = z === 'in' ? Math.min(4, tab.zoom * 1.25) : z === 'out' ? Math.max(0.25, tab.zoom / 1.25) : 1;
        renderViewport();
        return;
      }

      if (e.target.closest('[data-open-sys]') && tab) {
        try { await api('/api/open-system', { root: tab.root, path: tab.path, reveal: false }); }
        catch (err) { toast(err.message); }
        return;
      }
      if (e.target.closest('[data-reveal-sys]') && tab) {
        try { await api('/api/open-system', { root: tab.root, path: tab.path, reveal: true }); }
        catch (err) { toast(err.message); }
      }
    });

    $('viewport').addEventListener('keydown', async (e) => {
      if (e.target.id === 'sql-query-input' && e.key === 'Enter') {
        const tab = getActiveTab();
        if (tab) { tab.sqliteSql = e.target.value; await runSqliteQuery(tab, { sql: tab.sqliteSql }); }
      }
    });

    // Quick Open modal
    $('quick-open').addEventListener('click', (e) => {
      if (e.target === $('quick-open')) $('quick-open').hidden = true;
      const item = e.target.closest('[data-qo-idx]');
      if (item) {
        const f = state.quickOpenItems[Number(item.dataset.qoIdx)];
        $('quick-open').hidden = true;
        if (f) openFile(f.path);
      }
    });
    $('quick-open-input').addEventListener('input', (e) => renderQuickOpenList(e.target.value));
    $('quick-open-input').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { $('quick-open').hidden = true; return; }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.quickOpenIdx = Math.min(state.quickOpenItems.length - 1, state.quickOpenIdx + 1);
        paintQuickOpen();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.quickOpenIdx = Math.max(0, state.quickOpenIdx - 1);
        paintQuickOpen();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const f = state.quickOpenItems[state.quickOpenIdx];
        $('quick-open').hidden = true;
        if (f) openFile(f.path);
      }
    });

    // Quote modal
    $('quote-close').addEventListener('click', () => { $('quote-modal').hidden = true; });
    $('quote-modal').addEventListener('click', (e) => { if (e.target === $('quote-modal')) $('quote-modal').hidden = true; });
    $('quote-copy-ref').addEventListener('click', async () => {
      const p = state.quotePayload;
      if (!p) return;
      $('quote-modal').hidden = true;
      await copyText(`@${p.tab.path}${p.rangeLabel}`, `已复制 @${p.tab.path}${p.rangeLabel}`);
    });
    $('quote-send').addEventListener('click', async () => {
      const p = state.quotePayload;
      if (!p) return;
      const comment = $('quote-comment').value.trim() || `请查看 ${p.tab.path}${p.rangeLabel}`;
      $('quote-modal').hidden = true;
      if (window.sidecar?.ui?.addArtifactComment) {
        window.sidecar.ui.addArtifactComment({
          uri: toFileUri(p.tab.absPath),
          comment,
          selection: p.selection || undefined,
          pageTitle: `${p.tab.name}${p.rangeLabel}`,
        });
        toast('已附加到下一条对话');
      } else {
        await copyText(`@${p.tab.path}${p.rangeLabel}\n${comment}`, '已复制引用内容');
      }
    });

    // Splitter drag
    const splitter = $('splitter');
    let dragging = false;
    splitter.addEventListener('mousedown', () => { dragging = true; splitter.classList.add('dragging'); });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const w = Math.max(170, Math.min(window.innerWidth * 0.55, e.clientX));
      $('sidebar').style.width = `${w}px`;
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      splitter.classList.remove('dragging');
      try { localStorage.setItem('ex_sb_w', $('sidebar').style.width); } catch {}
    });

    // Global keyboard shortcuts inside the explorer iframe
    window.addEventListener('keydown', (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveActiveTab(false);
      } else if (mod && e.key.toLowerCase() === 'p' && !e.shiftKey) {
        e.preventDefault();
        openQuickOpen();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSidebarCollapsed(false);
        setSidebarMode('search');
      } else if (mod && e.key.toLowerCase() === 'f' && !e.shiftKey) {
        e.preventDefault();
        openFindBar();
      } else if (mod && e.key.toLowerCase() === 'b' && !e.shiftKey) {
        const tag = (e.target?.tagName || '').toUpperCase();
        if (tag !== 'TEXTAREA' && tag !== 'INPUT') {
          e.preventDefault();
          setSidebarCollapsed(!state.sidebarCollapsed);
        }
      } else if (e.key === 'Escape') {
        $('ctx-menu').hidden = true;
        $('quick-open').hidden = true;
        $('quote-modal').hidden = true;
      }
    });

    let initialVersion = null;
    let lastVersionCheckMs = 0;
    let versionNoticeShown = false;

    async function checkVersionSync(forceInit = false) {
      const now = Date.now();
      if (!forceInit && now - lastVersionCheckMs < 3000) return;
      lastVersionCheckMs = now;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const ver = await res.json();
        if (!ver || !ver.bootId) return;
        if (!initialVersion) {
          initialVersion = ver;
          return;
        }
        if (ver.bootId !== initialVersion.bootId || ver.assetStamp !== initialVersion.assetStamp) {
          const hasDirty = [...(state.tabs?.values?.() || state.tabs || [])].some((t) => t && t.dirty);
          if (!hasDirty) {
            window.location.reload();
          } else if (!versionNoticeShown) {
            versionNoticeShown = true;
            toast('Explorer 已更新，保存后刷新即可生效');
          }
        }
      } catch {}
    }

    window.addEventListener('focus', () => {
      void checkActiveTabDiskSync();
      void checkVersionSync();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        void checkActiveTabDiskSync();
        void checkVersionSync();
      }
    });
  }

  async function init() {
    void checkVersionSync(true);
    try {
      const savedW = localStorage.getItem('ex_sb_w');
      if (savedW) $('sidebar').style.width = savedW;
      if (localStorage.getItem('ex_sb_collapsed') === '1') setSidebarCollapsed(true);
    } catch {}

    bindEvents();
    renderViewport();
    $('tree-root').innerHTML = '<div class="tree-empty">正在加载工作区…</div>';

    if (window.sidecar?.onWorkspaceChange) {
      window.sidecar.onWorkspaceChange((uris) => {
        if (Array.isArray(uris) && uris.length > 0) void applyWorkspaces(uris);
      });
    }

    // Never hang waiting for workspace-change: race getWorkspaceUris with a short timeout
    // and query conversation metadata immediately in parallel.
    const hostPromise = window.sidecar?.getWorkspaceUris
      ? Promise.race([
          window.sidecar.getWorkspaceUris().catch(() => []),
          new Promise((r) => setTimeout(() => r([]), 350)),
        ])
      : Promise.resolve([]);

    const [hostUris, fallbackUris] = await Promise.all([hostPromise, resolveWorkspacesFallback()]);
    const merged = hostUris.length > 0 ? hostUris : fallbackUris;
    await applyWorkspaces(merged);
  }

  void init();
})();
