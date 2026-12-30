"use client";

import { useEffect, useState } from "react";

/** What a screen shows, read on the server and sent with the page, so the first screen of a visit does not wait for the app
 *  to start and then ask for it. */
export interface First<T> {
  what: T;
  /** Drawn in the page itself. Only on phones: a laptop's page is laid out another way, which only the browser can tell. */
  drawn: boolean;
}

// Only the page the visit opened on. The browser keeps that page's payload for Back, and by then it is old.
let used = false;

/** What came with the page, on the first screen of a visit and only if it `fits` what is asked for now; otherwise null. */
export function useFirst<T>(sent: First<T> | null, fits: (what: T) => boolean): First<T> | null {
  const [first] = useState(() => (sent && (typeof window === "undefined" || !used) && fits(sent.what) ? sent : null));
  useEffect(() => {
    used = true;
  }, []);
  return first;
}
