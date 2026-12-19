// The wall lives in Vercel Blob, whose free plan allows 10,000 reads every 30
// days. Every write goes through this site and refreshes the shared copy, so a
// copy can stay fresh for hours. An older copy is kept as a spare: when Blob
// refuses to answer, visitors still see the last good wall.
const FRESH = 6 * 3600000, RETRY = 600000, KEEP_SECONDS = 30 * 86400;
export function steadyCache(cache, now = Date.now) {
  const recall = async key => { try { return (await cache?.get(key)) || null; } catch { return null; } };
  const drop = async key => { try { await cache?.delete?.(key); } catch {} };
  const store = async (key, at, value) => { try { await cache?.set(key, { at, value }, { ttl: KEEP_SECONDS }); return true; } catch { return false; } };
  // An old copy must never outlive a change it does not know about.
  const keep = async (key, value) => { if (!await store(key, now(), value)) await drop(key); return value; };
  return {
    keep,
    async load(key, source) {
      const saved = await recall(key);
      if (saved && saved.at > now() - FRESH) return saved.value;
      let value, failure;
      try { value = await source(); } catch (error) { failure = error; }
      // A change saved while this was reading is newer than what was read.
      const latest = await recall(key);
      if (latest && (!saved || latest.at > saved.at)) return latest.value;
      if (!failure) return keep(key, value);
      if (!saved) throw failure;
      console.error('mural (using saved copy):', failure?.name || 'Error', failure?.message || String(failure));
      await store(key, now() - FRESH + RETRY, saved.value);
      return saved.value;
    },
    // After a change, only what storage answers now is good enough.
    async refresh(key, source) {
      try { return await keep(key, await source()); } catch (error) { await drop(key); throw error; }
    }
  };
}
