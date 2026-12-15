"use client";

import { useSyncExternalStore } from "react";

/** The iPad-landscape-and-laptop layout (the CSS `wide` variant in globals.css). */
export const WIDE_QUERY = "(min-width: 1024px) and (min-height: 600px)";

/** Whether a media query matches now, kept live. The server and the first paint answer false (the phone layout). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => (typeof window !== "undefined" && !!window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  );
}
