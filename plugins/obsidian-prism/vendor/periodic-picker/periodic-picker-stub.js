(function (scope) {
'use strict';
const TRIG = '[data-testid="model-selector-trigger"]',
 CLS = 'ag-pp-mini-keycap',
 KEY = '__agPrismPeriodicStub',
 FULL = '__agPeriodicFullLoaded',
 PEND = '__agPeriodicPendingOpen',
 TABLE = ' hydr1H bery4Be carb6C neon10Ne argo18Ar iron26Fe kryp36Kr xeno54Xe flasFL opusOP sonnSN haikHK clauCL gptGP codeCX';

const factory = { TRIGGER_SELECTOR: TRIG,
 mountPeriodicPickerStub({ root = scope, doc = root?.document } = {}) {
  let state = '', lastAt = 0, timer = 0, unsub;
  const upgraded = () => !!root[FULL] && destroy(1);
  const findTrig = (ev, n = ev?.target || ev) => upgraded() ? null : (n?.closest ? n : n?.parentNode)?.closest?.(TRIG) || null;
  const addSpan = (p, cls, text, ref) => {
   const el = doc.createElement('span');
   el.className = cls;
   el.textContent = text;
   return p.insertBefore?.(el, ref) || p.appendChild(el);
  };
  const paint = () => {
   timer = 0;
   if (upgraded()) return;
   for (const el of doc.querySelectorAll(TRIG)) {
    if (el.querySelector('.' + CLS)) continue;
    const txt = `${el.textContent} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
    const orch = /\borch(?:estrator)?\b|\u7f16\u6392|\u8c03\u5ea6\u5668/.test(txt);
    let m = null;
    txt.replace(/\b[a-z]{3,4}/g, (w) => { m = TABLE.match(` ${w}(\\d*)([A-Z]\\w*)`) || m; });
    if (!m && !orch) continue;
    let [, z = '', sym = 'OR'] = m || [];
    if (orch && m) sym = '0\u00b7' + (z ? (sym[1] ? sym : z + sym) : sym[0] + sym[1].toLowerCase());
    if (orch) z = '';
    const badge = addSpan(el, CLS, '', el.querySelector('[data-testid="model-selector-icon"]')?.nextSibling || el.firstChild);
    badge.setAttribute('data-symbol', sym);
    if (z) badge.setAttribute('data-z', z);
    if (orch) badge.setAttribute('data-aux-id', 'orchestrator');
    addSpan(badge, 'ag-pp-mk-z', z);
    addSpan(badge, 'ag-pp-mk-sym', sym);
   }
  };
  const sched = () => !state && !upgraded() && !timer && (timer = root.setTimeout(paint, 99));
  const onRel = () => {
   const p = root[PEND];
   if (p && (p.releasedAt ||= Date.now()) - p.pointerDownAt < 260) { p.releasedEarly = true; p.autoOpen = false; }
  };
  const onAct = (type) => (ev) => {
   if (ev.button || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
   if (type === 'keydown' && (ev.isComposing || ev.keyCode === 229 || !/^(Enter| |ArrowD)/.test(ev.key))) return;
   const trig = findTrig(ev), now = Date.now();
   if (!trig || (type !== 'pointerdown' && now - lastAt < 2000)) return;
   lastAt = now;
   if (type === 'pointerdown') root[PEND] = { trigger: trig, pointerDownAt: now, autoOpen: true };
   root.__agPrismSetting?.(`{"action":"request-periodic-picker","reason":"${type}"}`);
  };
  const evs = ['pointerdown', 'click', 'keydown'].map((k) => [k, onAct(k)]);
  const bind = (on) => {
   const fn = on ? 'addEventListener' : 'removeEventListener';
   for (const [k, h] of evs) doc[fn](k, h, true);
   doc[fn]('pointerup', onRel, true);
   doc[fn]('pointercancel', onRel, true);
   root[fn]?.('popstate', sched);
  };
  const destroy = (keep) => {
   if (state) return 1;
   state = 'destroyed';
   root.clearTimeout(timer);
   bind(0);
   unsub?.();
   if (!keep && !root[FULL]) doc.querySelectorAll('.' + CLS).forEach((n) => n.remove());
   delete root[KEY];
   return 1;
  };
  const api = { destroy, getStatus: () => ({ status: state || 'stub', mode: state === 'upgraded' ? 'on' : state ? 'off' : 'stub' }) };
  if (!doc?.addEventListener || root[FULL]) return (state = root[FULL] ? 'upgraded' : 'off'), api;
  root[KEY]?.destroy?.();
  bind(1);
  try {
   if (root.__agDomBus) unsub = root.__agDomBus.subscribe(sched, { filter: (r) => [...r.addedNodes].some((n) => n.querySelector?.(TRIG) || findTrig(n)) });
   else {
    const mo = new root.MutationObserver(sched);
    mo.observe(doc.body, { childList: true, subtree: true });
    unsub = () => mo.disconnect();
   }
  } catch {}
  paint();
  return (root[KEY] = api);
 },
};
scope[KEY + 'Factory'] = factory;
if (typeof module === 'object' && module) module.exports = factory;
})(globalThis);
