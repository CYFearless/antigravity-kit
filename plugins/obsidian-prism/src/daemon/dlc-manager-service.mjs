// Thin L3 compatibility facade. The DLC implementation lives in src/dlc.
export * from '../dlc/dlc-manager.mjs';
import * as manager from '../dlc/dlc-manager.mjs';

const bind = (fn, defaults) => (arg, opts = {}) => fn(arg, { ...defaults, ...opts });

export function createDlcManagerService(defaults = {}) {
  return {
    manifestUrl: defaults.manifestUrl || manager.DLC_MANIFEST_URL,
    getThemeManifest: bind(manager.getThemeManifest, defaults),
    getDlcState: (opts = {}) => manager.getDlcState({ ...defaults, ...opts }),
    getInstallStatus: bind(manager.getInstallStatus, defaults),
    installRemotePack: bind(manager.installRemotePack, defaults),
    installLocalEngineDlc: bind(manager.installLocalEngineDlc, defaults),
    importOfflineZip: bind(manager.importOfflineZip, defaults),
    verifyDlcPackage: bind(manager.verifyDlcPackage, defaults),
    discoverDlcPacks: (opts = {}) => manager.discoverDlcPacks({ ...defaults, ...opts }),
    activateDlcPackage: bind(manager.activateDlcPackage, defaults),
    deactivateDlcPackage: bind(manager.deactivateDlcPackage, defaults),
    uninstallDlcPackage: bind(manager.uninstallDlcPackage, defaults),
    uninstallPack: bind(manager.uninstallPack, defaults),
  };
}
