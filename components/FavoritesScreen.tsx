"use client";

import { useMemo, useState } from "react";
import { FavoritesBrowser } from "@/components/FavoritesBrowser";
import { Toast } from "@/components/ui/Toast";
import { createBrowserClient } from "@/lib/db/client";
import type { Household, MealRow } from "@/lib/db/rows";
import { markSettle } from "@/lib/motion/settle";
import { dayName } from "@/lib/week/format";
import { addToNextOpenNight } from "@/lib/week/next-night";

export function FavoritesScreen({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  /** "+" puts the meal on the first open night from tonight on, or next week's first once this week is full. */
  async function addToWeek(meal: MealRow): Promise<boolean> {
    setMessage(null);
    try {
      const at = await addToNextOpenNight(sb, household, meal.id);
      if (!at) {
        setMessage({ text: "Every night this week and next has a dinner.", bad: true });
        return false;
      }
      // The Week page opens on this week, so only a dinner put there settles in.
      if (!at.next) markSettle(at.day);
      setMessage({ text: at.next ? `This week is full, so ${meal.name} is on next ${dayName(at.day)}.` : `Added ${meal.name} to ${dayName(at.day)}.`, bad: false });
      return true;
    } catch {
      setMessage({ text: "We couldn’t add that. Try again.", bad: true });
      return false;
    }
  }

  return (
    <section className="pb-6">
      {message && <Toast message={message.text} tone={message.bad ? "bad" : "ok"} onDone={() => setMessage(null)} />}
      <FavoritesBrowser
        household={household}
        title="Favorites"
        addLabel={(m) => `Add ${m.name} to this week`}
        onAdd={addToWeek}
        emptyAction={{ label: "Find a dinner", href: "/week" }}
      />
    </section>
  );
}
