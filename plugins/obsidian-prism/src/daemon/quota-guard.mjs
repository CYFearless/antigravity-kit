import { createHash } from 'node:crypto';

export const MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS = 60_000;

export function quotaAccountHash(email) {
  return email ? createHash('sha256').update(email).digest('hex') : null;
}

export function quotaContextKey(scopeKey, accountHash) {
  return createHash('sha256').update(JSON.stringify([scopeKey.toLowerCase(), accountHash])).digest('hex');
}

export function withoutQuotaForce({ forceRefresh, ...body }) {
  return body;
}

export class QuotaForceRefreshGuard {
  constructor({ cooldownMs = MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS, now = Date.now } = {}) {
    const duration = Number(cooldownMs);
    this.cooldownMs = Number.isFinite(duration) ? Math.max(MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS, duration) : MIN_QUOTA_FORCE_REFRESH_COOLDOWN_MS;
    this.now = now;
    this.entries = new Map();
  }

  slotFor(context, now) {
    let slot = this.entries.get(context);
    if (!slot) {
      for (const [key, entry] of this.entries) {
        if (now - Math.max(entry.lastForceRefreshAt, entry.fetchedAt) >= this.cooldownMs) this.entries.delete(key);
      }
      slot = { lastForceRefreshAt: -Infinity, fetchedAt: -Infinity, result: null };
      this.entries.set(context, slot);
    }
    return slot;
  }

  prepare(body = {}, context = '', allowReplay = true) {
    if (body?.forceRefresh !== true) return { action: 'forward', body: withoutQuotaForce(body || {}), downgraded: false };
    const now = this.now();
    const slot = this.slotFor(context, now);
    const remainingMs = slot.lastForceRefreshAt + this.cooldownMs - now;
    if (remainingMs > 0) {
      if (allowReplay && slot.result && now - slot.fetchedAt < this.cooldownMs)
        return { action: 'cached', result: slot.result, fetchedAt: slot.fetchedAt, remainingMs, downgraded: true };
      return { action: 'forward', body: withoutQuotaForce(body), remainingMs, downgraded: true };
    }
    slot.lastForceRefreshAt = now;
    return { action: 'forward', body, downgraded: false };
  }

  recordSuccess(result, context = '') {
    const fetchedAt = this.now();
    if (result) Object.assign(this.slotFor(context, fetchedAt), { result, fetchedAt });
    return fetchedAt;
  }

  getState(context = '') {
    const slot = this.entries.get(context);
    return {
      cooldownMs: this.cooldownMs,
      lastForceRefreshAt: Number.isFinite(slot?.lastForceRefreshAt) ? slot.lastForceRefreshAt : 0,
      hasCache: !!slot?.result,
      remainingMs: slot ? Math.max(0, slot.lastForceRefreshAt + this.cooldownMs - this.now()) : 0,
    };
  }
}
