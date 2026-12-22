"use client";

import { useEffect } from "react";
import { ErrorBanner } from "@/components/ui/states";
import { ScreenHeader } from "@/components/ui/ScreenHeader";

/** What a screen shows when it crashes: plain words and a way back. The error's own words are never shown. */
export function CrashScreen({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <section className="flex flex-1 flex-col">
      <ScreenHeader title="Something went wrong" />
      <div className="bk-gutter pt-4">
        <ErrorBanner message="Basket hit a problem on this screen. Your week and list are safe." actionLabel="Try again" onAction={retry} />
      </div>
    </section>
  );
}
