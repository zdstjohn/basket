"use client";

import { useOfflineSaved } from "@/components/useOfflineShell";

/** True where the app keeps screens for no-signal use: production builds with a service worker. */
export const offlineSupported = (): boolean =>
  process.env.NODE_ENV === "production" && typeof navigator !== "undefined" && "serviceWorker" in navigator;

/** One small line on Household: whether every screen is kept on this phone for no signal. */
export function OfflineSavedLine({
  enabled = offlineSupported(),
  testId = "offline-saved",
  announce = true,
}: {
  enabled?: boolean;
  testId?: string;
  /** False for a second copy on the same screen (the side menu), so a screen reader hears it once. */
  announce?: boolean;
}) {
  const { saved, kept, asked } = useOfflineSaved();
  if (!enabled || (!saved && asked === 0)) return null;
  return (
    <p className="text-small text-ink-soft" role={announce ? "status" : undefined} data-testid={testId}>
      {saved ? "Saved for offline · all screens" : `Saving for offline… ${kept} of ${asked}`}
    </p>
  );
}
