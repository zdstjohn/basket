import { expect, type Page } from "@playwright/test";

/** Longer than the app waits to gather live changes into one read (150 ms, lib/realtime.ts). */
const QUIET_MS = 500;

/**
 * Lets a test make this phone stale on purpose: after `start()` it hears nothing the server says over realtime.
 * `start()` first waits until every channel is really listening and the reads that follow have come back. Without that,
 * a read already on its way could still bring in the change the phone is meant to miss.
 */
export async function holdRealtime(page: Page): Promise<{ start: () => Promise<void>; stop: () => void }> {
  let held = false;
  const waiting = new Set<string>(); // channels joined, not yet listening to the database
  const reads = new Set<unknown>();
  let lastRead = 0;
  const isRead = (url: string) => url.includes("/rest/v1/");
  page.on("request", (r) => {
    if (!isRead(r.url())) return;
    reads.add(r);
    lastRead = Date.now();
  });
  const done = (r: { url(): string }) => {
    if (reads.delete(r)) lastRead = Date.now();
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);

  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    waiting.clear(); // a new connection joins its channels again
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      const { topic, event } = parse(m);
      if (event === "phx_join") waiting.add(topic);
      if (event === "phx_leave") waiting.delete(topic);
      server.send(m);
    });
    server.onMessage((m) => {
      if (held) return;
      const { topic, event, payload } = parse(m);
      ws.send(m);
      if (event === "system" && payload?.extension === "postgres_changes" && payload.status === "ok") {
        waiting.delete(topic);
        lastRead = Date.now(); // the read it sets off is still to come
      }
    });
  });

  return {
    start: async () => {
      await expect
        .poll(() => waiting.size === 0 && reads.size === 0 && Date.now() - lastRead >= QUIET_MS, { timeout: 20_000, intervals: [100] })
        .toBe(true);
      held = true;
    },
    stop: () => {
      held = false;
    },
  };
}

interface Message { topic: string; event: string; payload?: { extension?: string; status?: string } }

/** Realtime sends [join ref, ref, topic, event, payload]. */
function parse(m: string | Buffer): Message {
  if (typeof m !== "string") return { topic: "", event: "" };
  const [, , topic, event, payload] = JSON.parse(m) as [unknown, unknown, string, string, Message["payload"]];
  return { topic, event, payload };
}
