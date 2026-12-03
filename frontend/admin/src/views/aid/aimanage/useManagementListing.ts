import { useEffect, useState } from 'react';
import { useUserStore } from '@/store/useUserStore';

interface Entry {
  data?: unknown;
  expiresAt: number;
  pending?: Promise<unknown>;
}
const cache = new Map<string, Entry>();
const ttl = 30_000;
const scope = (state: ReturnType<typeof useUserStore.getState>) =>
  [state.token, state.id, ...state.permissions].join('|');
useUserStore.subscribe((state, previous) => {
  if (scope(state) !== scope(previous)) cache.clear();
});

export function invalidateManagementListing(prefix: string) {
  for (const [key, entry] of cache) {
    if (key.startsWith(prefix)) cache.set(key, { data: entry.data, expiresAt: 0 });
  }
}

/** 同一登录会话内复用读取，过期数据可先显示并后台更新。 */
export function useManagementListing<T>(key: string | null, load: () => Promise<T>, revision = 0) {
  const session = useUserStore(scope);
  const [state, setState] = useState<{ key: string; session: string; revision: number; failed: boolean }>();
  useEffect(() => {
    if (!key) return;
    let current = true;
    let entry = cache.get(key);
    if (!entry) {
      entry = { expiresAt: 0 };
      cache.set(key, entry);
      if (cache.size > 100) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
    }
    const owned = entry;
    if (owned.expiresAt <= Date.now() && !owned.pending) {
      owned.pending = load().then(data => {
        owned.data = data;
        owned.expiresAt = Date.now() + ttl;
      }).finally(() => { owned.pending = undefined; });
    }
    const finish = (failed: boolean) => {
      if (current && cache.get(key) === owned) setState({ key, session, revision, failed });
    };
    if (owned.pending) void owned.pending.then(() => finish(false), () => finish(true));
    else finish(false);
    return () => { current = false; };
    // key includes every query parameter and revision represents explicit invalidation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, session, revision]);
  const settled = state?.key === key && state.session === session && state.revision === revision;
  const data = key ? cache.get(key)?.data as T | undefined : undefined;
  return { data, loading: key != null && data === undefined && !settled, failed: Boolean(settled && state?.failed) };
}
