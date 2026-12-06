// Ch20 prismDock binding 分发（写操作 epoch ack 代理），从 rpc-dispatcher 拆出以守住单文件 40 KB 预算
export const DOCK_WRITE_ACTIONS = new Set([
  'dock-set-width', 'module-disable', 'module-enable', 'module-undo',
  'config-patch', 'dlc-set-enabled', 'snapshot-restore', 'config-import',
  'config-reset', 'config-reset-preferences', 'ai-clear-keys', 'dlc-install', 'dlc-import-zip',
  'dlc-uninstall', 'we-scene-switch-mode', 'we-scene-apply-baked', 'we-scene-render',
]);

export function createPrismDockDispatcher(handlePrismDockBinding, helpers) {
  return async function dispatchPrismDockBinding(rpc, entry, payload, ctxId) {
    let ep = 0, act = '', acked = false;
    const expectedDocGen = typeof entry?.sidebarDocument === 'number' ? entry.sidebarDocument : null;
    if (entry && typeof payload === 'string' && payload.length <= 131072) {
      try {
        const p = JSON.parse(payload);
        act = typeof p?.action === 'string' ? p.action.trim() : '';
        const n = Number(p?.clientEpoch ?? p?.payload?.clientEpoch);
        if (Number.isSafeInteger(n) && n > 0) ep = n;
      } catch {}
    }
    const isWrite = ep > 0 && entry && DOCK_WRITE_ACTIONS.has(act);
    const ack = () => {
      if (acked || !isWrite || !entry || (expectedDocGen !== null && entry.sidebarDocument !== expectedDocGen)) return;
      acked = true;
      entry.pendingAckEpoch = Math.max(Number(entry.pendingAckEpoch || 0), ep);
    };
    const scopedRpc = isWrite && rpc
      ? new Proxy(rpc, {
          get(t, k) {
            if (k === 'invokeBroadcastConfigRefresh') return () => { ack(); return t.invokeBroadcastConfigRefresh(); };
            const v = Reflect.get(t, k, t);
            return typeof v === 'function' ? v.bind(t) : v;
          },
        })
      : rpc;
    const res = await handlePrismDockBinding(scopedRpc, entry, payload, ctxId, helpers);
    if (res?.ok && !acked) ack();
    return res;
  };
}
