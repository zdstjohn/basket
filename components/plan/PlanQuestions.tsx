"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, Plus, X } from "lucide-react";
import { flagsOf } from "@/components/flags/FlagLines";
import { Button, IconButton } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { Segmented } from "@/components/ui/Segmented";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { useUseUp, type UseUp } from "@/components/use-up/useUseUp";
import { toMeal } from "@/lib/db/queries/meals";
import type { Household } from "@/lib/db/rows";
import { picked } from "@/lib/domain/likes";
import { TASTE_LABEL } from "@/lib/domain/tastes";
import { leftPage, plate, underPlate } from "@/lib/photos/plate";
import { ALL_NEW, type NewCount } from "@/lib/domain/plan";
import { formatDollars } from "@/lib/domain/money-input";
import {
  nightAnswer, offNights, settleAnswers, shopLessOf, splitFoods, type AnswersDraft, type NightAnswer,
} from "@/lib/plan/answers";
import {
  alreadyLine, ASK_COPY, countLine, everyNote, newSumLine, normalDetail, pickedBy, sumLine, tasteNames,
} from "@/lib/plan/ask-words";
import { TASTE_PAGE_WIDTH, tastePage } from "@/lib/plan/taste-photos";
import { barBottom, ghostButton, screenTop, textAction } from "@/lib/ui";
import { MAX_USE_UP } from "@/lib/use-up/match";
import { USE_UP_COPY } from "@/lib/use-up/words";
import { dayName } from "@/lib/week/format";
import { useShownWeek, useWeekHref } from "@/components/useWeekPick";
import { dinnerDate } from "@/lib/domain/weeks";
import { useNextWeek, useSayWeek } from "@/components/week/WeekScope";
import { FRIDGE_COPY } from "@/lib/plan/fridge-words";
import { FridgeCheck, PhotoButton } from "./FridgeCheck";
import { LikesQuestion, useLikesBoxes } from "./LikesQuestion";
import { PlanScreen } from "./PlanScreen";
import type { FreshEntry } from "@/lib/plan/session";
import { ageLine, KIDS_COPY, pickedLine, turnOf } from "@/lib/plan/kids-words";
import { KidTurn } from "./KidTurn";
import { useFridge, type Fridge } from "./useFridge";
import { useKids, type Kids } from "./useKids";
import type { Asked } from "./usePlanDraft";

export const QUESTIONS = ["likes", "foods", "nights"] as const;
export type Question = (typeof QUESTIONS)[number];

const TITLE: Record<Question, string> = {
  likes: ASK_COPY.likesTitle, foods: ASK_COPY.foodsTitle, nights: ASK_COPY.nightsTitle,
};
/** The longest one food can be; the box itself takes several at once. */
const FOOD_CHARS = 40;
/** The dinners pictured under the foods. */
const STRIP = 10;

const NIGHT_OPTIONS: { id: NightAnswer; label: string }[] = [
  { id: "cook", label: "Cook" },
  { id: "quick", label: "Quick" },
  { id: "off", label: "Off" },
];
/** None, a few, or every night cooked: "All 5" takes the place of 5 and what is past it. */
const countOptions = (cooking: number): { id: `${NewCount}`; label: string }[] => [
  { id: "0", label: "None" },
  ...(["1", "2", "3"] as const).filter((n) => Number(n) < cooking).map((n) => ({ id: n, label: n })),
  { id: `${ALL_NEW}`, label: `All ${cooking}` },
];

/** Plan my week's questions, one to a screen. The foods are the week's own (Use it up); the rest is this draft's. */
export function PlanQuestions({
  household, question, kid, photo, answers, onAnswers, fresh, onFresh, onTurn, newCount, onGo, onPhoto, onBack, onDone,
}: {
  household: Household;
  question: Question;
  /** Whose turn is open over the last question. */
  kid: string | null;
  onTurn: (personId: string) => void;
  /** New recipes found for the kids to pick from. */
  fresh: FreshEntry[];
  onFresh: (f: FreshEntry) => void;
  /** The fridge photo is open over the foods question. */
  photo: boolean;
  answers: AnswersDraft;
  onAnswers: (a: AnswersDraft) => void;
  /** As chosen, or as follows from what they picked. */
  newCount: NewCount;
  onGo: (q: Question) => void;
  onPhoto: () => void;
  onBack: (q: Question) => void;
  onDone: (asked: Asked) => void;
}) {
  const u = useUseUp(household);
  const weekHref = useWeekHref();
  const { weekStart } = useShownWeek(household);
  const sayWeek = useSayWeek();
  const nextWeek = useNextWeek();
  const box = useFoodBox(u);
  const fridge = useFridge(u);
  const { likes } = answers;
  const likeBoxes = useLikesBoxes(likes, (l) => onAnswers({ ...answers, likes: l }));
  const ready = u.state === "ready";
  const k = useKids(u, { active: question === "nights" && kid !== null, answers, onAnswers, fresh, onFresh });
  const no = QUESTIONS.indexOf(question);
  const turn = question === "nights" ? (k.kids.find((p) => p.id === kid) ?? null) : null;
  // How much shopping, how many new recipes and the kids' picks: each has an answer already, so they wait here.
  const [more, setMore] = useState(kid !== null);

  // Each question starts at its top, with a screen reader on its title. The first one is left alone: it just opened.
  const title = useRef<HTMLHeadingElement>(null);
  const onScreen = photo && fridge.url ? "photo" : question;
  const shown = useRef<string>(onScreen);
  useEffect(() => {
    if (shown.current === onScreen) return;
    shown.current = onScreen;
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [onScreen]);

  // However the photo is left (its ×, the phone's own back, its foods saved), it goes, with what was read from it.
  const { drop } = fridge;
  const wasPhoto = useRef(photo);
  useEffect(() => {
    if (wasPhoto.current && !photo) drop();
    wasPhoto.current = photo;
  }, [photo, drop]);

  const using = useMemo(
    () => u.dinners.filter((d) => !flagsOf(toMeal(d.row), u.people).some((f) => f.kind === "allergy")),
    [u.dinners, u.people],
  );
  const pictured = useMemo(
    () => using.filter((d) => u.photos[d.row.id]).slice(0, STRIP).map((d) => ({ id: d.row.id, name: d.row.name, src: u.photos[d.row.id]! })),
    [using, u.photos],
  );
  // The left page of a laptop: a dinner that uses what is there, else any of the family's own. Held once found, so a
  // food added or taken off never changes the picture behind the question.
  const [cover, setCover] = useState<{ src: string; name: string; width: number | null } | null>(null);
  if (ready && cover === null) {
    const first = [...using.map((d) => d.row), ...u.rows].find((m) => u.photos[m.id]);
    if (first) setCover({ src: u.photos[first.id]!, name: first.name, width: first.photo_width });
  }

  // Nothing to ask about: every night has its dinner, and the plan screen shows them.
  if (ready && u.open.length === 0) return <PlanScreen household={household} asked={null} onChangeAnswers={null} />;

  const stepLine = (
    <>
      {/* How many there are is known once the household is. */}
      {ready && no >= 0 ? `Question ${no + 1} of ${QUESTIONS.length}` : "Plan my week"}
      {nextWeek && ", for next week"}
    </>
  );
  // A photo step opened from a link or a reload has no photo: the question shows.
  if (ready && photo && fridge.url) {
    return (
      <FridgeCheck
        fridge={fridge}
        room={Math.max(0, MAX_USE_UP - u.foods.length)}
        offline={u.offline}
        step={stepLine}
        onClose={() => onBack("foods")}
        onUsed={() => onBack("foods")}
      />
    );
  }

  const cooking = u.open.length - offNights(u.open, answers).length;
  const shopLess = shopLessOf(answers, u.foods);
  // A dinner of the family's own that a kid picked keeps its night, so that night gets no new recipe.
  const kept = k.picks.filter((p) => !p.mealId.startsWith("new:")).length;
  const toFill = Math.max(0, cooking - kept);
  const every = newCount === ALL_NEW || (toFill > 0 && newCount >= toFill);
  const count: NewCount = every ? ALL_NEW : newCount;

  const next = async () => {
    if (question === "likes") {
      // A craving typed and not yet added counts too.
      if (likeBoxes.addAll()) onGo("foods");
    } else if (question === "foods") {
      // Foods typed and not yet added count too.
      if (await box.addTyped()) onGo("nights");
    } else if (box.adding) return;
    else {
      const settled = settleAnswers({ ...answers, picks: k.picks }, { open: u.open, busy: u.busy, foods: u.foods });
      void u.keepQuick(settled.nights);
      onDone({ fresh, answers: settled, foods: u.foods, count });
    }
  };
  const note = !ready ? null
    : question === "likes" ? (likes.tastes.length > 0 ? tasteNames(likes.tastes) : picked(likes) ? null : ASK_COPY.noLikes)
    : question === "nights" ? (u.offline ? ASK_COPY.offline : cooking === 0 ? ASK_COPY.allOff
      : (every && toFill > 0 ? newSumLine(cooking, u.foods.length, kept) : sumLine(cooking, u.foods.length))
        + (every && kept > 0 ? "" : pickedBy(k.kids.filter((p) => k.dinnerOf(p)).map(k.label))))
    : null;

  // The first question's left page is the cuisine picked last. It stays for the rest in a household with no photos yet, so
  // the questions do not move across the screen.
  const taste = likes.tastes[likes.tastes.length - 1] ?? "italian";
  const page = question === "likes" || (ready && !cover) ? { src: tastePage(taste), name: TASTE_LABEL[taste], width: TASTE_PAGE_WIDTH } : cover;
  const stands = plate(page?.width);

  return (
    <div data-live={u.live ? "on" : undefined} className="flex flex-1 flex-col">
      {(page || u.state === "loading") && (
        <div data-split="" aria-hidden="true" className={`hidden ${leftPage}`} style={stands.page}>
          <div className={`relative overflow-hidden ${stands.className}`} >
            {page ? (
              <Photo src={page.src} name="" crop="hero" width={page.width} hint={false} className="absolute! inset-0 aspect-auto!" />
            ) : (
              <div className="bk-skeleton absolute inset-0" />
            )}
          </div>
          {page && <p className={`break-words font-display text-tonight text-ink ${underPlate}`}>{page.name}</p>}
        </div>
      )}

      <header data-bk-header className={`bk-gutter ${screenTop} pb-2`}>
        <div className="flex min-h-11 items-center gap-1">
          {no > 0 && <IconButton icon={ChevronLeft} size={26} label="Back" onClick={() => onBack(QUESTIONS[no - 1])} className="-ml-2.5" />}
          <p className="min-w-0 flex-1 text-small text-ink-soft">
            {stepLine}
          </p>
          <IconButton icon={X} label="Close" href={weekHref("/week")} className="-mr-2.5" />
        </div>
        <h1 ref={title} tabIndex={-1} className="font-display text-question text-balance text-ink outline-none">
          {TITLE[question]}
        </h1>
        {question === "likes" && <p className="mt-1 text-small text-ink-soft">{ASK_COPY.likesSub}</p>}
        {question === "foods" && <p className="mt-1 text-small text-ink-soft">{ASK_COPY.foodsSub}</p>}
      </header>

      <div className="bk-gutter flex flex-col gap-4 pt-2 pb-8">
        {u.state === "offline-cached" && <ErrorBanner message={ASK_COPY.offline} actionLabel="Try again" onAction={u.retry} />}
        {u.state === "failed" && <ErrorBanner message={sayWeek(ASK_COPY.loadFailed)} actionLabel="Try again" onAction={u.retry} />}
        {u.state === "loading" && (
          <>
            <SkeletonLines lines={4} size="body" />
            <Loading label="Opening Plan my week" />
          </>
        )}
        {ready && question === "likes" && <LikesQuestion likes={likes} onLikes={(l) => onAnswers({ ...answers, likes: l })} boxes={likeBoxes} />}
        {ready && question === "likes" && u.lastWeekCount > 0 && (
          <Link href={weekHref("/week?repeat=1")} className={`${textAction} self-start`}>
            {sayWeek("Repeat last week instead")}
          </Link>
        )}
        {ready && question === "foods" && (
          <Foods
            u={u}
            box={box}
            count={using.length}
            pictured={pictured}
            fridge={fridge}
            onPhoto={(file) => {
              fridge.look(file);
              onPhoto();
            }}
          />
        )}
        {ready && question === "nights" && <Nights u={u} weekStart={weekStart} answers={answers} onAnswers={onAnswers} />}
        {ready && question === "nights" && (
          <div className="border-b border-line">
            <button
              type="button"
              data-testid="plan-more"
              aria-expanded={more}
              onClick={() => setMore((m) => !m)}
              className="flex min-h-13 w-full items-center justify-between gap-3 py-2 text-left bk-press"
            >
              <span className="min-w-0">
                <span className="block text-small font-semibold text-ink">{ASK_COPY.more}</span>
                {!more && <span className="block text-small text-ink-soft">{k.kids.length > 0 ? ASK_COPY.moreKids : ASK_COPY.moreAbout}</span>}
              </span>
              <Icon icon={ChevronDown} size={20} className={more ? "rotate-180" : ""} />
            </button>
          </div>
        )}
        {ready && question === "nights" && more && (
          <>
            <Part head={ASK_COPY.shopHead} id="plan-shop">
              <Segmented
                label={ASK_COPY.shopHead}
                options={[{ id: "normal", label: ASK_COPY.normal }, { id: "less", label: ASK_COPY.less }]}
                value={shopLess ? "less" : "normal"}
                onChange={(v) => onAnswers({ ...answers, shopLess: v === "less" })}
              />
              <p className="text-small text-ink-soft">{shopLess ? `${ASK_COPY.lessDetail}.` : `${normalDetail(formatDollars(household.budget_cents), every)}.`}</p>
            </Part>
            {toFill === 0 && cooking > 0 ? null : u.canPlan ? (
              <Part head={ASK_COPY.newHead} id="plan-new">
                <Segmented
                  label={ASK_COPY.newHead}
                  options={countOptions(toFill)}
                  value={`${count}`}
                  onChange={(id) => onAnswers({ ...answers, count: Number(id) as NewCount })}
                />
                <p className="text-small text-ink-soft">
                  {count === 0 ? ASK_COPY.noneNote : count === ALL_NEW ? everyNote(toFill, likes.tastes, kept > 0) : ASK_COPY.newNote}
                </p>
              </Part>
            ) : (
              // None of the family's own to mix them with: every dinner is a new one, so there is no count to ask for.
              <Part head={ASK_COPY.allNewHead} id="plan-new">
                <p className="text-small text-ink-soft">{likes.tastes.length > 0 ? everyNote(toFill, likes.tastes, kept > 0) : ASK_COPY.allNewNote}</p>
              </Part>
            )}
            {k.kids.length > 0 && (
              <Part head={KIDS_COPY.title} id="plan-kids">
                <p className="text-small text-ink-soft">{KIDS_COPY.sub}</p>
                <KidRows k={k} onTurn={onTurn} />
              </Part>
            )}
          </>
        )}
      </div>

      {(ready || u.state === "loading") && (
        <>
          <div className="mt-auto" />
          <div className={barBottom}>
            <div className="flex flex-col gap-2 pt-1 pb-2 wide:items-end">
              <p id="plan-next-note" role="status" className="min-h-[1lh] text-center text-small text-ink-soft">
                {/* Its line is kept when there is nothing to say, so the button under it stays put from question to question. */}
                {note}
              </p>
              <Button
                variant="main"
                className="disabled:opacity-45 wide:max-w-80"
                disabled={!ready || (question === "nights" && (cooking === 0 || u.offline))}
                busy={box.adding}
                busyLabel="Adding…"
                aria-describedby="plan-next-note"
                onClick={() => void next()}
              >
                {question === "nights" ? ASK_COPY.plan : ASK_COPY.next}
              </Button>
            </div>
          </div>
        </>
      )}

      {ready && turn && (
        <KidTurn key={turn.id} kid={turn} k={k} offline={u.offline} onNext={(p) => onTurn(p.id)} onClose={() => onBack("nights")} />
      )}
    </div>
  );
}

function Part({ head, id, children }: { head: string; id: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 pb-4">
      <h2 id={id} className="font-display text-title text-ink">
        {head}
      </h2>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Question 2

type FoodBox = {
  typed: string;
  setTyped: (t: string) => void;
  say: string | null;
  adding: boolean;
  addTyped: () => Promise<boolean>;
  addOne: (food: string) => Promise<void>;
  remove: (food: string) => Promise<void>;
};

/** The box that takes several foods at once. What could not be added stays typed, with why under it. */
function useFoodBox(u: UseUp): FoodBox {
  const [typed, setTyped] = useState("");
  const [say, setSay] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const busy = useRef(false);

  /** True when every food typed is on the list now. */
  const addTyped = async (): Promise<boolean> => {
    const foods = splitFoods(typed);
    if (busy.current) return false;
    if (foods.length === 0) return true;
    if (foods.some((f) => f.length > FOOD_CHARS)) {
      setSay(ASK_COPY.tooLong);
      return false;
    }
    busy.current = true;
    setAdding(true);
    try {
      let said: string | null = null;
      for (const [i, food] of foods.entries()) {
        const r = await u.add(food);
        // One already there is no reason to stop.
        if (r === null || r === USE_UP_COPY.repeat) {
          said = said ?? r;
          continue;
        }
        setTyped(foods.slice(i).join(", "));
        setSay(r);
        return false;
      }
      setTyped("");
      setSay(foods.length === 1 ? said : null);
      return true;
    } finally {
      busy.current = false;
      setAdding(false);
    }
  };

  return {
    typed, setTyped, say, adding, addTyped,
    addOne: async (food) => setSay(await u.add(food)),
    remove: async (food) => setSay(await u.remove(food)),
  };
}

function Foods({ u, box, count, pictured, fridge, onPhoto }: {
  u: UseUp; box: FoodBox; count: number; pictured: { id: string; name: string; src: string }[]; fridge: Fridge; onPhoto: (file: File) => void;
}) {
  const full = u.foods.length >= MAX_USE_UP;
  const line = u.offline ? USE_UP_COPY.offline : (box.say ?? (full ? USE_UP_COPY.full : ""));
  const some = u.foods.length > 0;
  const camera = (
    <PhotoButton className="w-full min-h-13" disabled={u.offline || full} onFile={onPhoto}>
      {some && fridge.used ? FRIDGE_COPY.another : FRIDGE_COPY.take}
    </PhotoButton>
  );
  return (
    <>
      {!some && (
        <div className="flex flex-col gap-2">
          {camera}
          <p className="text-small text-ink-soft">{FRIDGE_COPY.takeNote}</p>
        </div>
      )}
      {some && (
        <ul aria-label="What you have" className="flex flex-wrap gap-2">
          {u.foods.map((food) => (
            <li key={food} className="max-w-full">
              <Chip removeLabel={`Remove ${food}`} onRemove={() => void box.remove(food)} disabled={u.offline} className="max-w-full break-words">
                {food}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2">
        {!some && (
          <p aria-hidden="true" className="text-small font-semibold text-ink">
            {FRIDGE_COPY.orType}
          </p>
        )}
        <form
          className="flex items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void box.addTyped();
          }}
        >
          <TextField
            className="min-w-0 flex-1"
            label={ASK_COPY.addLabel}
            hideLabel
            placeholder={ASK_COPY.addHint}
            maxLength={300}
            enterKeyHint="done"
            value={box.typed}
            onChange={(e) => box.setTyped(e.target.value)}
            disabled={u.offline || full}
          />
          <Button variant="ghost" type="submit" className="min-h-12" disabled={u.offline || full || box.adding}>
            {ASK_COPY.add}
          </Button>
        </form>
        <p role="status" className={line ? `text-small ${line === USE_UP_COPY.failed ? "text-error" : "text-ink-soft"}` : "sr-only"}>
          {line}
        </p>
      </div>
      {some && camera}

      {u.recent.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-small font-semibold text-ink-soft">{ASK_COPY.recent}</p>
          <ul className="flex flex-wrap gap-2">
            {u.recent.map((food) => (
              <li key={food} className="max-w-full">
                <button
                  type="button"
                  className={`${ghostButton} max-w-full break-words`}
                  aria-label={`Add ${food}`}
                  disabled={u.offline || full}
                  onClick={() => void box.addOne(food)}
                >
                  <Icon icon={Plus} size={18} />
                  {food}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {u.foods.length > 0 && (
        <section aria-labelledby="plan-using" className="flex flex-col gap-3 border-t border-line pt-4">
          <h2 id="plan-using" className="font-display text-title text-ink">
            {countLine(count)}
          </h2>
          {pictured.length > 0 && (
            // Reaches the edge of the screen, so the last photo is seen to go on. Focusable, so the keys can scroll it.
            <ul aria-labelledby="plan-using" tabIndex={0} data-scroll-x className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
              {pictured.map((p) => (
                <li key={p.id} className="w-32 shrink-0">
                  <Photo src={p.src} name={p.name} crop="thumb" className="w-full aspect-[4/3]! rounded-md" />
                  <span className="sr-only">{p.name}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Question 3

function Nights({ u, weekStart, answers, onAnswers }: { u: UseUp; weekStart: string; answers: AnswersDraft; onAnswers: (a: AnswersDraft) => void }) {
  const already = alreadyLine(u.planned);
  const anyBusy = u.open.some((d) => u.busy.includes(d));
  return (
    <>
      <ul className="divide-y divide-line border-b border-line">
        {u.open.map((day) => (
          <li key={day} data-testid={`plan-ask-${day}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <span className="w-24 shrink-0 text-small font-semibold text-ink">{dinnerDate(weekStart, day) === u.today ? "Tonight" : dayName(day)}</span>
            <span className="min-w-0 grow basis-40">
              <Segmented
                label={dayName(day)}
                options={NIGHT_OPTIONS}
                value={nightAnswer(answers, day, u.busy)}
                onChange={(a) => onAnswers({ ...answers, nights: { ...answers.nights, [day]: a } })}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-small text-ink-soft">{[already, ASK_COPY.quickNote, anyBusy && ASK_COPY.busyNote].filter(Boolean).join(" ")}</p>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// The kids' question

function KidRows({ k, onTurn }: { k: Kids; onTurn: (personId: string) => void }) {
  const waiting = k.kids.filter((p) => !k.dinnerOf(p));
  return (
    <>
      <ul className="divide-y divide-line border-b border-line">
        {k.kids.map((p) => {
          const dinner = k.dinnerOf(p);
          const who = k.label(p);
          return (
            <li key={p.id} data-testid={`plan-kid-${p.id}`} className="flex min-h-[88px] flex-wrap items-center gap-x-3 gap-y-2 py-2">
              {dinner ? (
                <>
                  <Photo src={dinner.photo} name={dinner.c.meal.name} crop="thumb" className="w-24 shrink-0 aspect-[4/3]! rounded-md" />
                  <span className="min-w-0 grow basis-24">
                    <span className="block text-meta font-semibold text-ink-soft">{pickedLine(who)}</span>
                    <span className="block break-words font-display text-dish-plan text-ink">{dinner.c.meal.name}</span>
                  </span>
                  <button type="button" className={`${textAction} shrink-0`} onClick={() => onTurn(p.id)}>
                    {KIDS_COPY.change}
                    <span className="sr-only"> {who}’s dinner</span>
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-0 grow basis-24">
                    <span className="block break-words text-item text-ink">{p.name}</span>
                    <span className="block text-small text-ink-soft">{ageLine(p.age)}</span>
                  </span>
                  {k.room && (
                    <Button variant="ghost" className="shrink-0" onClick={() => onTurn(p.id)}>
                      {turnOf(who)}
                    </Button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {waiting.length > 0 && <p className="text-small text-ink-soft">{k.room ? KIDS_COPY.skip : KIDS_COPY.full}</p>}
    </>
  );
}
