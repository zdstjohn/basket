"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner } from "@/components/ui/states";
import { VerdictSheet } from "@/components/verdicts/VerdictSheet";
import type { CookSnapshot } from "@/lib/cook/store";
import { howWas } from "@/lib/cook/how-was";
import { createBrowserClient } from "@/lib/db/client";
import { cookedOn, saveVerdict } from "@/lib/db/queries/verdicts";
import { everyoneLiked, type Dinner, type Vote } from "@/lib/domain/verdicts";
import { todayIn } from "@/lib/domain/weeks";
import { photoVerdict } from "@/lib/photos/verdict";
import { screenTop, textAction } from "@/lib/ui";

/**
 * Tonight's dinner, when it is one to ask about: on tonight in the week, not leftovers, and not answered yet. Null
 * otherwise, and with no signal, so Done cooking just goes back to the week and the card there asks tomorrow.
 */
export function useDinnerToRate(household: { id: string; time_zone: string }, nightId: string | null, mealId: string | null): Dinner | null {
  const [dinner, setDinner] = useState<Dinner | null>(null);
  const { id, time_zone: zone } = household;
  useEffect(() => {
    if (!nightId || !mealId) return;
    let alive = true;
    cookedOn(createBrowserClient(), id, nightId, mealId)
      .then((date) => {
        if (alive) setDinner(date !== null && date === todayIn(zone) ? { mealId, date } : null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, zone, nightId, mealId]);
  return dinner;
}

/** What Done cooking opens: how was it? One tap for everyone, person by person, or tomorrow. */
export function AfterDinner({ householdId, dinner, snap, onLeave, line }: {
  householdId: string;
  dinner: Dinner;
  snap: CookSnapshot;
  onLeave: () => Promise<void>;
  /** Why it could not leave (no signal). */
  line?: ReactElement | false;
}): ReactElement {
  const sb = useMemo(() => createBrowserClient(), []);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const photo = snap.photo && photoVerdict("hero", snap.photo.width) === "ok" ? snap.photo : null;

  async function save(votes: Record<string, Vote>) {
    await saveVerdict(sb, householdId, dinner, votes);
    await onLeave();
  }
  async function everyone() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await save(everyoneLiked(snap.people));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="after-dinner" aria-label="How was dinner" className="flex flex-1 flex-col wide:flex-row">
      {photo && (
        <Photo src={photo.src} name={snap.meal.name} crop="hero" preview={photo.preview} width={photo.width} hint={false} className="aspect-auto! h-[40svh] w-full shrink-0 wide:h-auto wide:w-[44%]" />
      )}
      <div className={`bk-gutter flex flex-col gap-4 pb-8 ${photo ? "pt-3 wide:my-auto" : screenTop} wide:max-w-xl wide:flex-1`}>
        <div>
          <p className="text-small text-ink-soft">Dinner’s ready</p>
          <h1 className="mt-0.5 break-words font-display text-question text-balance text-ink">{howWas(snap.meal.name)}</h1>
        </div>
        {failed && <ErrorBanner message="That didn’t save. Try again." />}
        <div className="flex flex-col gap-2">
          <Button variant="main" className="gap-2" busy={busy} busyLabel="Saving…" onClick={() => void everyone()}>
            <Icon icon={ThumbsUp} size={20} />
            Everyone liked it
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setSheet(true)}>
            Not everyone
          </Button>
        </div>
        <button type="button" className={`${textAction} self-center`} onClick={() => void onLeave()}>
          Ask me tomorrow
        </button>
        {line}
      </div>
      {sheet && <VerdictSheet mealName={snap.meal.name} people={snap.people} initial={{}} onSave={save} onClose={() => setSheet(false)} />}
    </section>
  );
}
