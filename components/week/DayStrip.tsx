"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import type { Day } from "@/lib/domain/weeks";
import { dayName, dayShort } from "@/lib/week/format";

export interface StripDay {
  day: Day;
  /** Null on an open night. */
  dinner: { name: string; photo: string | null; preview: string | null; width: number | null } | null;
}

/** The week as seven small photos under tonight's: tap a dinner to open it, or an open night to fill it. */
export function DayStrip({
  days,
  tonight,
  slot,
  onOpen,
}: {
  days: StripDay[];
  tonight: Day | null;
  slot: string;
  onOpen: (day: Day, from: HTMLElement) => void;
}) {
  return (
    // The cells touch, so each is a full-width target even on a 360 px phone; the air between photos is inside them.
    <ul aria-label="The week at a glance" data-testid="day-strip" className="-mx-1 grid grid-cols-7 items-end">
      {days.map(({ day, dinner }) => {
        const on = day === tonight;
        const label = `${dayName(day)}, ${on ? "tonight" : dinner ? "planned" : "open night"}`;
        const word = (
          <span aria-hidden="true" className={`text-label ${on ? "font-bold text-accent" : "text-ink-soft"}`}>
            {dayShort(day)}
          </span>
        );
        const cell = "flex w-full min-w-0 flex-col items-center gap-1.5 px-[3px] text-center no-underline bk-press";
        return (
          <li key={day} className="min-w-0">
            {dinner ? (
              <button type="button" aria-label={label} className={cell} onClick={(e) => onOpen(day, e.currentTarget)}>
                <span className={`block w-full rounded-md ${on ? "border-2 border-accent p-0.5" : ""}`}>
                  <Photo
                    src={dinner.photo}
                    name={dinner.name}
                    crop="thumb"
                    preview={dinner.preview}
                    width={dinner.width}
                    className={`rounded-sm ${on ? "aspect-[4/5]!" : ""}`}
                  />
                </span>
                {word}
              </button>
            ) : (
              <Link href={`/week/add?day=${day}&slot=${slot}`} aria-label={label} className={cell}>
                <span className={`block w-full rounded-md ${on ? "border-2 border-accent p-0.5" : ""}`}>
                  <span className={`grid place-items-center rounded-sm bg-surface text-ink ${on ? "aspect-[4/5]" : "aspect-thumb"}`}>
                    <Icon icon={Plus} size={18} />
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
