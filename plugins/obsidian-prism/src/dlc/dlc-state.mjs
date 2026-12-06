import fs from 'node:fs';
import path from 'node:path';
import { assertNoSymlink } from '../security/net-guard.mjs';

export function readPackMetaLocal(targetDir) {
  try {
    const file = path.join(targetDir, '.dlc-meta.json'); if (!fs.existsSync(file)) return null;
    assertNoSymlink(file); const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) return null;
    const value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
