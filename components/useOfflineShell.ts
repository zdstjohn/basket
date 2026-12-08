"use client";

import { useEffect, useState } from "react";

/** True when a worker message says this page was kept (the worker sends ok: false when it could not keep it). */
export function isKeptMessage(data: unknown, page: string): boolean {
  const d = data as { type?: unknown; page?: unknown; ok?: unknown } | null;
  return !!d && d.type === "precached" && d.page === page && d.ok === true;
}

/**
 * Lets the shopping list (or the cook page) open with no signal: a small service worker (public/sw.js) keeps that page
 * and its scripts. Returns true once they are saved. Only in production builds.
 */
export function useOfflineShell(enabled: boolean, page: "/list" | "/cook" = "/list"): boolean {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!enabled || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let alive = true;
    const onMessage = (e: MessageEvent) => {
      // Test diagnostics only: the e2e helper sets window.__basketDiag; nothing is recorded otherwise.
      (window as unknown as { __basketDiag?: unknown[] }).__basketDiag?.push({ at: Date.now(), data: e.data });
      if (alive && isKeptMessage(e.data, page)) setSaved(true);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const assets = performance
          .getEntriesByType("resource")
          .map((r) => new URL(r.name).pathname)
          .filter((p) => p.startsWith("/_next/static/"));
        reg.active?.postMessage({ type: "precache", page, assets: [...new Set(assets)] });
      })
      .catch(() => {});
    return () => {
      alive = false;
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, [enabled, page]);
  return saved;
}
