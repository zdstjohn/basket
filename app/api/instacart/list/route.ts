import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerClient } from '@/lib/db/server';
import { getMyHousehold } from '@/lib/db/queries/household';
import { instacartEnv, isInstacartConfigured } from '@/lib/instacart/config';
import { createShoppingListLink, InstacartError, isInstacartLink } from '@/lib/instacart/link';
import type { SendItem } from '@/lib/instacart/line-items';
import { parsePick, withWeek } from '@/lib/week/pick';

/**
 * The Safeway tab's "Shop on Instacart" form posts here (in a new tab). It answers with a redirect: to a fresh
 * Instacart shopping-list link, or back to the list with `ic=<why not>`. Only food names, amounts and units go to
 * Instacart; the title and link back name nobody. Nothing is logged here.
 */

const QtySchema = z
  .object({
    amount: z.number().finite().positive(),
    kind: z.enum(['mass', 'volume', 'count']),
    base: z.enum(['g', 'ml', 'each']),
    countUnit: z.string().max(30).optional(),
  })
  .strip();
const SendItemSchema = z
  .object({ canonical: z.string().trim().min(1).max(100), text: z.string().max(40), qty: QtySchema })
  .strip();
const MAX_LOOKED_AT = 500;
const ItemsSchema = z.array(z.unknown()).max(MAX_LOOKED_AT);

const MAX_ROWS = 100;
const SLOW_MS = 5_000;
const TITLE = 'Basket shopping list';
const BACK = '/list?store=safeway';

/** When each household last got through to Instacart, in this server instance. */
const lastSend = new Map<string, number>();

function tooSoon(householdId: string, now: number): boolean {
  for (const [id, at] of lastSend) if (now - at >= SLOW_MS) lastSend.delete(id);
  if (lastSend.has(householdId)) return true;
  lastSend.set(householdId, now);
  return false;
}

/** A form post from this app's own pages only. */
function sameOrigin(req: Request, origin: string): boolean {
  const from = req.headers.get('origin');
  if (from !== null) return from === origin;
  return req.headers.get('sec-fetch-site') === 'same-origin';
}

/** Each row checked on its own: a bad row is dropped, never the list. Lines carry canonical, text and qty only. */
function readItems(raw: FormDataEntryValue | null): SendItem[] {
  if (typeof raw !== 'string') return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  // Only the first 500 entries are looked at: a longer post is cut, not refused, and at most 100 rows go on.
  const rows = ItemsSchema.safeParse(Array.isArray(json) ? json.slice(0, MAX_LOOKED_AT) : json);
  if (!rows.success) return [];
  const out: SendItem[] = [];
  for (const row of rows.data) {
    const r = SendItemSchema.safeParse(row);
    if (!r.success) continue;
    const { amount, kind, base, countUnit } = r.data.qty;
    out.push({
      canonical: r.data.canonical,
      text: r.data.text,
      qty: countUnit === undefined ? { amount, kind, base } : { amount, kind, base, countUnit },
    });
    if (out.length === MAX_ROWS) break;
  }
  return out;
}

const see = (url: string | URL) => NextResponse.redirect(url, 303);

export async function POST(req: Request) {
  if (!isInstacartConfigured()) return new NextResponse(null, { status: 404 });
  const origin = new URL(req.url).origin;
  if (!sameOrigin(req, origin)) return new NextResponse(null, { status: 403 });

  const sb = await createServerClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return see(new URL('/login?next=/list', origin));
  const household = await getMyHousehold(sb);
  if (!household) return see(new URL('/onboarding', origin));

  let back = new URL(BACK, origin);
  const answer = (ic: string) => see(`${back.href}&ic=${ic}`);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return answer('empty');
  }
  back = new URL(withWeek(BACK, parsePick(form.get('week'))), origin);
  const items = readItems(form.get('items'));
  if (items.length === 0) return answer('empty');
  if (tooSoon(household.id, Date.now())) return answer('slow');

  try {
    const link = await createShoppingListLink(items, { title: TITLE, linkbackUrl: back.href });
    return isInstacartLink(link, instacartEnv()) ? see(link) : answer('unavailable');
  } catch (e) {
    return answer(e instanceof InstacartError ? e.reason : 'unavailable');
  }
}
