// Obsidian Prism 原子落盘、符号链接守卫与受限 Git/JSON 工具（L3 转发层，实作位于 Tier 0 src/utils/fs-atomic.cjs）
import {
  execGit,
  serializeJsonForEval,
  formatJsonArgForEval,
  sanitizeGitRemoteUrl,
  assertNotSymlinkSync,
  writeFileAtomicSync,
  assertNotSymlinkAsync,
  writeFileAtomicAsync,
  isSafeRelativeSyncPath,
  isPathWithinRoot,
  hasSymlinkSegment,
  canonicalRealpathSync,
} from '../utils/fs-atomic.cjs';

export {
  execGit,
  serializeJsonForEval,
  formatJsonArgForEval,
  sanitizeGitRemoteUrl,
  assertNotSymlinkSync,
  writeFileAtomicSync,
  assertNotSymlinkAsync,
  writeFileAtomicAsync,
  isSafeRelativeSyncPath,
  isPathWithinRoot,
  hasSymlinkSegment,
  canonicalRealpathSync,
};
