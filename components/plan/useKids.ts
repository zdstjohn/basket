"use client";

// The kids' picks: thin wiring around lib/plan/kids.ts. It finds a few new recipes only when the household has too few
// dinners with photos for every kid to choose from three; what it finds goes on to the draft, so it is not found twice.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { newRecipes } from "@/components/add-meal/api";
import type { UseUp } from "@/components/use-up/useUseUp";
import { ingredientNames, mealFlags, personLabel } from "@/lib/domain/flags";
import { isLeftOut } from "@/lib/domain/likes";
import { urlKey, type KidPick } from "@/lib/domain/plan";
import type { Person } from "@/lib/domain/types";
import { SEARCH_FOODS, type AnswersDraft } from "@/lib/plan/answers";
import { excludeKeys, topCuisines } from "@/lib/plan/flow";
import { draftMeal, newCandidate } from "@/lib/plan/inputs";
import { kidDinners, kidsOf, offerFor, roomFor, standing, toFind, type KidDinner } from "@/lib/plan/kids";
import type { FreshEntry } from "@/lib/plan/session";

const NONE: ReadonlySet<string> = new Set();

export interface Kids {
  kids: Person[];
  /** The kid's name, with their age when two share it. */
  label(kid: Person): string;
  /** The picks that still fit the week. */
  picks: KidPick[];
  dinnerOf(kid: Person): KidDinner | null;
  /** Another pick still has a night to go on. */
  room: boolean;
  /** Who goes after `kid`: the next one without a pick, while there is a night for it. */
  after(kid: Person): Person | null;
  offer(kid: Person, held: string[]): KidDinner[];
  pick(kid: Person, mealId: string): void;
  /** Its photo would not load: another dinner takes its place. */
  photoFailed(mealId: string): void;
  finding: boolean;
  lookAgain(): void;
}

export function useKids(u: UseUp, o: {
  /** A kid's turn is open. Only then is anything looked for: a week nobody picks for costs no search. */
  active: boolean;
  answers: AnswersDraft; onAnswers: (a: AnswersDraft) => void;
  fresh: FreshEntry[]; onFresh: (add: FreshEntry) => void;
}): Kids {
  const { active, answers, onAnswers, fresh, onFresh } = o;
  const { likes } = answers;
  const { base, rows, photos, people, foods, offline } = u;
  const ready = u.state === "ready" && base !== null;
  const kids = useMemo(() => kidsOf(people), [people]);
  const [broken, setBroken] = useState<ReadonlySet<string>>(NONE);

  const all = useMemo(() => {
    if (!base) return [];
    return kidDinners([
      ...base.pool.map((c) => ({ c, photo: photos[c.meal.id] ?? null, width: rows.find((r) => r.id === c.meal.id)?.photo_width ?? null })),
      ...fresh.map((f) => ({ c: newCandidate(f.option, f.draft), photo: f.draft.photo?.url ?? (f.option.image || null), width: null })),
    ], base, NONE).filter((d) => !isLeftOut(likes.avoid, d.c.meal.name, ingredientNames(d.c.meal)));
  }, [base, rows, photos, fresh, likes.avoid]);
  const dinners = useMemo(() => all.filter((d) => !broken.has(d.c.meal.id)), [all, broken]);

  const { nights } = answers;
  const room = useMemo(() => (base ? roomFor({ nights }, base) : { nights: 0, slow: 0 }), [nights, base]);
  // A pick whose photo has since failed is still a pick.
  const picks = useMemo(() => standing(answers.picks ?? [], kids, all, room), [answers.picks, kids, all, room]);

  const offer = (kid: Person, held: string[]): KidDinner[] =>
    base ? offerFor({ kid, dinners, picks, room, base, seed: base.today, held }) : [];

  // ---------------------------------------------------------------------------------------------------------------
  // Looking for more
  const [finding, setFinding] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const { want, quick } = toFind(kids.length, dinners, room);
  const latest = useRef({ base, fresh, foods, people, likes, onFresh, want, quick });
  useLayoutEffect(() => {
    latest.current = { base, fresh, foods, people, likes, onFresh, want, quick };
  });

  const find = useCallback(async () => {
    const L = latest.current;
    if (busy.current || !L.base || L.want === 0) return;
    busy.current = true;
    setFinding(true);
    try {
      let got = 0;
      const ask = {
        cuisines: topCuisines(L.base.pool), want: L.want, quick: L.quick, likes: L.likes,
        exclude: excludeKeys({ fresh: L.fresh, spent: [] }), foods: L.foods.slice(0, SEARCH_FOODS),
      };
      await newRecipes(ask, (entry) => {
        if (!alive.current) return false;
        const meal = draftMeal(entry.draft, `new:${urlKey(entry.option.url)}`);
        if (mealFlags(meal, latest.current.people).some((f) => f.kind === "allergy")) return true;
        got++;
        latest.current.onFresh(entry);
        return got < L.want;
      });
    } catch {
      // What the household has is still offered, and with nothing at all the kid's screen says so.
    } finally {
      busy.current = false;
      if (alive.current) setFinding(false);
    }
  }, []);

  // Once for each set of nights: past that, only when someone taps Look again.
  const asked = useRef<string | null>(null);
  const forNights = `${room.nights}|${room.slow}`;
  useEffect(() => {
    if (!active || !ready || offline || want === 0 || asked.current === forNights) return;
    asked.current = forNights;
    void find();
  }, [active, ready, offline, want, forNights, find]);

  return {
    kids,
    label: (kid) => personLabel(kid, people),
    picks,
    dinnerOf: (kid) => {
      const id = picks.find((p) => p.personId === kid.id)?.mealId;
      return all.find((d) => d.c.meal.id === id) ?? null;
    },
    room: picks.length < room.nights,
    after: (kid) => {
      if (picks.length >= room.nights) return null;
      const at = kids.findIndex((k) => k.id === kid.id);
      return [...kids.slice(at + 1), ...kids.slice(0, at)].find((k) => !picks.some((p) => p.personId === k.id)) ?? null;
    },
    offer,
    pick: (kid, mealId) => onAnswers({ ...answers, picks: [...picks.filter((p) => p.personId !== kid.id), { personId: kid.id, mealId }] }),
    photoFailed: (id) => setBroken((b) => (b.has(id) ? b : new Set([...b, id]))),
    finding,
    lookAgain: () => void find(),
  };
}
