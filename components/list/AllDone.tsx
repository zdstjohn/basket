"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Photo } from "@/components/ui/Photo";
import { createBrowserClient } from "@/lib/db/client";
import { getMeals, mealPhotoSrcs } from "@/lib/db/queries/meals";
import { listWeekMeals } from "@/lib/db/queries/weeks";
import { finishList } from "@/lib/motion/list-write";

type Dinner = { id: string; name: string; photo: string; preview: string | null; width: number | null };

/** The week's dinners that have a photo, in week order. In a store with no signal it stays empty, and the words stand alone. */
function useDinnerPhotos(weekId: string | null): Dinner[] {
  const sb = useMemo(() => createBrowserClient(), []);
  const [dinners, setDinners] = useState<Dinner[]>([]);
  useEffect(() => {
    if (!weekId) return;
    let alive = true;
    (async () => {
      const ids = [...new Set((await listWeekMeals(sb, weekId)).map((m) => m.meal_id))].slice(0, 7);
      const meals = await getMeals(sb, ids);
      const srcs = await mealPhotoSrcs(sb, meals);
      if (alive)
        setDinners(
          ids.flatMap((id) => {
            const m = meals.find((x) => x.id === id);
            const photo = m && srcs[id];
            return m && photo ? [{ id, name: m.name, photo, preview: m.photo_preview, width: m.photo_width }] : [];
          }),
        );
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [sb, weekId]);
  return dinners;
}

/** Everything on this list is ticked: the words, and what it was all for. `fresh` when the last tick was just made. */
export function AllDone({ words, weekId, fresh }: { words: string; weekId: string | null; fresh: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const dinners = useDinnerPhotos(weekId);
  const [play] = useState(fresh);
  const played = useRef(false);
  useLayoutEffect(() => {
    if (!play || played.current) return;
    // The words come at once; the photos follow when they are read. Each plays once.
    if (dinners.length > 0) played.current = true;
    finishList(root.current, dinners.length > 0);
  }, [play, dinners.length]);
  return (
    <div ref={root} data-testid="list-done" className="flex flex-col gap-3 pt-4 pb-2">
      <p role="status" className="font-display text-display text-ink">
        <span data-done-words>{words}</span>
      </p>
      {dinners.length > 0 && (
        <div aria-hidden="true" className="grid grid-cols-7 gap-[var(--bk-strip-gap)] wide:max-w-md">
          {dinners.map((d) => (
            <Photo key={d.id} src={d.photo} name={d.name} crop="thumb" preview={d.preview} width={d.width} className="aspect-[47/50]! rounded-sm" />
          ))}
        </div>
      )}
    </div>
  );
}
