"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { ErrorBanner, Loading } from "@/components/ui/states";
import { cardTitle } from "@/lib/cards/card";
import { createBrowserClient } from "@/lib/db/client";
import { cardPhotoSrcs } from "@/lib/db/queries/meals";

/** One photo of the card. A tap makes it two and a half times as large, to be moved around in; another puts it back. */
export function CardPage({ src, label, className = "" }: { src: string; label: string; className?: string }): ReactElement {
  const [big, setBig] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={big}
      aria-label={`${label}, ${big ? "larger" : "tap to look closer"}`}
      onClick={(e) => {
        const box = e.currentTarget;
        const at = box.getBoundingClientRect();
        // The spot that was tapped stays under the finger.
        const x = at.width > 0 ? (e.clientX - at.left) / at.width : 0.5;
        const y = at.height > 0 ? (e.clientY - at.top) / at.height : 0.5;
        const next = !big;
        setBig(next);
        requestAnimationFrame(() => {
          box.scrollLeft = next ? x * box.scrollWidth - box.clientWidth / 2 : 0;
          box.scrollTop = next ? y * box.scrollHeight - box.clientHeight / 2 : 0;
        });
      }}
      className={`block w-full overflow-auto bg-sunk ${big ? "max-h-[70dvh] cursor-zoom-out" : "cursor-zoom-in"} ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the household's own photo, a signed link or a local blob */}
      <img src={src} alt="" className={`block h-auto ${big ? "w-[250%] max-w-none" : "w-full"}`} />
    </button>
  );
}

/** The photos a recipe was read from. `srcs` are photos already on this phone; otherwise `paths` are signed when it opens. */
export function CardSheet({
  paths = [],
  srcs,
  from,
  onClose,
}: {
  paths?: string[];
  srcs?: string[];
  from: string | null;
  onClose: () => void;
}): ReactElement {
  const sb = useMemo(() => createBrowserClient(), []);
  const [links, setLinks] = useState<string[] | null>(srcs ?? null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const key = paths.join("|");
  useEffect(() => {
    if (srcs) return;
    let alive = true;
    cardPhotoSrcs(sb, key ? key.split("|") : [])
      .then((all) => {
        if (!alive) return;
        setLinks(all);
        setFailed(all.length === 0);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [sb, key, srcs, run]);
  const title = cardTitle(from);
  return (
    <Sheet label={title} title={title} onClose={onClose}>
      <div data-testid="card-sheet" className="flex flex-col gap-3 pb-6">
        {failed ? (
          <div className="px-4">
            <ErrorBanner
              message="We couldn’t open the photo. It needs a signal."
              actionLabel="Try again"
              onAction={() => {
                setFailed(false);
                setRun((n) => n + 1);
              }}
            />
          </div>
        ) : links === null ? (
          <div className="px-4">
            <Loading label="Opening the photo" />
          </div>
        ) : (
          <>
            {links.map((src, i) => (
              <CardPage key={src} src={src} label={links.length > 1 ? `Page ${i + 1}` : "The card"} />
            ))}
            <p className="px-4 text-small text-ink-soft">Tap a photo to look closer.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}
