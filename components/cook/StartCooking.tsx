import type { ReactElement } from "react";
import { mainAction } from "@/lib/ui";

/**
 * The way into Cook mode, from the meal sheet. A plain link, not next/link: a full navigation is one the worker sees,
 * so a recipe opened with signal is kept for when there is none.
 */
export function StartCooking({
  mealId,
  nightId,
  sideIds = [],
  dinnerTime,
}: {
  mealId: string;
  nightId: string;
  /** The meals beside it: with any, cooking opens on the timeline. */
  sideIds?: string[];
  /** "HH:MM", what the timeline counts back from. */
  dinnerTime?: string;
}): ReactElement {
  const together = sideIds.length > 0 ? `&sides=${sideIds.join(",")}${dinnerTime ? `&at=${dinnerTime}` : ""}` : "";
  return (
    <a href={`/cook?meal=${mealId}&night=${nightId}${together}`} className={mainAction}>
      Start cooking
    </a>
  );
}
