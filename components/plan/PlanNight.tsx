"use client";

import Link from "next/link";
import { Shuffle } from "lucide-react";
import { FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { SkeletonLines } from "@/components/ui/states";
import type { OpenWhy } from "@/lib/domain/plan";
import type { Meal, Person } from "@/lib/domain/types";
import { addsLine, exhaustedLine, openWhy, PLAN_COPY } from "@/lib/domain/plan-words";
import type { Day } from "@/lib/domain/weeks";
import { quietLink } from "@/lib/ui";
import { dayName, dayShort } from "@/lib/week/format";

const LEFTOVERS = "Leftovers";

/** The search for a night, as Add a meal opens it. */
const searchHref = (day: Day, slot: string): string => `/week/add?day=${day}&slot=${slot}`;

export type PlanNightProps =
  | {
      kind: "draft";
      day: Day;
      busy: boolean;
      name: string;
      photo: string | null;
      reason: string;
      note: string;
      addsCents: number | null;
      pricing: boolean;
      exhausted: boolean;
      slot: string;
      onTryAnother: () => void;
      onWhy?: () => void;
    }
  // `meal` and `people` are for the allergy line: a dinner already planned warns here as it does everywhere else.
  | { kind: "fixed"; day: Day; name: string; photo: string | null; note: string; meal?: Meal; people?: Person[] }
  | { kind: "leftovers"; day: Day; mealName: string; photo: string | null; note: string; meal?: Meal; people?: Person[] }
  | { kind: "open"; day: Day; busy: boolean; why: OpenWhy; slot: string }
  | { kind: "finding"; day: Day; busy: boolean }
  | { kind: "past"; day: Day };

function DayLabel({ day, busy }: { day: Day; busy?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="text-label bk-caps text-ink-soft">{dayShort(day)}</span>
      {busy && <span className="text-label text-ink-soft">{PLAN_COPY.busyNight}</span>}
    </span>
  );
}

function DraftTag() {
  return <span className="ml-auto shrink-0 rounded-xs bg-sunk px-2 py-0.5 text-label text-ink">{PLAN_COPY.draftTag}</span>;
}

function SearchLink({ day, slot }: { day: Day; slot: string }) {
  return (
    <Link href={searchHref(day, slot)} className={`${quietLink} shrink-0`}>
      Search<span className="sr-only"> for {dayName(day)}</span>
    </Link>
  );
}

/** A quiet row: a night already planned, a leftovers night, or a night already gone by. */
function QuietRow({
  day, photo, name, title, note, meal, people = [],
}: { day: Day; photo?: string | null; name?: string; title: string; note?: string; meal?: Meal; people?: Person[] }) {
  const allergies = meal ? flagsOf(meal, people).filter((f) => f.kind === "allergy") : [];
  return (
    <li data-testid={`plan-night-${day}`} className="flex min-h-12 items-center gap-3 rounded-md bg-sunk px-3 py-2">
      <span className="w-10 shrink-0 text-label bk-caps text-ink-soft">{dayShort(day)}</span>
      {name !== undefined && <Photo src={photo ?? null} name={name} crop="thumb" className="w-10 shrink-0 rounded-sm" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="break-words text-small font-semibold text-ink">{title}</span>
        {note && <span className="break-words text-label text-ink-soft">{note}</span>}
        <FlagLines flags={allergies} people={people} />
      </span>
    </li>
  );
}

/** One night of the draft, in one of its kinds. */
export function PlanNight(props: PlanNightProps) {
  const { day } = props;

  if (props.kind === "fixed") {
    return <QuietRow day={day} photo={props.photo} name={props.name} title={props.name} note={props.note} meal={props.meal} people={props.people} />;
  }
  if (props.kind === "leftovers") {
    return <QuietRow day={day} photo={props.photo} name={props.mealName} title={LEFTOVERS} note={props.note} meal={props.meal} people={props.people} />;
  }
  if (props.kind === "past") {
    return <QuietRow day={day} title={PLAN_COPY.nothingPlanned} />;
  }

  if (props.kind === "open") {
    return (
      <li
        data-testid={`plan-night-${day}`}
        className="flex min-h-12 items-center gap-3 rounded-md border-[1.5px] border-dashed border-line-strong px-3 py-2"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <DayLabel day={day} busy={props.busy} />
          <span className="break-words text-label text-ink-soft">
            {PLAN_COPY.leftOpen} · {openWhy(props.why)}
          </span>
        </span>
        <SearchLink day={day} slot={props.slot} />
      </li>
    );
  }

  if (props.kind === "finding") {
    return (
      <li data-testid={`plan-night-${day}`} className="flex flex-col gap-2 rounded-md bg-surface shadow-card p-3">
        <span className="flex items-center gap-2">
          <DayLabel day={day} busy={props.busy} />
          <DraftTag />
        </span>
        <span className="flex items-center gap-3">
          <span aria-hidden="true" className="size-14 shrink-0 rounded-sm bg-sunk" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="text-small text-ink-soft">{PLAN_COPY.finding}</span>
            <SkeletonLines lines={1} size="small" />
          </span>
        </span>
      </li>
    );
  }

  // A drafted dinner.
  const adds = props.pricing && props.addsCents === null ? null : addsLine(props.addsCents);
  return (
    <li data-testid={`plan-night-${day}`} className="flex flex-col gap-2 rounded-md bg-surface shadow-card p-3">
      <span className="flex items-center gap-2">
        <DayLabel day={day} busy={props.busy} />
        <DraftTag />
      </span>
      {/* No aria-label: it would hide the reason and the swap line from screen readers (M12). */}
      <button
        type="button"
        onClick={props.onWhy}
        className="flex min-h-11 w-full items-start gap-3 rounded-sm text-left bk-press"
      >
        <Photo src={props.photo} name={props.name} crop="thumb" className="w-14 shrink-0 rounded-sm" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-2 break-words text-small font-semibold text-ink">{props.name}</span>
          <span className="break-words text-label font-semibold text-ink">{props.reason}</span>
          {props.note && <span className="break-words text-label text-ink-soft">{props.note}</span>}
        </span>
        <span className="sr-only">. Why this dinner</span>
      </button>
      <span className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          className="shrink-0"
          aria-disabled={props.exhausted || undefined}
          onClick={() => {
            if (!props.exhausted) props.onTryAnother();
          }}
        >
          <Icon icon={Shuffle} size={18} />
          Try another
        </Button>
        {adds && <span className="bk-price text-right text-small text-ink-soft">{adds}</span>}
      </span>
      {props.exhausted && (
        <span className="flex items-center justify-between gap-2">
          <span className="break-words text-label text-ink-soft">{exhaustedLine(day)}</span>
          <SearchLink day={day} slot={props.slot} />
        </span>
      )}
    </li>
  );
}
