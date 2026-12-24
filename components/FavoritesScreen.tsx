"use client";

import { useMemo, useState } from "react";
import { FavoritesBrowser } from "@/components/FavoritesBrowser";
import { Camera } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Toast } from "@/components/ui/Toast";
import { createBrowserClient } from "@/lib/db/client";
import type { Household, MealRow } from "@/lib/db/rows";
import { markSettle } from "@/lib/motion/settle";
import { dayName } from "@/lib/week/format";
import { barAboveNav } from "@/lib/ui";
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
    <section className="flex flex-1 flex-col">
      {message && <Toast message={message.text} tone={message.bad ? "bad" : "ok"} onDone={() => setMessage(null)} />}
      <FavoritesBrowser
        household={household}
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
