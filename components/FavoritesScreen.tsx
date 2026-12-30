"use client";

import { useMemo, useState } from "react";
import { FavoritesBrowser } from "@/components/FavoritesBrowser";
import { Camera } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Toast } from "@/components/ui/Toast";
import { createBrowserClient } from "@/lib/db/client";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Favorites } from "@/lib/favorites-read";
import type { First } from "@/lib/first";
import { markSettle } from "@/lib/motion/settle";
import { dayName } from "@/lib/week/format";
import { barAboveNav } from "@/lib/ui";
import { addToNextOpenNight } from "@/lib/week/next-night";

export function FavoritesScreen({ household, first = null }: { household: Household; first?: First<Favorites> | null }) {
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
    <section className="flex flex-1 flex-col">
      {message && <Toast message={message.text} tone={message.bad ? "bad" : "ok"} onDone={() => setMessage(null)} />}
      <FavoritesBrowser
        household={household}
        sent={first}
        title="Favorites"
        addLabel={(m) => `Add ${m.name} to this week`}
        onAdd={addToWeek}
        emptyAction={{ label: "Find a dinner", href: "/week" }}
      />
      <div aria-hidden="true" className="h-6 shrink-0" />
      <div className={`${barAboveNav} mt-auto`}>
        <ButtonLink variant="main" href="/favorites/photograph" className="gap-2">
          <Icon icon={Camera} size={22} />
          Photograph a recipe
        </ButtonLink>
      </div>
    </section>
  );
}
