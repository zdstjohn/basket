// Plan my week waits for the one sales read, but never long (P19): the draft is made with no sale foods once this
// says so, and a later answer never reshuffles it. Pure: the clock comes in as arguments.
import type { SalesState } from '@/lib/sales/view';

/** The longest the first draft waits for the sales read. */
export const SALES_WAIT_MS = 2000;

/** True once the sales read has answered (anything but loading), or after SALES_WAIT_MS. */
export function salesSettled(state: SalesState, startedAt: number, now: number): boolean {
  return state !== 'loading' || now - startedAt >= SALES_WAIT_MS;
}
