"use client";

import "./globals.css";
import { ghostButton } from "@/lib/ui";

/** Only when the root layout itself fails: it replaces the whole document, so it brings its own html and body. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" data-look="auto">
      <body className="flex min-h-dvh flex-col">
        <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-start gap-4 px-4 py-8">
          <title>Something went wrong · Basket</title>
          <h1 className="text-title text-ink">Something went wrong</h1>
          <p className="text-body text-ink">Basket hit a problem. Your week and list are safe.</p>
          <button type="button" className={ghostButton} onClick={retry}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
