"use client";

import { useEffect, useState } from "react";
import { wakeLockWorks } from "@/lib/cook/screen-on";

interface Lock {
  release(): Promise<void> | void;
}

/** Holds the screen on while `active`. "cant" when this phone may dim it anyway. Never throws. */
export function useScreenOn(active: boolean): "on" | "cant" {
  const [state, setState] = useState<"on" | "cant">("on");

  useEffect(() => {
    if (!active) return;
    let lock: Lock | null = null;
    let alive = true;

    const standalone = (): boolean => {
      try {
        return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      } catch {
        return false;
      }
    };
    const works = (): boolean => {
      try {
        return wakeLockWorks(navigator.userAgent, standalone(), "wakeLock" in navigator);
      } catch {
        return false;
      }
    };

    const release = () => {
      const held = lock;
      lock = null;
      try {
        void Promise.resolve(held?.release()).catch(() => {});
      } catch {
        // Nothing to give back.
      }
    };

    const request = async () => {
      if (!works()) {
        if (alive) setState("cant");
        return;
      }
      try {
        const got = (await navigator.wakeLock.request("screen")) as Lock;
        if (!alive || lock) {
          void Promise.resolve(got.release()).catch(() => {});
          return;
        }
        lock = got;
        setState("on");
      } catch {
        if (alive) setState("cant");
      }
    };

    const onVisibility = () => {
      release();
      if (document.visibilityState === "visible") void request();
    };
    // pageshow also fires on the first load; only a page restored by back or forward needs a new request.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        release();
        void request();
      }
    };

    void request();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("pagehide", release);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [active]);

  return state;
}
