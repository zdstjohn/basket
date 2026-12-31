"use client";

import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { Plus } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { useWeekHref } from "@/components/useWeekPick";
import { Photo } from "@/components/ui/Photo";
import type { Day } from "@/lib/domain/weeks";
import { dayName } from "@/lib/week/format";

export interface RowDinner {
  name: string;
  photo: string | null;
  preview: string | null;
  width: number | null;
  /** "Maya’s pick", when a kid chose it. */
  pick?: string | null;
  note: string;
  /** Allergy lines: never clamped. */
  lines: ReactNode;
  /** "55 min", or null while unknown. */
  minutes: string | null;
}

// A phone stacks the day over the name; a laptop gives the day its own column.
const ROW =
  "flex w-full items-center gap-3 py-3 text-left text-ink no-underline bk-press wide:grid wide:min-h-[min(calc((100svh-17rem)/7),6rem)] wide:grid-cols-[5.75rem_minmax(0,1fr)_auto_auto] wide:gap-[var(--bk-card-gap)] wide:py-2";
const THUMB = "w-[66px] shrink-0 aspect-[66/46]! rounded-sm";

/** One night of the week as a line on the page: the day, the dinner in the display face, how long, and its photo. */
export function DayRow({
  day,
  tonight,
  busy,
  slot,
  dinner,
  onOpen,
  imgRef,
}: {
  day: Day;
  tonight: boolean;
  busy: boolean;
  slot: string;
  dinner: RowDinner | null;
  onOpen: () => void;
  imgRef?: Ref<HTMLImageElement>;
}) {
  const weekHref = useWeekHref();
  const when = (
    <span className={`block text-small wide:text-day ${tonight ? "font-bold text-accent" : "text-ink-soft"}`}>
      {tonight ? "Tonight" : dayName(day)}
      {busy && (
        <span aria-hidden="true" className="font-normal text-ink-soft wide:block">
          <span className="wide:hidden">, </span>
          <span className="wide:hidden">quick</span>
          <span className="hidden wide:inline">Quick</span>
        </span>
      )}
    </span>
  );
  if (!dinner) {
    return (
      <Link href={weekHref(`/week/add?day=${day}&slot=${slot}`)} className={ROW}>
        <span className="min-w-0 flex-1 wide:contents">
          {when}
          <span className="block font-display text-dish text-ink-soft wide:text-title">
            {busy ? "Add a quick dinner" : "Add a dinner"}
            {busy && <span className="sr-only">, quick night</span>}
          </span>
        </span>
        <span className="hidden wide:block" />
        <span aria-hidden="true" className={`${THUMB} grid place-items-center bg-surface`}>
          <Icon icon={Plus} size={22} />
        </span>
      </Link>
    );
  }
  return (
    <button type="button" onClick={onOpen} className={ROW}>
      <span className="min-w-0 flex-1 wide:contents">
        {when}
        <span className="block min-w-0">
          <span data-row-name className="break-words font-display text-dish wide:text-title">{dinner.name}</span>
          {busy && <span className="sr-only">, quick night</span>}
          {dinner.pick && <span className="block break-words text-label font-bold text-accent">{dinner.pick}</span>}
          {dinner.note && <span className="block break-words text-label text-ink-soft">{dinner.note}</span>}
          {dinner.lines}
        </span>
      </span>
      <span className="hidden whitespace-nowrap text-small text-ink-soft wide:block">{dinner.minutes}</span>
      <Photo
        src={dinner.photo}
        name={dinner.name}
        crop="thumb"
        preview={dinner.preview}
        width={dinner.width}
        imgRef={imgRef}
        className={THUMB}
      />
    </button>
  );
}
