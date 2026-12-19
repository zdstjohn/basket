"use client";

import { Mic, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sheet } from "@/components/Sheet";
import { ApiFailure } from "@/components/add-meal/api";
import { suggestMeals } from "@/components/suggest/api";
import { IdeaCard } from "@/components/suggest/IdeaCard";
import { Icon } from "@/components/ui/Icon";
import { TextAreaField } from "@/components/ui/Field";
import { createBrowserClient } from "@/lib/db/client";
import { getMeals, mealPhotoSrcs } from "@/lib/db/queries/meals";
import type { MealRow } from "@/lib/db/rows";
import type { Day } from "@/lib/domain/weeks";
import type { Person } from "@/lib/domain/types";
import { nextAsks, type Idea } from "@/lib/suggest/ideas";
import { listen, speechSupported } from "@/lib/suggest/listen";
import { ghostButton, mainAction } from "@/lib/ui";

const NOTE_KEY = "bk-talk-note-seen";
export const TALK_COPY = {
  refused: "Basket can’t suggest more today.",
  keyboard: "Use the microphone on your keyboard to talk.",
  offline: "Ideas need a connection.",
  note: "Basket never records your voice. Your browser turns it into text.",
  empty: "No ideas fit that. Try saying it another way.",
  failed: "Couldn’t get ideas. Try again.",
  noNight: "Every night this week has a dinner.",
} as const;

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
  onPutFavorite,
  onClose,
}: {
  people: Person[];
  night: Day | null;
  onPutFavorite: (mealId: string, night: Day) => Promise<void>;
  onClose: () => void;
}) {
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
    stopRef.current = listen({
      onText: setText,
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
      const got = await suggestMeals(next);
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

  return (
    <Sheet label="Talk to Basket" title="Talk to Basket" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={listening ? "Stop listening" : "Talk to Basket"}
            aria-pressed={listening}
            onClick={toggleMic}
            className={`${listening ? mainAction : ghostButton} w-auto min-w-11`}
          >
            <Icon icon={listening ? Square : Mic} size={22} />
          </button>
          {listening && <span className="text-small text-ink-soft">Listening…</span>}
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
          {status === "done" && ideas.length === 0 && <p className="text-small text-ink">{TALK_COPY.empty}</p>}
          {status === "done" && ideas.length > 0 && (
            <>
              {night === null && <p className="text-small text-ink-soft">{TALK_COPY.noNight}</p>}
              <ul className="flex flex-col gap-3">
                {ideas.map((idea) => (
                  <IdeaCard
                    key={idea.kind === "favorite" ? idea.mealId : `new:${idea.title}`}
                    idea={idea}
                    meal={idea.kind === "favorite" ? (meals[idea.mealId] ?? null) : null}
                    photo={idea.kind === "favorite" ? (photos[idea.mealId] ?? null) : null}
                    people={people}
                    night={night}
                    onPutFavorite={(id, n) => void onPutFavorite(id, n)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}
