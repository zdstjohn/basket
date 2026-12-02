import type { ReactElement } from "react";
import { mainAction } from "@/lib/ui";

/**
 * The way into Cook mode, from the meal sheet. A plain link, not next/link: a full navigation is one the worker sees,
 * so a recipe opened with signal is kept for when there is none.
 */
export function StartCooking({ mealId, nightId }: { mealId: string; nightId: string }): ReactElement {
  return (
    <a href={`/cook?meal=${mealId}&night=${nightId}`} className={mainAction}>
      Start cooking
    </a>
  );
}
