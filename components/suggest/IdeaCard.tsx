"use client";

import Link from "next/link";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Photo } from "@/components/ui/Photo";
import { useWeekHref } from "@/components/useWeekPick";
import type { MealRow } from "@/lib/db/rows";
import { toMeal } from "@/lib/db/queries/meals";
import type { Day } from "@/lib/domain/weeks";
import type { Person } from "@/lib/domain/types";
import type { Idea } from "@/lib/suggest/ideas";
import { mainAction } from "@/lib/ui";
import { dayName } from "@/lib/week/format";

/**
 * One Talk to Basket idea, on the Pantry shelf card. A favorite shows its photo and the same allergy lines as
 * everywhere else (mealFlags, never the model's words); a new idea's Put on opens Add a dinner searching its title.
 */
export function IdeaCard({
  idea,
  meal,
  photo,
  people,
  night,
  slot = "dinner",
  busy = false,
  onPutFavorite,
  onNewIdea,
}: {
  idea: Idea;
  meal: MealRow | null;
  photo: string | null;
  /** Null while the family loads: no allergy check yet, so no Put on for a favorite. */
  people: Person[] | null;
  night: Day | null;
  slot?: string;
  busy?: boolean;
  onPutFavorite: (mealId: string, night: Day) => void;
  onNewIdea?: (title: string) => void;
}) {
  const weekHref = useWeekHref();
  const label = night ? `Put on ${dayName(night)}` : null;
  if (idea.kind === "favorite") {
    if (!meal) return null;
    return (
      <li data-testid={`idea-${meal.id}`} className="overflow-hidden rounded-md bg-surface shadow-card">
        <div className="flex gap-3 p-3">
          <Photo src={photo} name={meal.name} crop="thumb" className="w-24 shrink-0 self-start rounded-sm" />
          <div className="min-w-0 flex-1">
            <p className="text-body font-bold text-ink">{meal.name}</p>
            {idea.why && <p className="text-small text-ink-soft">{idea.why}</p>}
            {people && <FlagLines flags={flagsOf(toMeal(meal), people)} people={people} />}
          </div>
        </div>
        {night && label && people && (
          <div className="px-3 pb-3">
            <button
              type="button"
              className={`${mainAction} disabled:opacity-60`}
              aria-label={`${label}${cardFlagText(toMeal(meal), people)}`}
              disabled={busy}
              onClick={() => onPutFavorite(meal.id, night)}
            >
              {label}
            </button>
          </div>
        )}
      </li>
    );
  }
  return (
    <li data-testid="idea-new" className="rounded-md bg-surface p-3 shadow-card">
      <p className="text-body font-bold text-ink">{idea.title}</p>
      {idea.why && <p className="text-small text-ink-soft">{idea.why}</p>}
      {night && label && onNewIdea && (
        <button type="button" className={`${mainAction} mt-3`} onClick={() => onNewIdea(idea.title)}>
          {label}
        </button>
      )}
      {night && label && !onNewIdea && (
        // run=1: Add a dinner searches the title rather than only filling the box (spec: "runs the existing recipe search").
        <Link
          href={weekHref(`/week/add?day=${night}&slot=${encodeURIComponent(slot)}&q=${encodeURIComponent(idea.title)}&run=1`)}
          className={`${mainAction} mt-3`}
        >
          {label}
        </Link>
      )}
    </li>
  );
}
