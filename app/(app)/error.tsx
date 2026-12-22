"use client";

import { CrashScreen } from "@/components/ui/CrashScreen";

/** A crash on one screen keeps the tabs, so every other screen still opens. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <CrashScreen error={error} retry={retry} />;
}
