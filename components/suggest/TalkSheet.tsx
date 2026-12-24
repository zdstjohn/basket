"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSayWeek } from "@/components/week/WeekScope";
import { useWeekPick } from "@/components/useWeekPick";
import { Sheet } from "@/components/Sheet";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { flagsOf } from "@/components/flags/FlagLines";
import { ApiFailure } from "@/components/add-meal/api";
import { suggestMeals } from "@/components/suggest/api";
import { IdeaCard } from "@/components/suggest/IdeaCard";
import { Icon } from "@/components/ui/Icon";
import { TextAreaField } from "@/components/ui/Field";
import { createBrowserClient } from "@/lib/db/client";
import { getMeals, mealPhotoSrcs, toMeal } from "@/lib/db/queries/meals";
import type { MealRow } from "@/lib/db/rows";
import type { Flag } from "@/lib/domain/flags";
import type { Day } from "@/lib/domain/weeks";
import type { Person } from "@/lib/domain/types";
import { nextAsks, type Idea } from "@/lib/suggest/ideas";
import { listen, speechSupported } from "@/lib/suggest/listen";
import { ghostButton, mainAction } from "@/lib/ui";
import { dayName } from "@/lib/week/format";

const NOTE_KEY = "bk-talk-note-seen";
export const TALK_COPY = {
  refused: "Basket can’t suggest more today.",
  keyboard: "Use the microphone on your keyboard to talk.",
  offline: "Ideas need a connection.",
  note: "Basket never records your voice. Your browser turns it into text.",
  empty: "No ideas fit that. Try saying it another way.",
  failed: "Couldn’t get ideas. Try again.",
  noNight: "Every night this week has a dinner.",
  putFailed: "We couldn’t add that. Try again.",
} as const;

/** The mic while it listens: the resting button's size, filled. */
const micOn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-pill border border-accent bg-accent px-4 py-2 text-body font-bold text-on-accent bk-press";

type Status = "idle" | "asking" | "done" | "refused" | "offline" | "failed";

function seenNote(): boolean {
  try {
    if (localStorage.getItem(NOTE_KEY)) return true;
    localStorage.setItem(NOTE_KEY, "1");
  } catch {
    // Private mode or storage off: show the note each time rather than never.
  }
  return false;
}

/**
 * Talk to Basket (spec 2026-12-15-talk-to-basket-design.md): say or type what you want, get up to 5 dinner cards.
 * The asks live only in this sheet; closing it ends the session. Nothing is saved until a Put on is tapped.
 */
export function TalkSheet({
  people,
  night,
  slot,
  onPutFavorite,
  onNewIdea,
  onClose,
}: {
  /** Null while the family is loading: allergies can't be checked yet, so favorites can't be put on. */
  people: Person[] | null;
  night: Day | null;
  /** The meal slot a new idea is added to; dinner when left out. */
  slot?: string;
  onPutFavorite: (mealId: string, night: Day) => Promise<void>;
  /** Add a dinner searches a new idea's title itself; elsewhere the card links there. */
  onNewIdea?: (title: string) => void;
  onClose: () => void;
}) {
  const pick = useWeekPick();
  const sayWeek = useSayWeek();
  const sb = useMemo(() => createBrowserClient(), []);
  const [text, setText] = useState("");
  const [asks, setAsks] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [meals, setMeals] = useState<Record<string, MealRow>>({});
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [listening, setListening] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [showNote] = useState(() => !seenNote());
  const stopRef = useRef<(() => void) | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  // Bumped when Ask is tapped, so words the browser delivers after that don't refill the box (review I4).
  const hearing = useRef(0);
  const [putting, setPutting] = useState(false);
  const [putFailed, setPutFailed] = useState(false);
  const [warning, setWarning] = useState<{ mealId: string; name: string; flags: Flag[]; night: Day } | null>(null);

  useEffect(() => () => stopRef.current?.(), []);

  function focusBox() {
    boxRef.current?.querySelector("textarea")?.focus();
  }

  function toggleMic() {
    if (listening) {
      stopRef.current?.();
      return;
    }
    if (!speechSupported()) {
      setKeyboard(true);
      focusBox();
      return;
    }
    setKeyboard(false);
    setListening(true);
    const mine = ++hearing.current;
    stopRef.current = listen({
      onText: (t) => {
        if (mine === hearing.current) setText(t);
      },
      onEnd: (why) => {
        setListening(false);
        stopRef.current = null;
        if (why === "unsupported") {
          setKeyboard(true);
          focusBox();
        }
      },
    });
  }

  async function ask() {
    hearing.current += 1;
    stopRef.current?.();
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setStatus("offline");
      return;
    }
    const next = nextAsks(asks, text);
    if (next === asks) return;
    setAsks(next);
    setText("");
    setStatus("asking");
    const mine = ++run.current;
    try {
      const got = await suggestMeals(next, pick);
      const ids = got.ideas.flatMap((i) => (i.kind === "favorite" ? [i.mealId] : []));
      const rows = ids.length ? await getMeals(sb, ids) : [];
      const pics = rows.length ? await mealPhotoSrcs(sb, rows).catch(() => ({})) : {};
      if (mine !== run.current) return;
      setMeals(Object.fromEntries(rows.map((r) => [r.id, r])));
      setPhotos(pics);
      setIdeas(got.ideas.filter((i) => i.kind === "new" || rows.some((r) => r.id === i.mealId)));
      setStatus("done");
    } catch (e) {
      if (mine !== run.current) return;
      const refused = e instanceof ApiFailure && ["cap", "slow", "busy", "source_limit"].includes(e.kind);
      setStatus(refused ? "refused" : "failed");
    }
  }

  async function put(mealId: string, n: Day) {
    if (putting) return;
    setPutting(true);
    setPutFailed(false);
    try {
      await onPutFavorite(mealId, n);
    } catch {
      setPutFailed(true);
    } finally {
      setPutting(false);
    }
  }

  /** Like every other way of adding a favorite, an allergen dinner asks first (review C1). */
  function tryPut(mealId: string, n: Day) {
    if (putting || !people) return;
    const meal = meals[mealId];
    const flags = meal ? flagsOf(toMeal(meal), people) : [];
    if (meal && flags.some((f) => f.kind === "allergy")) setWarning({ mealId, name: meal.name, flags, night: n });
    else void put(mealId, n);
  }

  return (
    <Sheet label="Talk to Basket" title="Talk to Basket" onClose={onClose}>
      <div className="flex flex-col gap-3 px-4 pb-4 pt-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={listening ? "Stop listening" : "Talk to Basket"}
            onClick={toggleMic}
            className={`${listening ? micOn : ghostButton} min-w-11`}
          >
            <Icon icon={listening ? Square : Mic} size={22} />
          </button>
          <span role="status" className="text-small text-ink-soft">
            {listening ? "Listening…" : ""}
          </span>
        </div>
        {showNote && <p className="text-small text-ink-soft">{TALK_COPY.note}</p>}
        {keyboard && <p className="text-small text-ink-soft">{TALK_COPY.keyboard}</p>}
        <div ref={boxRef}>
          <TextAreaField
            label="What would you like?"
            hideLabel
            rows={2}
            maxLength={500}
            placeholder="Something quick with chicken"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <button type="button" className={mainAction} disabled={status === "asking"} onClick={() => void ask()}>
          Ask
        </button>
        <div aria-live="polite" className="flex flex-col gap-3">
          {status === "asking" && <p className="text-small text-ink-soft">Thinking of dinners…</p>}
          {status === "offline" && <p className="text-small text-ink">{TALK_COPY.offline}</p>}
          {status === "refused" && <p className="text-small text-ink">{TALK_COPY.refused}</p>}
          {status === "failed" && <p className="text-small text-ink">{TALK_COPY.failed}</p>}
          {putFailed && <p className="text-small text-ink">{TALK_COPY.putFailed}</p>}
          {status === "done" && ideas.length === 0 && <p className="text-small text-ink">{TALK_COPY.empty}</p>}
          {status === "done" && ideas.length > 0 && (
            <>
              {night === null && <p className="text-small text-ink-soft">{sayWeek(TALK_COPY.noNight)}</p>}
              <ul className="flex flex-col gap-3">
                {ideas.map((idea) => (
                  <IdeaCard
                    key={idea.kind === "favorite" ? idea.mealId : `new:${idea.title}`}
                    idea={idea}
                    meal={idea.kind === "favorite" ? (meals[idea.mealId] ?? null) : null}
                    photo={idea.kind === "favorite" ? (photos[idea.mealId] ?? null) : null}
                    people={people}
                    night={night}
                    slot={slot}
                    busy={putting}
                    onPutFavorite={tryPut}
                    onNewIdea={onNewIdea}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {warning && people && (
        <AllergyWarning
          name={warning.name}
          flags={warning.flags}
          people={people}
          anywayLabel={`Put on ${dayName(warning.night)} anyway`}
          onPick={() => setWarning(null)}
          onAnyway={() => {
            const w = warning;
            setWarning(null);
            void put(w.mealId, w.night);
          }}
        />
      )}
    </Sheet>
  );
}
