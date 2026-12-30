"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { useWeekHref } from "@/components/useWeekPick";
import { Photo } from "@/components/ui/Photo";
import type { Day } from "@/lib/domain/weeks";
import { dayName, dayShort } from "@/lib/week/format";

export interface StripDay {
  day: Day;
  /** Null on an open night. */
  dinner: { name: string; photo: string | null; preview: string | null; width: number | null } | null;
}

/** The mark on the dinner that leads the page (tonight's, or next week's first): a line around the photo, a hair of the page between them, so the photo keeps its full size. */
const RING = "ring-2 ring-accent ring-offset-2 ring-offset-ground";

/** The week as seven small photos under tonight's: tap a dinner to open it, or an open night to fill it. */
export function DayStrip({
  days,
  tonight,
  lead,
  slot,
  onOpen,
}: {
  days: StripDay[];
  tonight: Day | null;
  /** The day whose dinner is the large photo above and the words below. */
  lead: Day | null;
  slot: string;
  onOpen: (day: Day, from: HTMLElement) => void;
}) {
  const weekHref = useWeekHref();
  return (
    // The cells touch, so each is a full-width target even on a 360 px phone; the air between photos is inside them.
    <ul aria-label="The week at a glance" data-testid="day-strip" className="mx-[calc(var(--bk-strip-gap)/-2)] grid grid-cols-7 items-end">
      {days.map(({ day, dinner }) => {
        const on = day === lead;
        const label = `${dayName(day)}, ${day === tonight ? "tonight" : dinner ? "planned" : "open night"}`;
        const word = (
          <span aria-hidden="true" className={`text-label text-[length:min(0.8125rem,max(13px,4.2vw))] ${on ? "font-bold text-accent" : "text-ink-soft"}`}>
            {dayShort(day)}
          </span>
        );
        const cell = "flex w-full min-w-0 flex-col items-center gap-[var(--bk-strip-label)] px-[calc(var(--bk-strip-gap)/2)] text-center no-underline bk-press";
        return (
          <li key={day} className="min-w-0">
            {dinner ? (
              <button type="button" aria-label={label} className={cell} onClick={(e) => onOpen(day, e.currentTarget)}>
                <span className={`block w-full rounded-sm ${on ? RING : ""}`}>
                  <Photo
                    src={dinner.photo}
                    name={dinner.name}
                    crop="thumb"
                    preview={dinner.preview}
                    width={dinner.width}
                    className={`rounded-sm ${on ? "aspect-[47/62]!" : "aspect-[47/50]!"}`}
                  />
                </span>
                {word}
              </button>
            ) : (
              <Link href={weekHref(`/week/add?day=${day}&slot=${slot}`)} aria-label={label} className={cell}>
                <span className={`block w-full rounded-sm ${on ? RING : ""}`}>
                  <span className={`grid place-items-center rounded-sm bg-surface text-ink ${on ? "aspect-[47/62]" : "aspect-[47/50]"}`}>
                    <Icon icon={Plus} size={20} />
                  </span>
                </span>
                {word}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
