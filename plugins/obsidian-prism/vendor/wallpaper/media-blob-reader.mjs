import {
  MAX_BLOB_FALLBACK_BYTES,
  hasWindowsShortNameSegment,
  isSensitiveSystemOrCredentialPath,
  isUncOrDevicePath,
  realpathNativeCleanSync,
  verifyMediaMagicBytes,
} from './media-security.mjs';

export async function readBlobFileAsync(checked, reqRev, fsPromisesImpl, validateOpts = {}) {
  let fileHandle = null;
  try {
    const preRealPath = realpathNativeCleanSync(checked.realPath);
    if (preRealPath !== checked.realPath || isUncOrDevicePath(preRealPath)
      || hasWindowsShortNameSegment(preRealPath) || isSensitiveSystemOrCredentialPath(preRealPath, validateOpts)) {
      return { ok: false, code: 'blocked-sensitive-path', error: 'Wallpaper file path changed or became unsafe' };
    }

    fileHandle = await fsPromisesImpl.open(checked.realPath, 'r');
    const postRealPath = realpathNativeCleanSync(checked.realPath);
    if (postRealPath !== checked.realPath || isUncOrDevicePath(postRealPath)
      || hasWindowsShortNameSegment(postRealPath) || isSensitiveSystemOrCredentialPath(postRealPath, validateOpts)) {
      return { ok: false, code: 'blocked-sensitive-path', error: 'Wallpaper file path changed or became unsafe' };
    }

    const stat = await fileHandle.stat();
    if (!stat.isFile() || stat.size <= 0) {
      return { ok: false, code: 'file-unreadable', error: 'Wallpaper file is empty or not a regular file' };
    }
    if (stat.size > MAX_BLOB_FALLBACK_BYTES) {
      return {
        ok: false,
        code: 'blob-size-limit-exceeded',
        maxBytes: MAX_BLOB_FALLBACK_BYTES,
        size: stat.size,
        error: `Image exceeds ${MAX_BLOB_FALLBACK_BYTES} bytes Blob fallback limit`,
      };
    }

    const buffer = Buffer.allocUnsafe(stat.size);
    let totalRead = 0;
    while (totalRead < stat.size) {
      const { bytesRead } = await fileHandle.read(buffer, totalRead, stat.size - totalRead, totalRead);
      if (!bytesRead) break;
      totalRead += bytesRead;
    }
    const outputBuffer = totalRead === buffer.length ? buffer : buffer.subarray(0, totalRead);
    if (outputBuffer.length > MAX_BLOB_FALLBACK_BYTES) {
      return {
        ok: false,
        code: 'blob-size-limit-exceeded',
        maxBytes: MAX_BLOB_FALLBACK_BYTES,
        size: outputBuffer.length,
        error: `Image exceeds ${MAX_BLOB_FALLBACK_BYTES} bytes Blob fallback limit`,
      };
    }
    if (!verifyMediaMagicBytes(checked.ext, outputBuffer, Math.min(outputBuffer.length, 64))) {
      return { ok: false, code: 'invalid-magic-bytes', error: `File signature does not match declared ${checked.ext} media format` };
    }
    return { ok: true, mimeType: checked.mimeType, size: outputBuffer.length, base64: outputBuffer.toString('base64'), rev: reqRev };
  } catch {
    return { ok: false, code: 'file-unreadable', error: 'Failed to read wallpaper image' };
  } finally {
    if (fileHandle) {
      try { await fileHandle.close(); } catch {}
    }
  }
}
