// What Use it up shows before the network answers: this week's foods as the list last cached them on this phone.
import { loadListCache, rememberedWeek } from '@/lib/list/offline';
import type { ListInputs } from '@/lib/useWeekList';

/** This week's foods as the list last cached them on this phone, or null (no remembered week for this household and week start, or no cache). */
export function cachedUseUp(householdId: string, weekStart: string): string[] | null {
  const id = rememberedWeek(householdId, weekStart);
  if (!id) return null;
  const raw = loadListCache<ListInputs>(id);
  if (!raw) return null;
  // A list cached before this release has no foods.
  return raw.useUp ?? [];
}
