// Keeps the offline cache small: only the newest `max` saved script/style files stay; saved pages are never touched.
// `keep` (optional) lists files a saved screen needs: they count toward `max` but are never the ones deleted.
// A Cache lists its entries oldest first, so the oldest files (from earlier deploys) go first.
async function trimStatic(cache, max, keep) {
  const statics = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/_next/static/"));
  let over = statics.length - max;
  const drop = [];
  for (const r of statics) {
    if (over <= 0) break;
    if (keep && keep.has(new URL(r.url).pathname)) continue;
    drop.push(r);
    over--;
  }
  await Promise.all(drop.map((r) => cache.delete(r)));
}
if (typeof self !== "undefined") self.trimStatic = trimStatic;
if (typeof module !== "undefined") module.exports = { trimStatic };
