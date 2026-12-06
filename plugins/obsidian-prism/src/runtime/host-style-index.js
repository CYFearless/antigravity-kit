// Index the host's nested group rules by their actual subject. In Chromium,
// &:is(A *) makes focus changes invalidate far more of the document than A &.
// This changes neither selector specificity nor declarations or cascade order.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.__agPrismHostStyleIndex = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function reindexSelector(selector) {
    if (typeof selector !== 'string' || !selector.startsWith('&:is(:where(.group') || !selector.endsWith(' *)')) return null;
    const ancestor = selector.slice(5, -3);
    // Only one ancestor compound is safe to distribute. Reject lists, extra
    // subjects/combinators and quoted or escaped syntax outside the group name.
    const group = /^:where\(\.group(?:\\\/[\w-]+)?\)/.exec(ancestor);
    if (!group) return null;
    const state = ancestor.slice(group[0].length);
    const attribute = /^\[(?:data|aria)-[a-z][a-z0-9-]*(?:="[a-z0-9_-]+")?\]$/i.test(state);
    if (!attribute && (!/^:[a-z]/.test(state) || /[^a-z0-9:()\-]/i.test(state))) return null;
    let depth = 0;
    for (const ch of state) {
      if (ch === '(') depth++;
      else if (ch === ')' && --depth < 0) return null;
    }
    return depth === 0 ? ancestor + ' &' : null;
  }

  function create(doc) {
    const edits = new Map();
    let stopped = false, scanned = new WeakSet();
    const isHostSheet = (sheet) => {
      try {
        const url = new URL(sheet.href, doc.baseURI);
        return !!sheet.href && url.origin === new URL(doc.baseURI).origin && url.pathname === '/compiled_tailwind.css';
      } catch (_) { return false; }
    };
    function visit(rules) {
      for (const rule of rules) {
        const before = rule.selectorText, after = reindexSelector(before);
        if (after) {
          try {
            rule.selectorText = after;
            if (rule.selectorText === after) edits.set(rule, { before, after });
          } catch (_) {}
        }
        if (rule.cssRules) visit(rule.cssRules);
      }
    }
    function sync() {
      if (stopped || !doc) return;
      for (const sheet of doc.styleSheets || []) {
        if (scanned.has(sheet) || !isHostSheet(sheet)) continue;
        try { visit(sheet.cssRules); scanned.add(sheet); } catch (_) {}
      }
    }
    const onLoad = (event) => { if (event.target?.tagName === 'LINK') sync(); };
    doc?.addEventListener?.('load', onLoad, true);
    sync();
    return {
      sync,
      getStats: () => ({ indexedRules: edits.size }),
      destroy() {
        if (stopped) return;
        stopped = true;
        doc?.removeEventListener?.('load', onLoad, true);
        for (const [rule, edit] of edits) {
          // Leave a subsequent host update intact.
          try { if (rule.selectorText === edit.after) rule.selectorText = edit.before; } catch (_) {}
        }
        edits.clear(); scanned = new WeakSet();
      },
    };
  }
  return { reindexSelector, create };
});
