import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAnonClient } from '@/lib/db/anon';
import { fakeOn } from '@/lib/fake';
import { pushReady, sendPush } from '@/lib/push/send';
import { dbDeps, runReminders } from '@/lib/reminders/run';

// The reminders tick (0024 reminders_tick -> cron_call), every 15 minutes, with a fresh single-use token as the bearer,
// exactly like the basket check. The token is claimed through cron_ok before anything else; a header that is not
// exactly `Bearer <64 lowercase hex>` is refused before any database call. Each reminder is claimed before it is sent,
// so a second run sends nothing twice. The token, endpoints and dinner names are never logged or echoed.

export const maxDuration = 60;

const BEARER = /^Bearer ([0-9a-f]{64})$/;
const Body = z.object({ at: z.string().optional() }).strict();

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
const failed = () => NextResponse.json({ error: 'failed' }, { status: 500 });
const notConfigured = () => NextResponse.json({ error: 'not_configured' }, { status: 503 });

async function readBody(req: Request): Promise<{ at?: string } | null> {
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
  const started = Date.now();
  const token = BEARER.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return unauthorized();

  const body = await readBody(req);
  if (!body) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  // The e2e clock: honoured only with PUSH_FAKE, ignored otherwise.
  let now = new Date();
  if (body.at !== undefined && fakeOn('PUSH_FAKE')) {
    const at = new Date(body.at);
    if (Number.isNaN(at.getTime())) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
    now = at;
  }

  const sb = createAnonClient();
  const claim = await sb.rpc('cron_ok', { token, job: 'reminders' });
  if (claim.error) {
    console.error('reminders failed', `cron_ok ${claim.error.code}`);
    return failed();
  }
  if (claim.data !== true) return unauthorized();

  // Before material or any claim: a misconfigured deploy claims nothing, so that evening's summary still goes out
  // once the environment is fixed.
  if (!pushReady()) return notConfigured();

  try {
    const r = await runReminders({
      ...dbDeps(sb, token),
      send: sendPush,
      now,
      origin: new URL(req.url).origin,
      elapsedMs: () => Date.now() - started,
    });
    console.log(`reminders ${r.sent} sent, ${r.gone} gone, ${r.failed} failed, ${r.claimFailed} claims failed`);
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof Error && e.message === 'push_not_configured') return notConfigured();
    console.error('reminders failed', e instanceof Error && /^reminders_\w+ \w+$/.test(e.message) ? e.message : 'unknown');
    return failed();
  }
}
