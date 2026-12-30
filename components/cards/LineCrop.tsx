"use client";

import type { ReactElement } from "react";
import type { Box } from "@/lib/cards/card";

export interface Page {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

/** The handwriting itself, cut from the photo, with some air around it because the reader's box is only close. */
export function LineCrop({ page, box }: { page: Page; box: Box }): ReactElement {
  const [l, t, r, b] = box;
  const tall = ((b - t) / 1000) * page.height;
  const y = Math.max(0, (t / 1000) * page.height - tall * 0.5);
  const x = Math.max(0, (l / 1000) * page.width - tall * 0.5);
  const h = Math.min(page.height - y, tall * 2);
  // A short line ("3 eggs") takes in more of the card beside it, so it is never blown up to fill the width.
  const w = Math.min(page.width - x, Math.max(((r - l) / 1000) * page.width + tall, h * 5));
  const pct = (n: number) => `${n * 100}%`;
  return (
    <div data-testid="line-crop" className="relative w-full overflow-hidden rounded-sm bg-sunk" style={{ aspectRatio: `${w} / ${h}` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob */}
      <img
        src={page.url}
        alt="This line in the photo"
        className="absolute max-w-none"
        style={{ width: pct(page.width / w), height: pct(page.height / h), left: pct(-x / w), top: pct(-y / h) }}
      />
    </div>
  );
}
