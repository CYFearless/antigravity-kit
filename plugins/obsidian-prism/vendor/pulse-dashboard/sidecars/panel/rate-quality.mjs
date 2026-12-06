// Upstream: ATtacK030130/antigrative-dashboard v0.9.1 (MIT License — Copyright (c) 2026 AG Pulse contributors)
// Integrated & adapted for Obsidian Prism under GPL-3.0-only compatibility terms.
// Summary-only timing checks: no chunk timestamps are exposed by this host.
// These flags mean unmeasurable/suspect, not proof of upstream buffering.
export const RATE_VERSION = 3;
export const RATE_REASONS = ['token-scope', 'duplicate-scope', 'retry-scope', 'short-tool-window', 'short-burst', 'short-outlier', 'nonfinite-rate'];
export const MIN_BURST_STREAM_SECONDS = 0.5;
export const MAX_SHORT_STREAM_SECONDS = 1.0;
export const MAX_SHORT_STREAM_TPS = 800;
export const MIN_SHORT_STREAM_RATIO = 0.1;
export function isShortBurstSample(sample) {
  if (!(sample?.duration > 0) || sample.duration >= MAX_SHORT_STREAM_SECONDS) return false;
  const tokens = sample.decodeTokens ?? sample.responseTokens;
  if (!(tokens > 0)) return false;
  if (typeof sample.tps === 'number' && Number.isFinite(sample.tps) && sample.tps > MAX_SHORT_STREAM_TPS) return true;
  if (sample.duration < MIN_BURST_STREAM_SECONDS && typeof sample.ttft === 'number' && Number.isFinite(sample.ttft) && sample.ttft > 0) {
    const total = sample.ttft + sample.duration;
    if (total > 0 && sample.duration < total * MIN_SHORT_STREAM_RATIO) return true;
  }
  return false;
}
const median = values => {
  const sorted = [...values].sort((a,b)=>a-b), mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
};

export function classifyRates(samples) {
  const profiles = new Map();
  for (const sample of samples) {
    if (sample.reasons.length || !(sample.duration >= 1) || !(sample.tps > 0)) continue;
    const key = sample.profile;
    if (!profiles.has(key)) profiles.set(key, []);
    profiles.get(key).push(sample.tps);
  }
  const limits = new Map();
  for (const [key, rates] of profiles) {
    if (rates.length < 5) continue;
    const center = median(rates), mad = median(rates.map(rate=>Math.abs(rate-center)));
    limits.set(key, Math.max(center*8, center+12*mad));
  }
  for (const sample of samples) {
    const tokens = sample.decodeTokens ?? sample.responseTokens;
    if (!Number.isFinite(sample.tps) && sample.duration > 0 && tokens !== null) sample.reasons.push('nonfinite-rate');
    // A tiny tool-only stream after a much longer wait gives no evidence that
    // its measured interval covers generation of the tool arguments. Keep its
    // usage/TTFT but quarantine its rate. Ordinary short text stays eligible.
    if (sample.duration > 0 && sample.duration < 1 && tokens > 0 && sample.toolOnly &&
        sample.ttft >= 2 && sample.ttft / sample.duration >= 20) sample.reasons.push('short-tool-window');
    // Guard against server-side buffered sub-second bursts even in <5-request
    // sessions where MAD outlier detection has not yet warmed up.
    if (!sample.reasons.includes('short-tool-window') && isShortBurstSample(sample)) sample.reasons.push('short-burst');
    const limit = limits.get(sample.profile);
    sample.outlier = limit !== undefined && sample.tps > limit;
    // Distribution alone never rejects a sustained, potentially real high rate.
    if (sample.outlier && sample.duration < 1 && !sample.reasons.length) sample.reasons.push('short-outlier');
    sample.status = sample.reasons.length ? 'unreliable' : tokens === null || !(sample.duration > 0) ? 'missing' : 'ok';
  }
  return samples;
}
