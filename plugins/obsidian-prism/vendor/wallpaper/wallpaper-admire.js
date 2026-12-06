// Obsidian Prism — Channel 7 L1 Hold-to-Admire (Moat 5) Helper
// Encapsulates Alt+Shift+V / double-click blank showcase mode.

(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const ADMIRE_BLOCK_SEL = [
    'button', 'a', 'input', 'textarea', 'select', '[contenteditable="true"]', 'pre', 'code',
    '[role="button"]', '[role="menuitem"]', '[role="dialog"]', 'aside', '.bg-sidebar',
    '.surface-composer-card', '[data-testid="user-message-bubble"]', '.agy-user-bubble',
    '[data-testid="artifact-card"]', '[data-testid="bubble-artifact-card"]',
    '[data-testid="step-plan-card"]', '[data-testid="running-items-panel"]',
    '#ag-prism-wp-hud', '#ag-prism-wp-plaque', '[data-testid="ag-prism-dock-host"]',
  ].join(',');

  const ADMIRE_HOST_SEL = '[data-ag-cs-conv-seat="1"],[data-testid="conversation-view"],.agy-home,.agy-shell';
  const ADMIRE_CONTAINER_TAGS = new Set(['DIV', 'SECTION', 'MAIN', 'BODY']);

  function isPureBgTarget(t) {
    if (!t) return false;
    if (typeof t.matches === 'function' && t.matches(ADMIRE_HOST_SEL)) return true;
    const tag = String(t.tagName || '').toUpperCase();
    if (!ADMIRE_CONTAINER_TAGS.has(tag)) return false;
    if (Array.isArray(t.childNodes) || (t.childNodes && typeof t.childNodes.length === 'number')) {
      for (let i = 0; i < t.childNodes.length; i++) {
        const n = t.childNodes[i];
        if (n && n.nodeType === 3 && String(n.nodeValue || '').trim()) return false;
      }
      if (t.childNodes.length > 0) return false;
    }
    return !String(t.textContent || '').trim();
  }

  function createAdmireController(ctx) {
    const {
      win, doc, rt, alive, notify,
      isBrowserHoleActive, isEditableTarget,
      admireAttr = 'data-ag-wp-admire',
    } = ctx;

    function setAdmire(active) {
      if (rt.destroyed) return false;
      const want = Boolean(active) && rt.state.enabled && !isBrowserHoleActive();
      if (rt.admireActive === want) return rt.admireActive;
      rt.admireActive = want;
      rt.admireEnteredAt = want ? Date.now() : 0;
      if (!want) rt.admireKeyHeld = false;
      const html = doc.documentElement;
      if (html) {
        if (want) html.setAttribute(admireAttr, '1');
        else html.removeAttribute(admireAttr);
      }
      notify();
      return rt.admireActive;
    }

    function onDocDblClick(ev) {
      if (!alive() || !ev) return;
      if (rt.admireActive) { setAdmire(false); return; }
      const t = ev.target;
      if (!t || isEditableTarget(t)) return;
      try { const sel = win.getSelection?.()?.toString?.(); if (typeof sel === 'string' && sel !== '') return; } catch {}
      if (typeof t.closest === 'function') {
        if (t.closest(ADMIRE_BLOCK_SEL)) return;
        if (!t.closest(ADMIRE_HOST_SEL)) return;
      }
      if (!isPureBgTarget(t)) return;
      setAdmire(true);
    }

    function onDocPointerDown() {
      if (rt.admireActive && Date.now() - rt.admireEnteredAt > 250) setAdmire(false);
    }

    function handleWindowBlur() {
      rt.admireKeyHeld = false;
      if (rt.admireActive) setAdmire(false);
    }

    function handleKeyDown(ev, key) {
      if (key === 'escape' && rt.admireActive) { setAdmire(false); return true; }
      if (isEditableTarget(doc.activeElement) || isEditableTarget(ev.target)) return false;
      if (ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && key === 'v' && !ev.repeat) {
        ev.preventDefault?.();
        if (rt.admireActive) setAdmire(false);
        else { setAdmire(true); rt.admireKeyDownAt = Date.now(); rt.admireKeyHeld = true; }
        return true;
      }
      return false;
    }

    function handleKeyUp(key) {
      if (rt.admireKeyHeld && (key === 'v' || key === 'alt' || key === 'shift')) {
        rt.admireKeyHeld = false;
        if (rt.admireActive && Date.now() - rt.admireKeyDownAt >= 280) setAdmire(false);
      }
    }

    function cleanup() {
      rt.admireActive = false;
      rt.admireKeyHeld = false;
      rt.admireEnteredAt = 0;
      doc.documentElement?.removeAttribute?.(admireAttr);
    }

    return {
      setAdmire,
      onDocDblClick,
      onDocPointerDown,
      handleWindowBlur,
      handleKeyDown,
      handleKeyUp,
      cleanup,
    };
  }

  const exported = { ADMIRE_BLOCK_SEL, createAdmireController };
  G.__agPrismWpAdmire = exported;
  if (typeof window !== 'undefined') window.__agPrismWpAdmire = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
