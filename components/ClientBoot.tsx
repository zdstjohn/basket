"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { bootHand, HAND_KEY } from "@/lib/hand";
import { applyLook, LOOK_KEY } from "@/lib/look";

/** Keeps the page's look (and the status-bar color) and hand in step with the device setting. Renders nothing. */
export function ClientBoot() {
  const pathname = usePathname();

  // On mount, and again after every navigation: Next may re-emit the theme-color tags.
  useEffect(() => {
    applyLook();
  }, [pathname]);

  // React draws <html> afresh when the server's page and this one differ (a saved page opened on another day), which
  // drops the hand the inline script had set.
  useEffect(() => bootHand(HAND_KEY), []);

  // Another tab changed a setting.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOOK_KEY || e.key === null) applyLook();
      if (e.key === HAND_KEY || e.key === null) bootHand(HAND_KEY);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Safari applies :active to buttons only when the page has a touch listener, so the press state needs one.
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

  return null;
}
