"use client";

import type { ReactNode, Ref } from "react";
import { Bookmark } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";

/**
 * A dinner as a pinboard tile: the photo with a day stamp on it, then the name, a note and any flag lines.
 * With `onOpen` the whole tile is one button; without it the tile is plain and `trailing` may hold controls.
 * Flag lines are never clamped.
 */
export function MealTile({
  name,
  photo,
  preview,
  width,
  stamp,
  stampTone = "day",
  note,
  lines,
  favorite,
  onOpen,
  trailing,
  imgRef,
  hint,
  busy = false,
  noteLines = 2,
}: {
  name: string;
  photo: string | null;
  preview?: string | null;
  width?: number | null;
  stamp?: string;
  stampTone?: "day" | "tonight";
  note?: string;
  lines?: ReactNode;
  favorite?: boolean;
  onOpen?: () => void;
  trailing?: ReactNode;
  imgRef?: Ref<HTMLImageElement>;
  hint?: boolean;
  /** A busy night: the word "Busy" under the day stamp (color never carries it alone). */
  busy?: boolean;
  /** How many lines the note may take before it is clamped: 3 for a leftovers night, whose note is all it says. */
  noteLines?: 2 | 3;
}) {
  const body = (
    <>
      <span className="relative block">
        <Photo
          src={photo}
          name={name}
          crop="tile"
          preview={preview}
          width={width}
          imgRef={imgRef}
          hint={hint}
          className="rounded-t-md"
        />
        {stamp && (
          <span className="absolute left-2 top-2 flex flex-col items-start gap-1">
            <span
              className={`rounded-pill px-2 py-0.5 text-label bk-caps shadow-card ${stampTone === "tonight" ? "bg-accent text-on-accent" : "bg-surface text-ink"}`}
            >
              {stamp}
            </span>
            {busy && (
              <span aria-hidden="true" className="rounded-pill bg-surface px-2 py-0.5 text-label text-ink-soft">
                Busy
              </span>
            )}
          </span>
        )}
      </span>
      <span className="block px-3 pt-2 pb-3">
        <span className="line-clamp-2 break-words text-small font-bold">{name}</span>
        {busy && <span className="sr-only">, busy night</span>}
        {note && (
          <span className={`${noteLines === 3 ? "line-clamp-3" : "line-clamp-2"} text-label text-ink-soft`}>
            {note}
          </span>
        )}
        {lines}
        {favorite && (
          <span className="mt-1 block text-ink">
            <Icon icon={Bookmark} size={18} label="Favorite" />
          </span>
        )}
        {trailing}
      </span>
    </>
  );
  // A column from the top: a tile stretched to its row's tallest neighbour keeps its photo at the top, not centred.
  const shell = "relative flex w-full flex-1 flex-col justify-start rounded-md bg-surface text-left text-ink shadow-card";
  return onOpen ? (
    <button type="button" onClick={onOpen} className={`${shell} bk-press bk-lift`}>
      {body}
    </button>
  ) : (
    <div className={shell}>{body}</div>
  );
}
