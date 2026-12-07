import { NextResponse } from 'next/server';
import { isResponse, requireHousehold } from '@/lib/api/household-context';
import { deleteSubscription, mySubscriptions } from '@/lib/db/queries/reminders';
import { sendPush, pushReady } from '@/lib/push/send';
import { pushPayload, testMessage } from '@/lib/reminders/message';

/** Sends "Reminders are on" to the signed-in person's own phones. Five a day; free, so no spend gate. */
export async function POST(req: Request): Promise<NextResponse> {
  const ctx = await requireHousehold();
  if (isResponse(ctx)) return ctx;
  const reply = (status: number, body: object): NextResponse => {
    console.log(`push test ${status}`);
    return NextResponse.json(body, { status });
  };
  if (!pushReady()) return reply(503, { error: 'not_configured' });

  const { data: allowed, error } = await ctx.sb.rpc('push_test_allowed');
  if (error) return reply(500, { error: 'failed' });
  if (!allowed) return reply(429, { error: 'too_many' });

  const rows = await mySubscriptions(ctx.sb);
  if (rows.length === 0) return reply(409, { error: 'no_device' });

  const payload = pushPayload({ ...testMessage(), tag: 'test' }, new URL(req.url).origin);
  let sent = 0;
  for (const r of rows) {
    let result: 'ok' | 'gone' | 'failed';
    try {
      result = await sendPush({ endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }, payload, { ttlSeconds: 300, urgency: 'normal' });
    } catch {
      result = 'failed';
    }
    if (result === 'ok') sent++;
    else if (result === 'gone') {
      try {
        await deleteSubscription(ctx.sb, r.endpoint);
      } catch {
        // It is cleaned up on the next try.
      }
    }
  }
  return reply(200, { sent });
}
