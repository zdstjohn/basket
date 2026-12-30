"use client";

import Link from "next/link";
import { useWeekHref } from "@/components/useWeekPick";
import { FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Photo } from "@/components/ui/Photo";
import { SkeletonLines } from "@/components/ui/states";
import type { OpenWhy } from "@/lib/domain/plan";
import type { Meal, Person } from "@/lib/domain/types";
import { addsLine, exhaustedLine, openWhy, PLAN_COPY } from "@/lib/domain/plan-words";
import type { Day } from "@/lib/domain/weeks";
import { quietLink, textAction } from "@/lib/ui";
import { dayName } from "@/lib/week/format";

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
      /** "Maya’s pick", when a kid chose it. */
      pick?: string | null;
      reason: string | null;
      isNew: boolean;
      /** The picked cuisine a new recipe was found for: said in place of "new recipe". */
      cuisine: string | null;
      note: string;
      addsCents: number | null;
      pricing: boolean;
      exhausted: boolean;
      slot: string;
      onTryAnother: () => void;
      onWhy?: () => void;
    }
  // `meal` and `people` are for the allergy line: a dinner already planned warns here as it does everywhere else.
  | { kind: "fixed"; day: Day; tonight?: boolean; name: string; photo: string | null; note: string; meal?: Meal; people?: Person[] }
  | { kind: "leftovers"; day: Day; tonight?: boolean; mealName: string; photo: string | null; note: string; meal?: Meal; people?: Person[] }
  | { kind: "open"; day: Day; busy: boolean; why: OpenWhy; slot: string }
  | { kind: "finding"; day: Day; busy: boolean }
  | { kind: "past"; day: Day };

/**
 * "Tuesday, quick" for a night kept quick, "Saturday, new recipe" for one with a recipe the family has not had, or its
 * cuisine when they picked some: "Tuesday, Mexican, quick".
 */
function DayLabel({ day, quick, isNew, cuisine, strong = false, tonight = false }: { day: Day; quick?: boolean; isNew?: boolean; cuisine?: string | null; strong?: boolean; tonight?: boolean }) {
  return (
    <span className={`block text-small font-semibold ${strong ? "text-ink" : "text-ink-soft"}`}>
      {[tonight ? "Tonight" : dayName(day), cuisine, quick && "quick", isNew && !cuisine && "new recipe"].filter(Boolean).join(", ")}
    </span>
  );
}

// Each night carries its own rule under it, so the two columns of a laptop line up.
const ITEM = "border-b border-line py-2.5";
const ROW = `flex items-center gap-[var(--bk-photo-gap)] ${ITEM}`;
const THUMB = "w-[118px] max-[389px]:w-24 shrink-0 aspect-[118/88]! rounded-md";

function SearchLink({ day, slot }: { day: Day; slot: string }) {
  const weekHref = useWeekHref();
  return (
    <Link href={weekHref(searchHref(day, slot))} className={`${quietLink} shrink-0`}>
      Search<span className="sr-only"> for {dayName(day)}</span>
    </Link>
  );
}

/** A quiet row: a night already planned, a leftovers night, or a night already gone by. */
function QuietRow({
  day, tonight, photo, name, title, note, meal, people = [],
}: { day: Day; tonight?: boolean; photo?: string | null; name?: string; title: string; note?: string; meal?: Meal; people?: Person[] }) {
  const allergies = meal ? flagsOf(meal, people).filter((f) => f.kind === "allergy") : [];
  return (
    <li data-testid={`plan-night-${day}`} className={ROW}>
      {name !== undefined && <Photo src={photo ?? null} name={name} crop="thumb" className={THUMB} />}
      <span className="min-w-0 flex-1">
        <DayLabel day={day} tonight={tonight} />
        <span className="block break-words font-display text-dish-plan text-ink">{title}</span>
        {note && <span className="mt-0.5 block break-words text-meta text-ink-soft">{note}</span>}
        <FlagLines flags={allergies} people={people} />
      </span>
    </li>
  );
}

/** One night of the draft, in one of its kinds. */
export function PlanNight(props: PlanNightProps) {
  const { day } = props;

  if (props.kind === "fixed") {
    return <QuietRow day={day} tonight={props.tonight} photo={props.photo} name={props.name} title={props.name} note={props.note} meal={props.meal} people={props.people} />;
  }
  if (props.kind === "leftovers") {
    return <QuietRow day={day} tonight={props.tonight} photo={props.photo} name={props.mealName} title={LEFTOVERS} note={props.note} meal={props.meal} people={props.people} />;
  }
  if (props.kind === "past") {
    return <QuietRow day={day} title={PLAN_COPY.nothingPlanned} />;
  }

  if (props.kind === "open") {
    return (
      <li
        data-testid={`plan-night-${day}`}
        className={ROW}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <DayLabel day={day} quick={props.busy} strong />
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
      <li data-testid={`plan-night-${day}`} className={ROW}>
        <span aria-hidden="true" className={`${THUMB} bg-sunk`} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <DayLabel day={day} quick={props.busy} isNew strong />
          <span className="text-small text-ink-soft">{PLAN_COPY.finding}</span>
          <SkeletonLines lines={1} size="small" />
        </span>
      </li>
    );
  }

  // A drafted dinner.
  const adds = props.pricing && props.addsCents === null ? null : addsLine(props.addsCents);
  return (
    <li data-testid={`plan-night-${day}`} className={ITEM}>
      <span className="flex flex-wrap items-center justify-end gap-x-[var(--bk-photo-gap)]">
        {/* No aria-label: it would hide the reason and the swap line from screen readers (M12). */}
        <button type="button" onClick={props.onWhy} className="flex min-h-11 min-w-0 grow basis-52 items-center gap-[var(--bk-photo-gap)] text-left bk-press">
          <Photo src={props.photo} name={props.name} crop="thumb" className={THUMB} />
          <span className="min-w-0 flex-1">
            <DayLabel day={day} quick={props.busy} isNew={props.isNew} cuisine={props.cuisine} strong />
            <span data-testid="plan-name" className="block break-words font-display text-dish-plan text-ink">{props.name}</span>
            {props.pick && <span className="mt-0.5 block break-words text-meta font-bold text-accent">{props.pick}</span>}
            {props.reason && <span data-plan-words className="mt-0.5 block break-words text-meta text-ink-soft">{props.reason}</span>}
            {(props.note || adds) && (
              <span data-plan-words className="block break-words text-meta text-ink-soft">{[props.note, adds].filter(Boolean).join(" · ")}</span>
            )}
          </span>
          <span className="sr-only">. Why this dinner</span>
        </button>
        <button
          type="button"
          className={`${textAction} shrink-0 aria-disabled:opacity-45`}
          aria-disabled={props.exhausted || undefined}
          onClick={() => {
            if (!props.exhausted) props.onTryAnother();
          }}
        >
          Swap<span className="sr-only"> {dayName(day)}’s dinner</span>
        </button>
      </span>
      {props.exhausted && (
        <span className="bk-split items-center">
          <span className="break-words text-label text-ink-soft">{exhaustedLine(day)}</span>
          <SearchLink day={day} slot={props.slot} />
        </span>
      )}
    </li>
  );
}
