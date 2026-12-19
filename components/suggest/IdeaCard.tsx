"use client";

import Link from "next/link";
import { FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Photo } from "@/components/ui/Photo";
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
  onPutFavorite,
}: {
  idea: Idea;
  meal: MealRow | null;
  photo: string | null;
  people: Person[];
  night: Day | null;
  onPutFavorite: (mealId: string, night: Day) => void;
}) {
  const label = night ? `Put on ${dayName(night)}` : null;
  if (idea.kind === "favorite") {
    if (!meal) return null;
    return (
      <li data-testid={`idea-${meal.id}`} className="overflow-hidden rounded-md bg-surface shadow-card">
        <div className="flex gap-3 p-3">
          <div className="w-24 shrink-0 overflow-hidden rounded-sm">
            <Photo src={photo} name={meal.name} crop="tile" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-body font-bold text-ink">{meal.name}</p>
            <p className="text-small text-ink-soft">{idea.why}</p>
            <FlagLines flags={flagsOf(toMeal(meal), people)} people={people} />
          </div>
        </div>
        {night && label && (
          <div className="px-3 pb-3">
            <button type="button" className={mainAction} onClick={() => onPutFavorite(meal.id, night)}>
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
      <p className="text-small text-ink-soft">{idea.why}</p>
      {night && label && (
        <Link
          href={`/week/add?day=${night}&slot=dinner&q=${encodeURIComponent(idea.title)}`}
          className={`${mainAction} mt-3`}
        >
          {label}
        </Link>
      )}
    </li>
  );
}
