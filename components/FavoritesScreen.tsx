"use client";

import { useMemo, useState } from "react";
import { FavoritesBrowser } from "@/components/FavoritesBrowser";
import { Toast } from "@/components/ui/Toast";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { createBrowserClient } from "@/lib/db/client";
import type { Household, MealRow } from "@/lib/db/rows";
import { markSettle } from "@/lib/motion/settle";
import { dayName } from "@/lib/week/format";
import { addToNextOpenNight } from "@/lib/week/next-night";

export function FavoritesScreen({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  /** "+" puts the meal on the first open night from tonight on. */
  async function addToWeek(meal: MealRow) {
    setMessage(null);
    try {
      const day = await addToNextOpenNight(sb, household, meal.id);
      if (!day) {
        setMessage({ text: "Every night left this week has a dinner.", bad: true });
        return;
      }
      markSettle(day);
      setMessage({ text: `Added ${meal.name} to ${dayName(day)}.`, bad: false });
    } catch {
      setMessage({ text: "We couldn’t add that. Try again.", bad: true });
    }
  }

  return (
    <section className="pb-6">
      <ScreenHeader title="Favorites" />
      {message && <Toast message={message.text} tone={message.bad ? "bad" : "ok"} onDone={() => setMessage(null)} />}
      <FavoritesBrowser
        household={household}
        showChips
        addLabel={(m) => `Add ${m.name} to this week`}
        onAdd={addToWeek}
        emptyAction={{ label: "Find a dinner", href: "/week" }}
      />
    </section>
  );
}
