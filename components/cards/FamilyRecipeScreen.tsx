"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Bookmark, Camera, ChevronLeft, ScrollText } from "lucide-react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { Qty } from "@/components/ui/Qty";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { listPeople } from "@/lib/db/queries/household";
import { getMeals, mealPhotoSrc, setMealPhoto, toFacts, toMeal, updateMeal } from "@/lib/db/queries/meals";
import { listVerdicts } from "@/lib/db/queries/verdicts";
import { getOrCreateWeek, setWeekMeal } from "@/lib/db/queries/weeks";
import type { Household, MealRow } from "@/lib/db/rows";
import { mealFlags } from "@/lib/domain/flags";
import { householdServings } from "@/lib/domain/portions";
import { scaleMeal } from "@/lib/domain/scaling";
import type { Person } from "@/lib/domain/types";
import { latestAnswer, mealLine, verdictWords, type Verdict } from "@/lib/domain/verdicts";
import { shownNeed } from "@/lib/domain/units";
import type { Day } from "@/lib/domain/weeks";
import { markSettle } from "@/lib/motion/settle";
import { ensurePreviews } from "@/lib/photos/ensure-previews";
import { resizeForUpload, uploadMealPhoto } from "@/lib/photos/upload";
import { leftPage, plate, underPlate } from "@/lib/photos/plate";
import { photoVerdict } from "@/lib/photos/verdict";
import { subscribeHousehold } from "@/lib/realtime";
import { servingsText } from "@/lib/text/typography";
import { barBottom, ghostButton } from "@/lib/ui";
import { dayName, formatMinutes } from "@/lib/week/format";
import { isNextWeek, weekStartOf, withWeek } from "@/lib/week/pick";
import { CardSheet } from "./CardSheet";
import { NightSheet } from "./NightSheet";

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const numberWord = (n: number): string => NUMBERS[n] ?? String(n);

/** A saved recipe on its own page: the dish (or its name, large), who it is from, its card, and what it needs for this household. */
export function FamilyRecipeScreen({ household, mealId, night }: { household: Household; mealId: string; /** The night it was photographed for; `week` is next week’s first date when it is one of next week’s. */ night: { day: Day; slot: string; week: string | null } | null }): ReactElement {
  const router = useRouter();
  const sb = useMemo(() => createBrowserClient(), []);
  const [data, setData] = useState<{ meal: MealRow; people: Person[]; photo: string | null; verdict: Verdict | null } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "failed">("loading");
  const [run, setRun] = useState(0);
  const [card, setCard] = useState(false);
  const [picking, setPicking] = useState(false);
  const [warned, setWarned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [small, setSmall] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const [[meal], people, verdicts] = await Promise.all([
      getMeals(sb, [mealId]),
      listPeople(sb, household.id),
      // Only a line under the name: without it the page still opens.
      listVerdicts(sb, household.id).catch(() => [] as Verdict[]),
    ]);
    if (!meal || meal.household_id !== household.id) return null;
    return { meal, people, photo: await mealPhotoSrc(sb, meal), verdict: latestAnswer(verdicts, meal.id) };
  }, [sb, mealId, household.id]);

  useEffect(() => {
    let alive = true;
    const read = () =>
      load()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setState(d ? "ready" : "gone");
          if (d?.photo) setTimeout(() => ensurePreviews([d.meal]), 0);
        })
        .catch(() => {
          // A failed refresh keeps what is on screen.
          if (alive) setState((s) => (s === "ready" ? s : "failed"));
        });
    void read();
    const stop = subscribeHousehold(household.id, ["meals", "people"], () => void read());
    return () => {
      alive = false;
      stop();
    };
  }, [load, household.id, run]);

  if (!data) {
    return (
      <section className="bk-gutter flex flex-1 flex-col gap-4 pt-[var(--bk-title-top)]">
        <IconButton icon={ChevronLeft} size={26} label="Back to Recipes" href="/favorites" className="-ml-2.5 self-start" />
        {state === "loading" ? (
          <>
            <Loading label="Opening the recipe" />
            <SkeletonLines lines={5} size="body" />
          </>
        ) : state === "gone" ? (
          <p className="text-body text-ink">This recipe isn’t here any more.</p>
        ) : (
          <ErrorBanner
            message="We couldn’t open this recipe."
            actionLabel="Try again"
            onAction={() => {
              setState("loading");
              setRun((n) => n + 1);
            }}
          />
        )}
      </section>
    );
  }

  const { meal, people, photo, verdict } = data;
  const domain = toMeal(meal);
  const facts = toFacts(meal);
  const flags = people.length === 0 ? [] : mealFlags(domain, people);
  const allergy = flags.some((f) => f.kind === "allergy");
  const servings = householdServings(people);
  const lines = people.length === 0 ? [] : scaleMeal(domain, people);
  const hero = photo && !small && photoVerdict("hero", meal.photo_width) === "ok" ? photo : null;
  const made = mealLine({ verdict: null, lastHad: null, timesPlanned: meal.times_planned }).strong;
  const words = [
    meal.recipe_from && `From ${meal.recipe_from}`,
    facts.totalMinutes && formatMinutes(facts.totalMinutes),
    made,
    verdict && verdictWords(verdict),
  ].filter((w): w is string => !!w);
  const about = words.map((w, i) => (i === 0 ? w : w.replace(/^[A-Z]/, (c) => c.toLowerCase()))).join(", ");

  async function act(work: () => Promise<unknown>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  const change = (work: () => Promise<unknown>, failure: string) =>
    act(async () => {
      await work();
      const fresh = await load().catch(() => null);
      if (fresh) setData(fresh);
    }, failure);

  const addPhoto = (f: File) =>
    change(async () => {
      const path = await uploadMealPhoto(sb, household.id, meal.id, await resizeForUpload(f));
      await setMealPhoto(sb, meal.id, { path });
      setSmall(false);
    }, "We couldn’t save that photo. Try again.");

  function toWeek(day: Day, weekStart: string) {
    const next = isNextWeek(weekStart, household);
    markSettle(day);
    router.push(withWeek("/week", next ? weekStart : null));
  }
  const add = () => {
    setWarned(false);
    if (!night) {
      setPicking(true);
      return;
    }
    void act(async () => {
      const weekStart = weekStartOf(night.week, household);
      const week = await getOrCreateWeek(sb, household.id, weekStart);
      await setWeekMeal(sb, week.id, night.day, night.slot, meal.id);
      toWeek(night.day, weekStart);
    }, "We couldn’t add that. Try again.");
  };

  return (
    <section data-split="" data-testid="family-recipe" className="flex flex-1 flex-col">
      <div className={leftPage} style={plate(hero ? meal.photo_width : null).page}>
      <div className={`relative flex h-[34svh] min-h-60 flex-col justify-end overflow-hidden bg-accent ${plate(hero ? meal.photo_width : null).className}`}>
        {hero ? (
          <Photo src={hero} name={meal.name} crop="hero" preview={meal.photo_preview} width={meal.photo_width} priority hint={false} onDemote={() => setSmall(true)} onFallback={() => setSmall(true)} className="absolute! inset-0 aspect-auto!" />
        ) : (
          <p aria-hidden="true" className="bk-gutter break-words pb-6 font-display text-tonight text-balance text-on-accent wide:text-masthead">
            {meal.name}
          </p>
        )}
        <div className="absolute inset-x-4 top-[calc(var(--bk-safe-top)+8px)] bk-hands wide:inset-x-6 wide:top-6">
          <IconButton onPhoto icon={ChevronLeft} size={22} label="Back to Recipes" href="/favorites" />
          <IconButton
            onPhoto
            size={22}
            icon={Bookmark}
            className={meal.is_favorite ? "bg-accent! text-on-accent! [&_svg]:fill-current" : undefined}
            label={meal.is_favorite ? "Remove from favorites" : "Save as a favorite"}
            disabled={busy}
            onClick={() => void change(() => updateMeal(sb, meal.id, { is_favorite: !meal.is_favorite }), "We couldn’t change that. Try again.")}
          />
        </div>
      </div>
      <div className={`bk-gutter pt-4 ${underPlate}`}>
          <h1 className={hero ? "break-words font-display text-display text-ink wide:text-tonight" : "sr-only"}>{meal.name}</h1>
          <p className="break-words text-small text-ink-soft wide:mt-1">{about}</p>
      </div>
      </div>

      <div className="bk-gutter flex flex-col gap-4 pb-6 pt-4 wide:pt-[var(--bk-gutter)]">
        {meal.card_note && <p className="break-words text-body text-ink">“{meal.card_note}”</p>}
        {error && <ErrorBanner message={error} />}
        <AllergyBox flags={flags} people={people} className="" />
        <div className="flex gap-2 [&>*]:flex-1 [&>*]:px-2!">
          {meal.card_paths.length > 0 && (
            <Button variant="ghost" onClick={() => setCard(true)}>
              <Icon icon={ScrollText} size={18} />
              See the card
            </Button>
          )}
          <button type="button" disabled={busy} className={ghostButton} onClick={() => file.current?.click()}>
            <Icon icon={Camera} size={18} />
            {photo ? "Change photo" : "Add a photo"}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="hidden"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="dish-photo"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void addPhoto(f);
            }}
          />
        </div>

        <section aria-label="What you need">
          <h2 className="font-display text-title text-ink">What you need</h2>
          {servings > 0 && <p className="text-small text-ink-soft">{people.length > 1 ? `For your family of ${numberWord(people.length)}` : `Scaled to ${servingsText(servings)}`}</p>}
          <ul className="mt-1 grid grid-cols-[minmax(3.75rem,auto)_minmax(0,1fr)] gap-x-3 divide-y divide-line border-b border-line">
            {lines.map((l, i) => (
              <li key={`${l.canonical}|${i}`} className="col-span-2 grid grid-cols-subgrid items-baseline py-2 text-body text-ink">
                <span className="bk-price max-w-32 font-bold">
                  <Qty q={shownNeed(l.qty)} />
                </span>
                <span className="min-w-0 break-words">{l.canonical}</span>
              </li>
            ))}
          </ul>
        </section>
        {facts.steps && facts.steps.length > 0 && (
          <section aria-label="How to make it">
            <h2 className="font-display text-title text-ink">How to make it</h2>
            <ol className="mt-1 divide-y divide-line">
              {facts.steps.map((s, i) => (
                <li key={i} className="flex gap-3 py-2 text-body text-ink">
                  <span className="bk-price w-6 shrink-0 font-bold">{i + 1}</span>
                  <span className="min-w-0 break-words">{s}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>

      <div className={`${barBottom} mt-auto flex gap-2`}>
        <ButtonLink variant="ghost" href={`/cook?meal=${meal.id}`} className="min-h-13! shrink-0">
          Start cooking
        </ButtonLink>
        <Button variant="main" className="min-w-0 flex-1" busy={busy && !!night} busyLabel="Adding…" onClick={() => (allergy ? setWarned(true) : add())}>
          {night ? `Add to ${isNextWeek(weekStartOf(night.week, household), household) ? "next " : ""}${dayName(night.day)}` : "Add to a night"}
        </Button>
      </div>
      {card && <CardSheet paths={meal.card_paths} from={meal.recipe_from} onClose={() => setCard(false)} />}
      {picking && <NightSheet household={household} mealId={meal.id} mealName={meal.name} onAdded={toWeek} onClose={() => setPicking(false)} />}
      {warned && <AllergyWarning name={meal.name} flags={flags} people={people} anywayLabel="Add it anyway" onPick={() => setWarned(false)} onAnyway={add} />}
    </section>
  );
}
