'use strict';

const fs = require('node:fs');
const crypto = require('node:crypto');

const WIN_TRANSIENT_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const LINK_UNSUPPORTED_CODES = new Set(['EXDEV', 'ENOTSUP', 'ENOSYS', 'EINVAL']);
const WIN_RETRY_BACKOFFS_MS = [10, 25, 50];

function sleepBriefSync(ms) {
  const duration = Math.max(1, Number(ms) || 1);
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, duration);
  } catch {
    const end = Date.now() + duration;
    while (Date.now() < end) {}
  }
}

function pathExistsSync(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    return null;
  }
}

function fsyncBestEffort(fd) {
  try {
    fs.fsyncSync(fd);
  } catch (err) {
    if (err && (err.code === 'ENOSPC' || err.code === 'EIO')) throw err;
  }
}

function makeEexistError(file) {
  const err = new Error(`EEXIST: file already exists, lock '${file}'`);
  err.code = 'EEXIST';
  return err;
}

function linkOrCreateExclusive(pending, file, raw) {
  const isWin = process.platform === 'win32';
  let lastErr = null;
  for (let attempt = 0; attempt <= WIN_RETRY_BACKOFFS_MS.length; attempt++) {
    try {
      fs.linkSync(pending, file);
      return;
    } catch (err) {
      lastErr = err;
      const code = err && err.code;
      if (code === 'EEXIST') throw err;
      if (LINK_UNSUPPORTED_CODES.has(code)) break;
      if (!isWin || !WIN_TRANSIENT_CODES.has(code)) throw err;
      if (pathExistsSync(file) === true) throw makeEexistError(file);
      if (attempt < WIN_RETRY_BACKOFFS_MS.length) {
        sleepBriefSync(WIN_RETRY_BACKOFFS_MS[attempt]);
      }
    }
  }
  if (pathExistsSync(file) === true) throw makeEexistError(file);
  const code = lastErr && lastErr.code;
  if (!LINK_UNSUPPORTED_CODES.has(code) && !(isWin && WIN_TRANSIENT_CODES.has(code))) {
    throw lastErr;
  }
  // Fallback for volumes/policies where hardlinks fail (EXDEV/ENOTSUP/Windows CreateHardLink denial)
  let fd = null;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
    fs.writeFileSync(fd, raw, 'utf8');
    fsyncBestEffort(fd);
    fs.closeSync(fd);
    fd = null;
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(file); } catch {}
    }
    throw err;
  }
}

function unlinkWithWinRetry(file) {
  const backoffs = process.platform === 'win32' ? WIN_RETRY_BACKOFFS_MS : [];
  for (let attempt = 0; attempt <= backoffs.length; attempt++) {
    try {
      fs.unlinkSync(file);
      return;
    } catch (err) {
      const code = err && err.code;
      if (process.platform === 'win32' && WIN_TRANSIENT_CODES.has(code) && attempt < backoffs.length) {
        sleepBriefSync(backoffs[attempt]);
        continue;
      }
      throw err;
    }
  }
}

function unlinkOwnedLockWithWinRetry(file, expectedRaw) {
  const isWin = process.platform === 'win32';
  const backoffs = isWin ? WIN_RETRY_BACKOFFS_MS : [];
  for (let attempt = 0; attempt <= backoffs.length; attempt++) {
    try {
      if (readLock(file)?.raw !== expectedRaw) return;
      fs.unlinkSync(file);
      return;
    } catch (err) {
      const code = err && err.code;
      if (code === 'ENOENT') return;
      if (isWin && WIN_TRANSIENT_CODES.has(code) && attempt < backoffs.length) {
        sleepBriefSync(backoffs[attempt]);
        continue;
      }
      throw err;
    }
  }
}

function readLock(file) {
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink() || !st.isFile() || st.size > 4096) return null;
  const raw = fs.readFileSync(file, 'utf8');
  try {
    const owner = JSON.parse(raw);
    if (Number.isSafeInteger(owner.pid) && owner.pid > 0) {
      return { raw, owner, corrupt: false, mtimeMs: st.mtimeMs, size: st.size };
    }
  } catch {}
  return { raw, owner: null, corrupt: true, mtimeMs: st.mtimeMs, size: st.size };
}

function ownerExited(pid, isOwnerAlive) {
  if (typeof isOwnerAlive === 'function') return !isOwnerAlive(pid);
  try { process.kill(pid, 0); return false; }
  catch (err) { return err.code === 'ESRCH'; }
}

// Publish complete metadata atomically: a crash cannot leave an empty lock file.
function publish(file) {
  const token = crypto.randomBytes(16).toString('hex');
  const raw = JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() });
  const pending = `${file}.${token}.tmp`;
  let created = false;
  let fd = null;
  try {
    fd = fs.openSync(pending, 'wx', 0o600);
    created = true;
    fs.writeFileSync(fd, raw, 'utf8');
    fsyncBestEffort(fd);
    fs.closeSync(fd); fd = null;
    linkOrCreateExclusive(pending, file, raw);
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    if (created) { try { fs.unlinkSync(pending); } catch {} }
  }
  return () => {
    try { unlinkOwnedLockWithWinRetry(file, raw); } catch {}
  };
}

// Caller must validate the parent directory. Unknown/live owners remain locked.
// Recovery is serialized per stale generation, not by an age-based global guard.
// If a recovering process crashes, its guard can itself be recovered safely.
const CORRUPT_GRACE_MS = 10000;
function acquireProcessFileLock(file, depth = 0, opts = null) {
  const isOwnerAlive = typeof opts?.isOwnerAlive === 'function' ? opts.isOwnerAlive : null;
  try { return publish(file); }
  catch (err) { if (err.code !== 'EEXIST') throw err; }
  let existing;
  try { existing = readLock(file); } catch { return null; }
  if (!existing || depth >= 4) return null;
  const nowMs = Number.isFinite(opts?.nowMs) ? opts.nowMs : Date.now();
  const corruptGraceMs = Number.isFinite(opts?.corruptGraceMs) && opts.corruptGraceMs >= 0 ? opts.corruptGraceMs : CORRUPT_GRACE_MS;
  const canRecoverCorrupt = existing.corrupt && (nowMs - existing.mtimeMs >= corruptGraceMs);
  if (existing.corrupt && !canRecoverCorrupt) return null;
  if (!existing.corrupt && !ownerExited(existing.owner.pid, isOwnerAlive)) return null;
  const genSeed = existing.corrupt ? `corrupt:${existing.size}:${Math.round(existing.mtimeMs)}` : existing.raw;
  const generation = crypto.createHash('sha256').update(genSeed).digest('hex').slice(0, 16);
  const releaseRecovery = acquireProcessFileLock(`${file}.recover-${generation}`, depth + 1, opts);
  if (!releaseRecovery) return null;
  try {
    const current = readLock(file);
    if (!current) return null;
    if (existing.corrupt) {
      if (!current.corrupt || current.mtimeMs !== existing.mtimeMs || current.size !== existing.size) return null;
    } else if (current.corrupt || current.raw !== existing.raw || !ownerExited(current.owner.pid, isOwnerAlive)) {
      return null;
    }
    unlinkWithWinRetry(file);
    try { return publish(file); }
    catch (err) { if (err.code === 'EEXIST') return null; throw err; }
  } catch (err) {
    if (err.code === 'ENOENT' || (process.platform === 'win32' && WIN_TRANSIENT_CODES.has(err.code))) return null;
    throw err;
  } finally { releaseRecovery(); }
}

module.exports = { acquireProcessFileLock };
