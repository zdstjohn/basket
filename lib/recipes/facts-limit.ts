import 'server-only';

/**
 * 30 page reads an hour per household. A week holds at most about 14 dinners and a visit backfills them (and Favorites)
 * three at a time, so a family's real use stays well under it, while a member who keeps clearing `facts_checked_at`
 * gets at most 30 guarded fetches (8 s, 2 MB each) an hour out of the server.
 */
const PER_HOUR = 30;
const HOUR_MS = 3_600_000;
/** Page reads per household in the last hour, counted in this server instance's memory (each instance counts its own). */
const reads = new Map<string, number[]>();

/** True and counts one read when the household is under 30 an hour; false when it is not. */
export function takeFactsSlot(householdId: string, now: number = Date.now()): boolean {
  const recent = (reads.get(householdId) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= PER_HOUR) {
    reads.set(householdId, recent);
    return false;
  }
  recent.push(now);
  reads.set(householdId, recent);
  if (reads.size > 5000) {
    for (const [id, times] of reads) if (times.every((t) => now - t >= HOUR_MS)) reads.delete(id);
  }
  return true;
}

/** Tests only. */
export function resetFactsLimit(): void {
  reads.clear();
}
