import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAnonClient } from '@/lib/db/anon';
import { refreshBasket } from '@/lib/sales/refresh';

// The weekly basket check, called by the database's scheduled tick (0023 basket_tick -> cron_call) with a fresh
// single-use token as the bearer. No long-lived secret, no cookies, no household. The token is claimed through
// cron_ok, compared inside the database; a header that is not exactly `Bearer <64 lowercase hex>` is refused before
// any database call. A second run does no harm: a claimed token can never be claimed again, and the check writes
// only what is still due. The token, the header and any URL are never logged or echoed.

export const maxDuration = 60;

const BEARER = /^Bearer ([0-9a-f]{64})$/;
const Body = z.object({ only: z.string().regex(/^[A-Za-z0-9]{1,20}$/).optional() }).strict();

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
const failed = () => NextResponse.json({ error: 'failed' }, { status: 500 });

async function readBody(req: Request): Promise<{ only?: string } | null> {
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return null;
  }
  if (raw.trim() === '') return {};
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = Body.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export async function POST(req: Request): Promise<Response> {
  const token = BEARER.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return unauthorized();

  const body = await readBody(req);
  if (!body) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const sb = createAnonClient();
  const claim = await sb.rpc('cron_ok', { token, job: 'basket' });
  if (claim.error) {
    console.error('basket check failed', `cron_ok ${claim.error.code}`);
    return failed();
  }
  if (claim.data !== true) return unauthorized();

  try {
    return NextResponse.json(await refreshBasket(sb, token, { only: body.only }));
  } catch (e) {
    console.error('basket check failed', e instanceof Error ? e.message : 'unknown');
    return failed();
  }
}
