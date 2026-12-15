"use client";

import { useEffect } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { syncSubscription } from "@/lib/push/client";
import { saveAllForOffline } from "@/components/useOfflineShell";

/**
 * Registers the service worker (public/sw.js) for every signed-in screen, so the app can be installed, and asks it to
 * keep every screen for no-signal use on the first open. Production builds only: in dev a worker would serve stale files.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let stop: (() => void) | null = null;
    let alive = true;
    const sb = createBrowserClient();
    navigator.serviceWorker
      .register("/sw.js")
      .then(async () => {
        void syncSubscription(sb);
        // The session is read from this phone (no network), so iPhone's worker can know whose copy it keeps.
        const user = (await sb.auth.getSession().catch(() => null))?.data.session?.user.id;
        if (alive) stop = saveAllForOffline(navigator.serviceWorker, user);
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  return null;
}
