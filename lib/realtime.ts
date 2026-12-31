import { createBrowserClient } from '@/lib/db/client';

const COALESCE_MS = 150;
/** How long a new connection waits for the database side to say it is listening before reading anyway. */
const LISTENING_MS = 1500;
/** A phone coming back to the foreground within this long of a refetch does not ask for another. */
const VISIBLE_QUIET_MS = 2000;

/**
 * Calls `onChange` whenever one of `tables` changes for this household.
 * Deletes cannot be filtered by household, so a delete anywhere also triggers it;
 * the caller refetches, and never trusts the event's contents.
 * `onStatus(true)` fires once the connection is live; `onChange` follows when the database side is listening too.
 * Coming back to the foreground refetches too, unless one just ran (a quick app switch is not news).
 * Returns the function that stops listening.
 */
export function subscribeHousehold(
  householdId: string,
  tables: string[],
  onChange: () => void,
  onStatus?: (live: boolean) => void,
): () => void {
  const sb = createBrowserClient();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let listening: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let lastRan = Date.now();
  const fire = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (stopped) return;
      lastRan = Date.now();
      onChange();
    }, COALESCE_MS);
  };

  // A household's own row is keyed by id; every other table points at it with household_id.
  const filterFor = (table: string) => `${table === 'households' ? 'id' : 'household_id'}=eq.${householdId}`;

  let channel = sb.channel(`household-${householdId}-${Math.random().toString(36).slice(2, 8)}`);
  for (const table of tables) {
    channel = channel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: filterFor(table) },
        fire,
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table }, fire);
  }
  // The channel says SUBSCRIBED up to a couple of seconds before the database side is listening, and a change made in
  // between is never sent. This message marks the moment it does listen, so that is when to read again: once, not at both.
  channel = channel.on('system', {}, (msg: { extension?: string; status?: string }) => {
    if (msg.extension !== 'postgres_changes' || msg.status !== 'ok') return;
    clearTimeout(listening);
    fire();
  });
  const listen = () => channel.subscribe((status) => {
    if (stopped) return;
    if (status === 'SUBSCRIBED') {
      onStatus?.(true);
      clearTimeout(listening);
      listening = setTimeout(fire, LISTENING_MS);
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      onStatus?.(false);
    }
  });
  // A page just opened may not have read its sign-in yet. Joining without it is refused by the database side for as
  // long as the page stays open, so the other phone's changes would never arrive: the sign-in comes first.
  if (sb.realtime.accessTokenValue) listen();
  else
    void sb.realtime
      .setAuth()
      .catch(() => {})
      .then(() => {
        if (!stopped) listen();
      });

  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRan >= VISIBLE_QUIET_MS) fire();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', fire);

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    clearTimeout(listening);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', fire);
    void sb.removeChannel(channel);
  };
}
