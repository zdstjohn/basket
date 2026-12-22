"use client";

import { CrashScreen } from "@/components/ui/CrashScreen";

/** Sign-in, setup, invites, and a failure in the signed-in layout itself. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col">
      <CrashScreen error={error} retry={retry} />
    </main>
  );
}
