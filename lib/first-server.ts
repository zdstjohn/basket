import "server-only";
import { headers } from "next/headers";
import type { First } from "@/lib/first";

/** The page never waits longer than this for what it shows: past it, the browser reads it as it always could. */
const ENOUGH_MS = 700;

/**
 * Reads what a screen shows while its page is made, when the page is being opened: from the Home Screen, a link or a reload.
 * Going from tab to tab, and the copy the worker keeps for no signal, get the page without it.
 */
export async function readFirst<T>(read: () => Promise<T | null>): Promise<First<T> | null> {
  const h = await headers();
  if (h.get("sec-fetch-mode") !== "navigate") return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<null>((done) => {
      timer = setTimeout(() => done(null), ENOUGH_MS);
    });
    const what = await Promise.race([read(), late]);
    return what && { what, drawn: /iPhone|Android.*Mobile/.test(h.get("user-agent") ?? "") };
  } catch {
    // The browser asks again, and says so if that fails too.
    return null;
  } finally {
    clearTimeout(timer);
  }
}
