import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlink } from '../security/net-guard.mjs';
import { writeFileAtomicSync } from '../utils/fs-atomic.cjs';
import { DLC_PARADIGM_REGISTRY } from './dlc-paradigm.mjs';

const ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const TOMBSTONE_FILE = '.dlc-migration-tombstones.json';
const MIGRATION_STATE_FILE = '.dlc-migration-state.json';
const rmTree = (target) => { try { fs.rmSync(target, { recursive: true, force: true }); } catch {} };
const norm = (value) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const within = (candidate, root, allowEq = false) => { const c = norm(candidate), r = norm(root); return c === r ? allowEq : c.startsWith(r.endsWith(path.sep) ? r : `${r}${path.sep}`); };
const rootFor = (opts = {}) => {
  if (typeof opts === 'string' && opts.trim()) return path.resolve(opts.trim());
  if (typeof opts.dlcDir === 'string' && opts.dlcDir.trim()) return path.resolve(opts.dlcDir.trim());
  const base = typeof opts.baseDir === 'string' && opts.baseDir.trim() ? path.resolve(opts.baseDir.trim()) : path.join(path.resolve(opts.homeDir || os.homedir()), '.gemini', 'antigravity', 'sidecar_data', 'obsidian-prism');
  return path.join(base, 'dlc');
};
function readStateSet(optsOrDir, fileName, field) {
  const dlcDir = rootFor(optsOrDir);
  const filePath = path.join(dlcDir, fileName);
  try {
    const dirStat = fs.lstatSync(dlcDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return new Set();
    const fileStat = fs.lstatSync(filePath);
    if (fileStat.isSymbolicLink() || !fileStat.isFile() || fileStat.size > 128 * 1024) return new Set();
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.[field]) ? parsed[field] : []);
    return new Set(list.filter((item) => typeof item === 'string' && ID_RE.test(item)));
  } catch {
    return new Set();
  }
}
function writeStateSet(dlcDir, fileName, field, values) {
  try {
    const dirStat = fs.lstatSync(dlcDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return;
    assertNoSymlink(dlcDir, { expectDir: true });
    const filePath = path.join(dlcDir, fileName);
    if (fs.existsSync(filePath)) assertNoSymlink(filePath);
    if (values.size === 0) {
      if (fs.existsSync(filePath)) fs.rmSync(filePath, { force: true });
      return;
    }
    writeFileAtomicSync(filePath, `${JSON.stringify({ schemaVersion: 1, [field]: [...values].sort() }, null, 2)}\n`, { mode: 0o600 });
  } catch {}
}
export function readMigrationTombstones(optsOrDir = {}) {
  return readStateSet(optsOrDir, TOMBSTONE_FILE, 'uninstalled');
}
export function recordMigrationTombstone(packId, optsOrDir = {}) {
  if (typeof packId !== 'string' || !ID_RE.test(packId)) return;
  const dlcDir = rootFor(optsOrDir);
  if (!fs.existsSync(dlcDir)) return;
  const set = readMigrationTombstones(dlcDir);
  if (set.has(packId)) return;
  set.add(packId);
  writeStateSet(dlcDir, TOMBSTONE_FILE, 'uninstalled', set);
}
export function clearMigrationTombstone(packId, optsOrDir = {}) {
  if (typeof packId !== 'string' || !ID_RE.test(packId)) return;
  const dlcDir = rootFor(optsOrDir);
  if (!fs.existsSync(dlcDir)) return;
  const set = readMigrationTombstones(dlcDir);
  if (!set.delete(packId)) return;
  writeStateSet(dlcDir, TOMBSTONE_FILE, 'uninstalled', set);
}
export function readMigrationState(optsOrDir = {}) {
  return readStateSet(optsOrDir, MIGRATION_STATE_FILE, 'migrated');
}
export function recordMigrationState(packId, optsOrDir = {}) {
  if (typeof packId !== 'string' || !ID_RE.test(packId)) return;
  const dlcDir = rootFor(optsOrDir);
  if (!fs.existsSync(dlcDir)) return;
  const set = readMigrationState(dlcDir);
  if (set.has(packId)) return;
  set.add(packId);
  writeStateSet(dlcDir, MIGRATION_STATE_FILE, 'migrated', set);
}
export const manifestPathFor = (dir) => {
  for (const name of ['dlc.manifest.json', 'manifest.json']) {
    const file = path.join(dir, name);
    try { const stat = fs.lstatSync(file); if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= 512 * 1024) return file; } catch {}
  }
  return null;
};
const copyTree = (source, target, root = source) => {
  const stat = fs.lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('refused_symlink_migration');
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { recursive: true, mode: 0o700 });
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) copyTree(path.join(source, entry.name), path.join(target, entry.name), root);
  } else if (stat.isFile() && within(source, root, true)) fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  else throw new Error('invalid_migration_entry');
};

function isSafePreUpgradeCacheDir(source, packId) {
  if (packId !== 'wallpaper-scene-engine') return false;
  const cacheDir = path.join(source, 'rendered-cache');
  const st = fs.lstatSync(cacheDir);
  if (st.isSymbolicLink() || !st.isDirectory()) return false;
  for (const name of fs.readdirSync(cacheDir)) {
    const abs = path.join(cacheDir, name);
    const est = fs.lstatSync(abs);
    if (est.isSymbolicLink() || !est.isFile() || path.posix.extname(name).toLowerCase() !== '.mp4') return false;
  }
  return true;
}

function upgradeSignedLocalBridge(source, packId) {
  if (!DLC_PARADIGM_REGISTRY['engine-dlc'].officialPackIds.includes(packId)) return false;
  const metaPath = path.join(source, '.dlc-meta.json');
  const binDir = path.join(source, 'bin');
  const bridgePath = path.join(binDir, 'obsidian-prism-wgc-bridge.exe');
  try {
    const rawEntries = fs.readdirSync(source);
    const rootEntries = [];
    for (const name of rawEntries) {
      if (name === 'rendered-cache') {
        if (!isSafePreUpgradeCacheDir(source, packId)) return false;
        continue;
      }
      rootEntries.push(name);
    }
    rootEntries.sort();
    if (!['.dlc-meta.json|bin', '.dlc-meta.json|bin|manifest.json'].includes(rootEntries.join('|'))) return false;
    const metaStat = fs.lstatSync(metaPath), binStat = fs.lstatSync(binDir);
    if (!metaStat.isFile() || metaStat.isSymbolicLink() || metaStat.size > 65536 || !binStat.isDirectory() || binStat.isSymbolicLink()) return false;
    if (rootEntries.includes('manifest.json')) {
      const oldManifest = fs.lstatSync(path.join(source, 'manifest.json'));
      if (!oldManifest.isFile() || oldManifest.isSymbolicLink() || oldManifest.size > 512 * 1024) return false;
    }
    if (fs.readdirSync(binDir).join('|') !== 'obsidian-prism-wgc-bridge.exe') return false;
    assertNoSymlink(bridgePath);
    const bridgeStat = fs.lstatSync(bridgePath);
    if (!bridgeStat.isFile() || bridgeStat.size > 128 * 1024 * 1024) return false;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, ''));
    if (meta?.source !== 'local-we-bridge' || meta.id !== packId) return false;
    const digest = crypto.createHash('sha256').update(fs.readFileSync(bridgePath)).digest('hex');
    const trusted = DLC_PARADIGM_REGISTRY['engine-dlc'].officialTrustedBinaries[packId]?.files?.['bin/obsidian-prism-wgc-bridge.exe'] || [];
    if (!trusted.includes(digest)) return false;
    const version = typeof meta.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(meta.version) ? meta.version : '1.0.0';
    const manifest = {
      id: packId, kind: 'engine-dlc', parentModule: 'wallpaper', name: 'Wallpaper Scene Engine', version,
      minPrismVersion: '1.0.9', license: 'GPL-3.0-only',
      compat: { minPrismVersion: '1.0.9', platforms: ['win32'], arch: ['x64'] },
      integrity: { algorithm: 'sha256', files: { 'bin/obsidian-prism-wgc-bridge.exe': digest } },
    };
    writeFileAtomicSync(path.join(source, 'dlc.manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function hasLocalBridgeSource(source) {
  try {
    const file = path.join(source, '.dlc-meta.json'), stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) return false;
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))?.source === 'local-we-bridge';
  } catch {
    return false;
  }
}

export function ensureSignedLocalBridgeManifest(source, packId) {
  if (!source || !ID_RE.test(String(packId || ''))) return false;
  if (fs.existsSync(path.join(source, 'dlc.manifest.json'))) return false;
  if (!hasLocalBridgeSource(source)) return false;
  return upgradeSignedLocalBridge(source, packId);
}

export function migrateLegacyDlcPacks(opts = {}) {
  const legacy = opts.legacyDlcDir || (opts.pluginDir ? path.join(opts.pluginDir, 'dlc') : ''), dlcDir = rootFor(opts), migrated = [], skipped = [];
  if (!legacy) return { ok: true, migrated, skipped };
  let legacyReal;
  try { if (fs.lstatSync(path.resolve(legacy)).isSymbolicLink()) return { ok: true, migrated, skipped }; legacyReal = fs.realpathSync(path.resolve(legacy)); } catch { return { ok: true, migrated, skipped }; }
  let entries;
  try { entries = fs.readdirSync(legacyReal, { withFileTypes: true }); fs.mkdirSync(dlcDir, { recursive: true, mode: 0o700 }); assertNoSymlink(dlcDir, { expectDir: true }); } catch { return { ok: true, migrated, skipped }; }
  try { if (norm(legacyReal) === norm(fs.realpathSync(dlcDir))) return { ok: true, migrated, skipped }; } catch { return { ok: true, migrated, skipped }; }
  const tombstones = readMigrationTombstones(dlcDir);
  const migratedState = readMigrationState(dlcDir);
  for (const entry of entries) {
    if (!entry || entry.isSymbolicLink?.() || !entry.isDirectory?.() || !ID_RE.test(entry.name)) continue;
    const source = path.join(legacyReal, entry.name), target = path.join(dlcDir, entry.name);
    if (tombstones.has(entry.name) || migratedState.has(entry.name)) { skipped.push(entry.name); continue; }
    if (fs.existsSync(target)) { ensureSignedLocalBridgeManifest(target, entry.name); skipped.push(entry.name); continue; }
    if (!fs.existsSync(path.join(source, 'dlc.manifest.json')) && hasLocalBridgeSource(source) && !upgradeSignedLocalBridge(source, entry.name)) { skipped.push(entry.name); continue; }
    if (!manifestPathFor(source)) { skipped.push(entry.name); continue; }
    const staging = path.join(dlcDir, `.staging-migrate-${entry.name}-${process.pid}-${crypto.randomBytes(5).toString('hex')}`);
    try {
      copyTree(source, staging);
      if (fs.existsSync(target)) { skipped.push(entry.name); rmTree(staging); continue; }
      fs.renameSync(staging, target);
      if (manifestPathFor(target) || (fs.existsSync(target) && fs.lstatSync(target).isDirectory())) {
        recordMigrationState(entry.name, dlcDir);
        migratedState.add(entry.name);
      }
      migrated.push(entry.name);
    } catch {
      skipped.push(entry.name);
      rmTree(staging);
    }
  }
  return { ok: true, migrated, skipped };
}

export function clearReadOnlyRecursive(dirPath, rootDir) {
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur || !within(cur, rootDir, true)) continue;
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        try { fs.chmodSync(cur, 0o777); } catch {}
        for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
          if (!ent.isSymbolicLink?.()) stack.push(path.join(cur, ent.name));
        }
      } else if (st.isFile()) {
        try { fs.chmodSync(cur, 0o666); } catch {}
      }
    } catch {}
  }
}

export function isLegacyDeletePendingShell(dirPath) {
  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur) continue;
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EBUSY')) continue;
      return false;
    }
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch (err) {
      if (err && (err.code === 'EPERM' || err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EBUSY')) continue;
      return false;
    }
    for (const ent of entries) {
      if (ent.name === 'dlc.manifest.json' || ent.name === 'manifest.json' || !ent.isDirectory?.()) return false;
      stack.push(path.join(cur, ent.name));
    }
  }
  return true;
}
