import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { parseSteamLibraryFoldersForApp } from './wallpaper-we-vdf.mjs';

export { parseSteamLibraryFoldersForApp };

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const WE_APP_ID = '431960';
const getDefaultBaseDir = (homeDir = os.homedir()) =>
  path.join(path.resolve(homeDir), '.gemini', 'antigravity', 'sidecar_data', 'obsidian-prism');
const resolveDlcDir = (opts = {}) => (typeof opts.dlcDir === 'string' && opts.dlcDir.trim()
  ? path.resolve(opts.dlcDir.trim())
  : path.join(typeof opts.baseDir === 'string' && opts.baseDir.trim()
    ? path.resolve(opts.baseDir.trim())
    : getDefaultBaseDir(opts.homeDir || os.homedir()), 'dlc'));
const isPlainObject = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const safeExists = (existsSync, target) => {
  try { return Boolean(target && existsSync(target)); } catch { return false; }
};

function runExecFile(execFileImpl, file, args, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      execFileImpl(file, args, {
        encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 2 * 1024 * 1024, ...options,
      }, (error, stdout, stderr) => {
        if (error) { error.stdout = stdout; error.stderr = stderr; reject(error); return; }
        resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? '') });
      });
    } catch (error) { reject(error); }
  });
}

export function parseRegQueryValue(stdout, valueName) {
  if (typeof stdout !== 'string' || !stdout) return '';
  const target = String(valueName || '').toLowerCase();
  for (const line of stdout.split(/\r?\n/)) {
    const match = /^\s*([^\s]+)\s+REG_(?:SZ|EXPAND_SZ)\s+(.+?)\s*$/i.exec(line);
    if (match && match[1].toLowerCase() === target) return match[2].trim().replace(/^"(.*)"$/, '$1');
  }
  return '';
}

export function resolveWeExeCandidate(rawPath, existsSync = fs.existsSync) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^"(.*)"$/, '$1');
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  const candidate = lower.endsWith('wallpaper64.exe')
    ? trimmed
    : (lower.endsWith('.exe')
      ? path.win32.join(path.win32.dirname(trimmed), 'wallpaper64.exe')
      : path.win32.join(trimmed, 'wallpaper64.exe'));
  return safeExists(existsSync, candidate) ? candidate : null;
}

export function readWeVersion(weExe, readFileSync = fs.readFileSync) {
  if (!weExe) return null;
  try {
    const versionPath = path.win32.join(path.win32.dirname(weExe), 'version.json');
    const parsed = JSON.parse(String(readFileSync(versionPath, 'utf8') || '').replace(/^\uFEFF/, '').trim());
    const version = isPlainObject(parsed) ? (parsed.version ?? parsed.productVersion ?? parsed.build ?? null) : null;
    return version != null && String(version).trim() ? String(version).trim() : null;
  } catch { return null; }
}

async function queryRegistryValue(execFileImpl, regKey, valueName) {
  try {
    const { stdout } = await runExecFile(execFileImpl, 'reg.exe', ['query', regKey, '/v', valueName], { timeout: 4000 });
    return parseRegQueryValue(stdout, valueName);
  } catch { return ''; }
}

export async function detectRunningWeProcessPath(execFileImpl = execFile, existsSync = fs.existsSync) {
  try {
    const { stdout: tasklistOutput } = await runExecFile(
      execFileImpl, 'tasklist.exe', ['/FO', 'CSV', '/FI', 'IMAGENAME eq wallpaper64.exe', '/NH'], { timeout: 3000 }
    ).catch(() => ({ stdout: '' }));
    if (!/wallpaper64\.exe/i.test(String(tasklistOutput || ''))) return null;
    const registryKeys = [
      'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\Shell\\MuiCache',
      'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Compatibility Assistant\\Store',
    ];
    for (const registryKey of registryKeys) {
      const { stdout } = await runExecFile(execFileImpl, 'reg.exe', ['query', registryKey], { timeout: 4000 }).catch(() => ({ stdout: '' }));
      for (const line of String(stdout || '').split(/\r?\n/)) {
        const match = /([A-Za-z]:\\[^\r\n"]*?wallpaper64\.exe)/i.exec(line);
        if (match?.[1]) {
          const candidate = resolveWeExeCandidate(match[1], existsSync);
          if (candidate) return candidate;
        }
      }
    }
    return null;
  } catch { return null; }
}

export async function detectWeFromSteamLibraries(execFileImpl, existsSync, readFileSync, envObj) {
  const steamBases = [];
  const seenBase = new Set();
  const pushBase = (raw) => {
    const normalized = String(raw || '').trim().replace(/\//g, '\\').replace(/\\+$/, '');
    if (!normalized || CONTROL_CHAR_RE.test(normalized) || seenBase.has(normalized.toLowerCase())) return;
    seenBase.add(normalized.toLowerCase());
    steamBases.push(normalized);
  };
  pushBase(await queryRegistryValue(execFileImpl, 'HKCU\\Software\\Valve\\Steam', 'SteamPath'));
  pushBase(path.win32.join(envObj['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'));
  pushBase(path.win32.join(envObj.ProgramFiles || 'C:\\Program Files', 'Steam'));

  const prioritized = [];
  const fallback = [];
  const seenLibraries = new Set();
  const addLibrary = (collection, raw) => {
    const normalized = String(raw || '').replace(/\//g, '\\').replace(/\\+$/, '');
    if (!normalized || seenLibraries.has(normalized.toLowerCase())) return;
    seenLibraries.add(normalized.toLowerCase());
    collection.push(normalized);
  };
  for (const base of steamBases) {
    for (const relativePath of ['steamapps\\libraryfolders.vdf', 'config\\libraryfolders.vdf']) {
      const vdfPath = path.win32.join(base, relativePath);
      if (!safeExists(existsSync, vdfPath)) continue;
      try {
        const roots = parseSteamLibraryFoldersForApp(String(readFileSync(vdfPath, 'utf8') || ''), WE_APP_ID);
        for (const root of roots.matchedRoots) addLibrary(prioritized, root);
        for (const root of roots.allRoots) addLibrary(fallback, root);
      } catch {}
    }
    addLibrary(fallback, base);
  }
  for (const libraryRoot of [...prioritized, ...fallback]) {
    const candidate = path.win32.join(libraryRoot, 'steamapps', 'common', 'wallpaper_engine', 'wallpaper64.exe');
    if (safeExists(existsSync, candidate)) return candidate;
  }
  return null;
}

export async function detectFfmpegExecutable(execFileImpl, existsSync, envObj, explicitPath) {
  if (typeof explicitPath === 'string' && safeExists(existsSync, explicitPath.trim())) return explicitPath.trim();
  try {
    const { stdout } = await runExecFile(execFileImpl, 'where.exe', ['ffmpeg'], { timeout: 4000 });
    for (const line of String(stdout || '').split(/\r?\n/)) {
      if (safeExists(existsSync, line.trim())) return line.trim();
    }
  } catch {}
  for (const dir of String(envObj.PATH || envObj.Path || '').split(';')) {
    const normalizedDir = dir.trim().replace(/^"(.*)"$/, '$1');
    const candidate = normalizedDir ? path.win32.join(normalizedDir, 'ffmpeg.exe') : '';
    if (safeExists(existsSync, candidate)) return candidate;
  }
  const candidates = [
    envObj.LOCALAPPDATA ? path.win32.join(envObj.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe') : '',
    envObj.USERPROFILE ? path.win32.join(envObj.USERPROFILE, 'scoop', 'shims', 'ffmpeg.exe') : '',
    'C:\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe', 'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe',
  ];
  return candidates.find((candidate) => safeExists(existsSync, candidate)) || null;
}

export async function probeFfmpegCapabilities(ffmpegExe, execFileImpl = execFile) {
  const encoders = { h264_nvenc: false, libx264: false, nvenc: false };
  const captureModes = { gdigrab: false, ddagrab: false };
  if (!ffmpegExe) return { encoders, preferredEncoder: null, captureModes };
  const probe = async (flag) => {
    try {
      const result = await runExecFile(execFileImpl, ffmpegExe, ['-hide_banner', flag], { timeout: 6000 });
      return `${result.stdout}\n${result.stderr}`;
    } catch { return ''; }
  };
  const [encoderText, deviceText, filterText] = await Promise.all([
    probe('-encoders'), probe('-devices'), probe('-filters'),
  ]);
  encoders.h264_nvenc = /\bh264_nvenc\b/.test(encoderText);
  encoders.nvenc = encoders.h264_nvenc;
  encoders.libx264 = /\blibx264\b/.test(encoderText);
  captureModes.gdigrab = /\bgdigrab\b/.test(deviceText);
  captureModes.ddagrab = /\bddagrab\b/.test(deviceText) || /\bddagrab\b/.test(filterText);
  return {
    encoders,
    preferredEncoder: encoders.h264_nvenc ? 'h264_nvenc' : (encoders.libx264 ? 'libx264' : null),
    captureModes,
  };
}

export async function detectWeEnvironment(opts = {}) {
  const platform = opts.platform ?? process.platform;
  const execFileImpl = typeof opts.execFileImpl === 'function' ? opts.execFileImpl : execFile;
  const existsSync = typeof opts.existsSync === 'function' ? opts.existsSync : fs.existsSync;
  const readFileSync = typeof opts.readFileSync === 'function' ? opts.readFileSync : fs.readFileSync;
  const envObj = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const dlcDir = resolveDlcDir(opts);

  if (platform !== 'win32') {
    return {
      ok: true, supported: false, platform, engineMode: 'unsupported', reason: 'windows_only',
      weExe: null, weFound: false, weVersion: null, weSource: null, ffmpegExe: null, ffmpegFound: false,
      encoders: { h264_nvenc: false, libx264: false, nvenc: false }, preferredEncoder: null,
      captureModes: { gdigrab: false, ddagrab: false }, wgcAvailable: false, wgcBridgeExe: null,
      capabilityNote: 'Wallpaper Engine 原版场景桥仅支持 Windows 平台。', readyToRender: false,
    };
  }

  const hklmKeys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 431960',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 431960',
  ];
  const [hkcuPath, runningExe, steamExe, hklmLocations, ffmpegExe] = await Promise.all([
    queryRegistryValue(execFileImpl, 'HKCU\\Software\\WallpaperEngine', 'installPath'),
    detectRunningWeProcessPath(execFileImpl, existsSync),
    detectWeFromSteamLibraries(execFileImpl, existsSync, readFileSync, envObj),
    Promise.all(hklmKeys.map((key) => queryRegistryValue(execFileImpl, key, 'InstallLocation'))),
    opts.skipFfmpeg ? Promise.resolve(null) : detectFfmpegExecutable(execFileImpl, existsSync, envObj, opts.ffmpegExe),
  ]);
  const candidates = [
    [resolveWeExeCandidate(hkcuPath, existsSync), 'hkcu_registry'],
    [runningExe, 'running_process'],
    [steamExe, 'steam_libraryfolders'],
    [resolveWeExeCandidate(hklmLocations[0], existsSync) || resolveWeExeCandidate(hklmLocations[1], existsSync), 'hklm_uninstall'],
  ];
  const selected = candidates.find(([executable]) => executable) || [null, null];
  const [encoders, preferredEncoder, captureModes] = opts.skipFfmpeg
    ? [{ h264_nvenc: false, libx264: false, nvenc: false }, null, { gdigrab: false, ddagrab: false }]
    : await probeFfmpegCapabilities(ffmpegExe, execFileImpl).then((result) => [result.encoders, result.preferredEncoder, result.captureModes]);
  const binWgcExe = path.join(dlcDir, 'wallpaper-scene-engine', 'bin', 'obsidian-prism-wgc-bridge.exe');
  const legacyWgcExe = path.join(dlcDir, 'wallpaper-scene-engine', 'wgc-bridge.exe');
  const wgcBridgeExe = safeExists(existsSync, binWgcExe) ? binWgcExe : (safeExists(existsSync, legacyWgcExe) ? legacyWgcExe : binWgcExe);
  const wgcAvailable = safeExists(existsSync, wgcBridgeExe);
  const engineMode = wgcAvailable ? 'live-wgc' : 'baked-loop';
  const capabilityNote = wgcAvailable
    ? '已检测到 Wave K2 实时 WGC 伴生桥（wgc-bridge.exe），支持原版场景实时流式桥接模式（live-wgc）。'
    : '当前未安装 WGC 伴生桥，使用 100% 原版定制高清循环模式（baked-loop），Wave K2 实时桥接即将就绪。';
  const weExe = selected[0];
  return {
    ok: true, supported: true, platform, weExe, weFound: Boolean(weExe),
    weVersion: readWeVersion(weExe, readFileSync), weSource: selected[1],
    ffmpegExe, ffmpegFound: Boolean(ffmpegExe), encoders, preferredEncoder, captureModes,
    wgcAvailable, wgcBridgeExe, engineMode, capabilityNote,
    readyToRender: Boolean(weExe && ffmpegExe && preferredEncoder && captureModes.gdigrab),
  };
}
