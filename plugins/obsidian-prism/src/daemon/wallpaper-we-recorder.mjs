// Obsidian Prism Wallpaper Engine 离屏场景录制流水线（FFmpeg gdigrab 窗口录制 + 原子缓存落盘）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { assertNotSymlinkSync } from './fs-atomic.mjs';

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const MAX_JOBS_HISTORY = 32;
const clampInt = (val, min, max, fb) => (Number.isFinite(Number(val)) ? Math.max(min, Math.min(max, Math.round(Number(val)))) : fb);

/** 解析 ffmpeg stderr 中的进度秒数。 */
export function parseFfmpegProgressSeconds(stderrText) {
  if (typeof stderrText !== 'string' || !stderrText) return null;
  let lastSec = null;
  for (const m of stderrText.matchAll(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/g)) {
    const sec = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    if (Number.isFinite(sec) && sec >= 0) lastSec = sec;
  }
  return lastSec;
}

/** 构造窗口级 gdigrab 录制参数（禁止整屏 ddagrab）。 */
export function buildFfmpegCaptureArgs({ windowTitle, fps, durationSec, encoder, outputPath }) {
  const inputArgs = ['-f', 'gdigrab', '-framerate', String(fps), '-draw_mouse', '0', '-i', `title=${windowTitle}`];
  const codecArgs = encoder === 'h264_nvenc'
    ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '20']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'];
  return ['-y', '-hide_banner', '-loglevel', 'info', ...inputArgs, '-t', String(durationSec), ...codecArgs, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath];
}

export function atomicRenameFileSync(tmpPath, finalPath) {
  assertNotSymlinkSync(path.dirname(finalPath), 'render cache dir');
  assertNotSymlinkSync(finalPath, 'render cache target');
  let lastErr = null;
  for (let i = 0; i < 3; i += 1) {
    try { fs.renameSync(tmpPath, finalPath); return; } catch (err) {
      lastErr = err;
      if (process.platform !== 'win32' || !['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(err?.code)) throw err;
    }
  }
  if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES', 'EEXIST'].includes(lastErr?.code)) {
    assertNotSymlinkSync(finalPath, 'render cache target');
    fs.copyFileSync(tmpPath, finalPath);
    try { fs.unlinkSync(tmpPath); } catch {}
    return;
  }
  throw lastErr;
}

export function removeSafeDirSync(dirPath, label) {
  try {
    if (assertNotSymlinkSync(dirPath, label)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return true;
    }
  } catch {}
  return false;
}

/** 创建 WE 离屏场景录制控制器。 */
export function createWeRecorder({
  renderedCacheDir, defaultTitle, warmupMs, execFileImpl, spawnImpl, detectEnvironment,
  assertValidWorkshopId, sanitizePropertiesObject, computePropertiesHash, sanitizeWindowTitle,
  execWeCommand, buildOpenWallpaperArgs, buildApplyPropertiesArgs, buildCloseWallpaperArgs,
}) {
  let jobSeq = 0; let latestJobId = null; let activeRender = null;
  const jobs = new Map();

  function recordJob(job) {
    if (!job?.jobId) return;
    while (jobs.size >= MAX_JOBS_HISTORY) {
      let oldestKey = null;
      for (const key of jobs.keys()) {
        if (!activeRender || key !== activeRender.jobId) { oldestKey = key; break; }
      }
      if (!oldestKey) break;
      jobs.delete(oldestKey);
    }
    jobs.set(job.jobId, job);
    latestJobId = job.jobId;
  }

  function runFfmpegAttempt({ ffmpegExe, ffArgs, durationSec, job, renderCtrl }) {
    return new Promise((resolve, reject) => {
      if (renderCtrl.cancelled) { reject(new Error('cancelled')); return; }
      let child;
      try { child = spawnImpl(ffmpegExe, ffArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (err) { reject(err); return; }
      renderCtrl.child = child;
      let stderrTail = ''; let settled = false;
      const done = (err, val) => {
        if (settled) return;
        settled = true;
        if (renderCtrl.child === child) renderCtrl.child = null;
        if (err) reject(err); else resolve(val);
      };
      if (child.stderr && typeof child.stderr.on === 'function') {
        child.stderr.on('data', (chunk) => {
          const text = String(chunk || '');
          stderrTail = (stderrTail + text).slice(-2048);
          const sec = parseFfmpegProgressSeconds(text);
          if (sec !== null && durationSec > 0) job.progress = Math.min(99, Math.max(job.progress, Math.round((sec / durationSec) * 100)));
        });
      }
      if (typeof child.on === 'function') {
        child.on('error', (err) => done(err));
        child.on('close', (code, signal) => {
          if (renderCtrl.cancelled) { done(new Error('cancelled')); return; }
          if (code === 0) { done(null, { code, signal }); return; }
          const detail = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ');
          done(new Error(`ffmpeg exited with code ${code}${detail ? `: ${detail}` : ''}`));
        });
      } else done(new Error('Invalid ffmpeg child process object'));
    });
  }

  function sleepCancelable(ms, renderCtrl) {
    if (ms <= 0 || renderCtrl.cancelled) return Promise.resolve();
    return new Promise((resolve) => {
      renderCtrl.warmupResolve = resolve;
      renderCtrl.warmupTimer = setTimeout(() => { renderCtrl.warmupTimer = null; renderCtrl.warmupResolve = null; resolve(); }, ms);
    });
  }

  async function startSceneRender({
    workshopId, projectJsonPath, properties = {}, width = 1920, height = 1080,
    fps = 60, durationSec = 15, force = false, windowTitle, x = -32000, y = -32000, edgePosition = false,
  } = {}) {
    const id = assertValidWorkshopId(workshopId);
    const cleanProps = sanitizePropertiesObject(properties);
    const propsHash = computePropertiesHash(cleanProps);
    const targetTitle = sanitizeWindowTitle(windowTitle || defaultTitle);
    const w = clampInt(width, 160, 7680, 1920); const h = clampInt(height, 90, 4320, 1080);
    const safeFps = clampInt(fps, 1, 120, 60); const safeDuration = clampInt(durationSec, 1, 300, 15);
    const safeCapture = 'gdigrab';
    const outputPath = path.join(renderedCacheDir, `${id}_${propsHash}.mp4`);

    if (!force) {
      try {
        const st = assertNotSymlinkSync(outputPath, 'rendered cache mp4');
        if (st && st.isFile() && st.size > 0) {
          const jobId = `we-render-${++jobSeq}`; const now = Date.now();
          recordJob({
            jobId, workshopId: id, propsHash, status: 'completed', stage: 'cached', cached: true,
            progress: 100, outputPath, fileSize: st.size, encoder: null, captureMode: safeCapture,
            windowTitle: targetTitle, startedAt: now, finishedAt: now, error: null,
          });
          return { ok: true, jobId, cached: true, status: 'completed', progress: 100, outputPath, propsHash };
        }
      } catch {}
    }

    if (activeRender) return { ok: false, error: 'render_already_running', jobId: activeRender.jobId };
    const filePath = typeof projectJsonPath === 'string' ? projectJsonPath.trim() : '';
    if (!filePath || CONTROL_CHAR_RE.test(filePath)) return { ok: false, error: 'invalid_project_json_path' };

    const jobId = `we-render-${++jobSeq}`;
    const renderCtrl = { jobId, windowTitle: targetTitle, cancelled: false, child: null, warmupTimer: null, warmupResolve: null, promise: null };
    activeRender = renderCtrl;

    let envInfo;
    try {
      envInfo = await detectEnvironment(false);
      if (renderCtrl.cancelled) return { ok: false, error: 'cancelled', jobId };
      if (!envInfo?.supported) return { ok: false, error: 'unsupported_platform', environment: envInfo };
      if (!envInfo.weExe) return { ok: false, error: 'we_not_found', environment: envInfo };
      if (!envInfo.ffmpegExe) return { ok: false, error: 'ffmpeg_not_found', environment: envInfo };
      fs.mkdirSync(renderedCacheDir, { recursive: true, mode: 0o700 });
      assertNotSymlinkSync(renderedCacheDir, 'render cache dir');
    } catch (err) {
      if (activeRender === renderCtrl) activeRender = null;
      throw err;
    } finally {
      if (!envInfo?.supported || !envInfo?.weExe || !envInfo?.ffmpegExe || renderCtrl.cancelled) {
        if (activeRender === renderCtrl) activeRender = null;
      }
    }

    const job = {
      jobId, workshopId: id, propsHash, status: 'running', stage: 'opening', cached: false,
      progress: 0, outputPath, fileSize: 0, encoder: null, captureMode: safeCapture,
      windowTitle: targetTitle, startedAt: Date.now(), finishedAt: null, error: null,
    };
    recordJob(job);

    const runPipeline = async () => {
      let tmpPath = '';
      try {
        await execWeCommand(envInfo.weExe, buildOpenWallpaperArgs({
          projectJsonPath: filePath, windowTitle: targetTitle, width: w, height: h, borderless: true, activate: false, x, y, edgePosition,
        }), { execFileImpl });
        if (renderCtrl.cancelled) throw new Error('cancelled');

        job.stage = 'applying_properties';
        await execWeCommand(envInfo.weExe, buildApplyPropertiesArgs({
          windowTitle: targetTitle, properties: { ...cleanProps, volume: 0 },
        }), { execFileImpl });
        if (renderCtrl.cancelled) throw new Error('cancelled');

        job.stage = 'warming_up';
        await sleepCancelable(warmupMs, renderCtrl);
        if (renderCtrl.cancelled) throw new Error('cancelled');

        job.stage = 'recording';
        const encoderQueue = envInfo.encoders?.h264_nvenc ? ['h264_nvenc', 'libx264'] : ['libx264'];
        let recordedEncoder = null; let lastRecErr = null;
        for (const enc of encoderQueue) {
          if (renderCtrl.cancelled) throw new Error('cancelled');
          tmpPath = path.join(renderedCacheDir, `.${id}_${propsHash}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.part.mp4`);
          const ffArgs = buildFfmpegCaptureArgs({
            windowTitle: targetTitle, fps: safeFps, durationSec: safeDuration, encoder: enc, outputPath: tmpPath,
          });
          try {
            await runFfmpegAttempt({ ffmpegExe: envInfo.ffmpegExe, ffArgs, durationSec: safeDuration, job, renderCtrl });
            const tmpStat = fs.lstatSync(tmpPath);
            if (!tmpStat.isFile() || tmpStat.size <= 0) throw new Error(`ffmpeg produced empty output for ${enc}`);
            recordedEncoder = enc; break;
          } catch (err) {
            lastRecErr = err;
            try { if (tmpPath) fs.unlinkSync(tmpPath); } catch {}
            tmpPath = '';
            if (renderCtrl.cancelled) throw err;
          }
        }
        if (!recordedEncoder || !tmpPath) throw lastRecErr || new Error('ffmpeg recording failed');

        atomicRenameFileSync(tmpPath, outputPath); tmpPath = '';
        job.status = 'completed'; job.stage = 'done'; job.progress = 100;
        job.encoder = recordedEncoder; job.fileSize = fs.lstatSync(outputPath).size; job.finishedAt = Date.now();
      } catch (err) {
        if (tmpPath) try { fs.unlinkSync(tmpPath); } catch {}
        job.status = renderCtrl.cancelled ? 'cancelled' : 'failed';
        job.stage = job.status;
        job.error = renderCtrl.cancelled ? 'cancelled' : (err?.message || String(err));
        job.finishedAt = Date.now();
      } finally {
        try { await execWeCommand(envInfo.weExe, buildCloseWallpaperArgs({ windowTitle: targetTitle }), { execFileImpl }); } catch {}
        if (activeRender === renderCtrl) activeRender = null;
      }
      return { ...job };
    };

    renderCtrl.promise = runPipeline();
    renderCtrl.promise.catch(() => {});
    return { ok: true, jobId, cached: false, status: job.status, progress: job.progress, outputPath, propsHash };
  }

  function getRenderStatus(jobIdOrLatest) {
    const id = !jobIdOrLatest || jobIdOrLatest === 'latest' ? latestJobId : String(jobIdOrLatest);
    if (!id) return { ok: true, status: 'idle', job: null };
    const job = jobs.get(id);
    return job ? { ok: true, ...job, job: { ...job } } : { ok: false, error: 'job_not_found', jobId: id };
  }

  async function waitForRender(jobIdOrLatest) {
    if (activeRender && activeRender.promise && (!jobIdOrLatest || jobIdOrLatest === 'latest' || jobIdOrLatest === activeRender.jobId)) {
      await activeRender.promise;
    }
    return getRenderStatus(jobIdOrLatest);
  }

  async function cancelRender() {
    const ctrl = activeRender;
    if (!ctrl) return { ok: true, cancelled: false, status: 'idle' };
    ctrl.cancelled = true;
    if (ctrl.warmupTimer) { clearTimeout(ctrl.warmupTimer); ctrl.warmupTimer = null; ctrl.warmupResolve?.(); ctrl.warmupResolve = null; }
    if (ctrl.child && typeof ctrl.child.kill === 'function') try { ctrl.child.kill(); } catch {}
    if (ctrl.promise) try { await ctrl.promise; } catch {}
    return { ok: true, cancelled: true, jobId: ctrl.jobId };
  }

  return { startSceneRender, getRenderStatus, waitForRender, cancelRender };
}
