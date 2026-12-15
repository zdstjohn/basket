"use client";

import { useSyncExternalStore } from "react";
import { retryWithBackoff } from "@/lib/list/single-flight";

/** Every screen the worker keeps for no-signal use (the same list as ALL_PAGES in public/sw-nav.js). */
export const OFFLINE_PAGES = ["/week", "/list", "/cook", "/favorites"];

export type OfflineSaved = { saved: boolean; kept: number; asked: number };

/** The worker's precache-all answer, added up over the screens: ok only when every screen is whole. Null otherwise. */
export function readPrecached(data: unknown): { ok: boolean; kept: number; asked: number } | null {
  const d = data as { type?: unknown; pages?: unknown } | null;
  if (!d || d.type !== "precached" || !d.pages || typeof d.pages !== "object") return null;
  const pages = Object.values(d.pages as Record<string, { ok?: unknown; kept?: unknown; asked?: unknown }>);
  if (pages.length === 0) return null;
  let kept = 0;
  let asked = 0;
  let ok = true;
  for (const p of pages) {
    kept += typeof p?.kept === "number" ? p.kept : 0;
    asked += typeof p?.asked === "number" ? p.asked : 0;
    if (p?.ok !== true) ok = false;
  }
  return { ok, kept, asked };
}

// What the worker last said, shared by every screen that shows it.
const NOT_YET: OfflineSaved = { saved: false, kept: 0, asked: 0 };
let current = NOT_YET;
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function setOfflineSaved(next: OfflineSaved): void {
  current = next;
  for (const f of listeners) f();
}
export const offlineSavedNow = (): OfflineSaved => current;
/** For tests: back to "not answered yet". */
export const resetOfflineSaved = (): void => setOfflineSaved(NOT_YET);

/** How far the phone is with keeping every screen for no-signal use. */
export function useOfflineSaved(): OfflineSaved {
  return useSyncExternalStore(subscribe, offlineSavedNow, () => NOT_YET);
}

/** True once every screen (this one included) is kept for no-signal use. `page` is kept for callers; all screens are saved together. */
export function useOfflineShell(enabled: boolean, page: "/list" | "/cook" = "/list"): boolean {
  void page;
  const { saved } = useOfflineSaved();
  return enabled && saved;
}

const ANSWER_WAIT_MS = 120_000;
/** After this many failed asks in a row it stops, until the phone comes back online or to the foreground. */
const MAX_ASKS = 10;

/**
 * Asks the worker to keep every screen for `user`, and again (5 s, 10 s, 20 s, then every 30 s) until it says all are
 * whole; also again on coming back online or to the foreground. Returns the function that stops it.
 */
export function saveAllForOffline(sw: ServiceWorkerContainer, user: string | undefined): () => void {
  let stopped = false;
  let waiting: ((ok: boolean) => void) | null = null;
  let stopRetry: (() => void) | null = null;
  const onMessage = (e: MessageEvent | { data: unknown }) => {
    const r = readPrecached(e.data);
    if (!r) return;
    setOfflineSaved({ saved: r.ok, kept: r.kept, asked: r.asked });
    waiting?.(r.ok);
    waiting = null;
  };
  sw.addEventListener("message", onMessage as EventListener);
  let asks = 0;
  const ask = async (): Promise<boolean> => {
    if (stopped) return true;
    if (asks >= MAX_ASKS) {
      stopRetry = null;
      return true;
    }
    asks++;
    const reg = await sw.ready;
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), ANSWER_WAIT_MS);
      waiting = (ok) => {
        clearTimeout(timer);
        resolve(ok);
      };
      const message: { type: string; pages: string[]; user?: string } = { type: "precache-all", pages: OFFLINE_PAGES };
      if (user) message.user = user;
      reg.active?.postMessage(message);
    });
  };
  const askUntilSaved = () => {
    if (stopped || current.saved || stopRetry) return;
    void ask().then((ok) => {
      if (!ok && !stopped && !stopRetry) stopRetry = retryWithBackoff(ask);
    });
  };
  const onWake = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (current.saved) return;
    if (asks >= MAX_ASKS) {
      stopRetry?.();
      stopRetry = null;
      asks = 0;
    }
    if (stopRetry) return;
    askUntilSaved();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("online", onWake);
    document.addEventListener("visibilitychange", onWake);
  }
  askUntilSaved();
  return () => {
    stopped = true;
    stopRetry?.();
    sw.removeEventListener("message", onMessage as EventListener);
    if (typeof window !== "undefined") {
      window.removeEventListener("online", onWake);
      document.removeEventListener("visibilitychange", onWake);
    }
  };
}
