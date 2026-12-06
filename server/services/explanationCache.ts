import { createHash } from 'node:crypto';
import type { SupplyExplanation } from '@shared/contracts/explanation';

interface CacheEntry {
  readonly data: SupplyExplanation;
  readonly cachedAt: number;
}

const MAX_CACHE_ENTRIES = 64;
const CACHE_TTL_MS = 10 * 60_000;

export class ExplanationCache {
  private readonly store = new Map<string, CacheEntry>();

  computeKey(payload: unknown): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 24);
  }

  get(key: string): SupplyExplanation | null {
    try {
      const entry = this.store.get(key);
      if (!entry) return null;
      if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
        this.store.delete(key);
        return null;
      }
      this.store.delete(key);
      this.store.set(key, entry);
      return entry.data;
    } catch {
      return null;
    }
  }

  set(key: string, data: SupplyExplanation): void {
    try {
      if (this.store.has(key)) {
        this.store.delete(key);
      } else if (this.store.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) this.store.delete(oldestKey);
      }
      this.store.set(key, { data, cachedAt: Date.now() });
    } catch {
      // Cache failures must never break explanation responses
    }
  }

  clear(): void {
    this.store.clear();
  }
}
