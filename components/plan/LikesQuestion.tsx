"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { addLikes, MAX_AVOID, MAX_CRAVINGS, type AddProblem, type Likes } from "@/lib/domain/likes";
import { TASTE_LABEL, TASTES, type Taste } from "@/lib/domain/tastes";
import { splitFoods } from "@/lib/plan/answers";
import { ASK_COPY } from "@/lib/plan/ask-words";
import { PHOTO_CREDITS, PHOTO_LICENSE, tasteTile } from "@/lib/plan/taste-photos";
import { pickBadge } from "@/lib/ui";

type Words = "cravings" | "avoid";
const MOST: Record<Words, number> = { cravings: MAX_CRAVINGS, avoid: MAX_AVOID };
const FULL: Record<Words, string> = { cravings: ASK_COPY.craveFull, avoid: ASK_COPY.avoidFull };
const said = (kind: Words, p: AddProblem): string | null => (p === "full" ? FULL[kind] : p === "long" ? ASK_COPY.tooLong : null);

export type LikesBoxes = {
  typed: Record<Words, string>;
  say: Record<Words, string | null>;
  setTyped: (kind: Words, text: string) => void;
  add: (kind: Words) => void;
  /** Adds what is typed in both and not yet added, as Next does. False when some of it did not fit. */
  addAll: () => boolean;
};

/** The two boxes under the photos. What does not fit stays typed, with why under it. */
export function useLikesBoxes(likes: Likes, onLikes: (l: Likes) => void): LikesBoxes {
  const [typed, setTyped] = useState<Record<Words, string>>({ cravings: "", avoid: "" });
  const [say, setSay] = useState<Record<Words, string | null>>({ cravings: null, avoid: null });
  const take = (kinds: Words[]): boolean => {
    const next = { ...likes };
    const left = { ...typed };
    const why = { ...say };
    for (const kind of kinds) {
      const r = addLikes(likes[kind], splitFoods(typed[kind]), MOST[kind]);
      next[kind] = r.list;
      left[kind] = r.left.join(", ");
      why[kind] = said(kind, r.problem);
    }
    onLikes(next);
    setTyped(left);
    setSay(why);
    return kinds.every((k) => left[k] === "");
  };
  return {
    typed, say,
    setTyped: (kind, text) => setTyped((t) => ({ ...t, [kind]: text })),
    add: (kind) => void take([kind]),
    addAll: () => take(["cravings", "avoid"]),
  };
}

/** One kind of cooking: its photo and its name. Picked shows as a ring and a check, and is said as pressed. */
function Tile({ taste, on, onToggle }: { taste: Taste; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle} className="flex w-full flex-col gap-1 text-left bk-press">
      <span
        className={`relative block w-full rounded-md transition-shadow duration-[var(--bk-dur-fast)] ease-out ${
          on ? "ring-[2.5px] ring-accent ring-offset-1 ring-offset-ground" : ""
        }`}
      >
        <Photo src={tasteTile(taste)} name={TASTE_LABEL[taste]} crop="tile" hint={false} className="w-full aspect-[4/3]! rounded-md" />
        <span aria-hidden="true" className={`${pickBadge} ${on ? "scale-100 opacity-100" : "scale-50 opacity-0"}`}>
          <Icon icon={Check} size={18} stroke={2.5} />
        </span>
      </span>
      <span className="font-display text-taste text-ink">{TASTE_LABEL[taste]}</span>
    </button>
  );
}

function WordsPart({ kind, head, label, hint, likes, onLikes, boxes }: {
  kind: Words; head: string; label: string; hint: string; likes: Likes; onLikes: (l: Likes) => void; boxes: LikesBoxes;
}) {
  const list = likes[kind];
  const line = boxes.say[kind];
  return (
    <section aria-labelledby={`plan-${kind}`} className="flex min-w-0 flex-col gap-2">
      <h2 id={`plan-${kind}`} className="font-display text-title text-ink">
        {head}
      </h2>
      {list.length > 0 && (
        <ul aria-labelledby={`plan-${kind}`} className="flex flex-wrap gap-2">
          {list.map((food) => (
            <li key={food} className="max-w-full">
              <Chip
                removeLabel={`Remove ${food}`}
                onRemove={() => onLikes({ ...likes, [kind]: list.filter((x) => x !== food) })}
                className="max-w-full break-words"
              >
                {food}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          boxes.add(kind);
        }}
      >
        <TextField
          className="min-w-0 flex-1"
          label={label}
          hideLabel
          placeholder={hint}
          maxLength={200}
          enterKeyHint="done"
          value={boxes.typed[kind]}
          onChange={(e) => boxes.setTyped(kind, e.target.value)}
        />
        <Button variant="ghost" type="submit" className="min-h-12" aria-label={kind === "avoid" ? ASK_COPY.avoidAdd : label}>
          {ASK_COPY.add}
        </Button>
      </form>
      <p role="status" className={line ? "text-small text-ink-soft" : "sr-only"}>
        {line}
      </p>
    </section>
  );
}

/** Question 1: the kinds of cooking they like, then what they crave and what they are tired of. Nothing here is required. */
export function LikesQuestion({ likes, onLikes, boxes }: { likes: Likes; onLikes: (l: Likes) => void; boxes: LikesBoxes }) {
  const [credits, setCredits] = useState(false);
  const toggle = (t: Taste) =>
    onLikes({ ...likes, tastes: likes.tastes.includes(t) ? likes.tastes.filter((x) => x !== t) : [...likes.tastes, t] });
  return (
    <>
      <ul aria-label={ASK_COPY.cuisines} className="grid grid-cols-[repeat(auto-fill,minmax(max(5rem,28%),1fr))] gap-x-2.5 gap-y-3 wide:grid-cols-5">
        {TASTES.map((t) => (
          <li key={t} className="min-w-0">
            <Tile taste={t} on={likes.tastes.includes(t)} onToggle={() => toggle(t)} />
          </li>
        ))}
      </ul>
      <div className="grid gap-6 pt-4 wide:grid-cols-2">
        <WordsPart kind="cravings" head={ASK_COPY.craveHead} label={ASK_COPY.craveLabel} hint={ASK_COPY.craveHint} likes={likes} onLikes={onLikes} boxes={boxes} />
        <WordsPart kind="avoid" head={ASK_COPY.avoidHead} label={ASK_COPY.avoidLabel} hint={ASK_COPY.avoidHint} likes={likes} onLikes={onLikes} boxes={boxes} />
      </div>
      <p className="text-small text-ink-soft">{ASK_COPY.likesNote}</p>
      <details className="text-small text-ink-soft" onToggle={(e) => setCredits(e.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">{ASK_COPY.credits}</summary>
        {credits && (
          <>
            <ul>
              {PHOTO_CREDITS.map((c) => (
                <li key={c.taste}>
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center underline underline-offset-4">
                    {TASTE_LABEL[c.taste]}: {c.by}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
            <p>
              Cropped and resized, under{" "}
              <a href={PHOTO_LICENSE.url} target="_blank" rel="noopener noreferrer license" className="inline-flex min-h-11 items-center underline underline-offset-4">
                {PHOTO_LICENSE.name}
              </a>
              .
            </p>
          </>
        )}
      </details>
    </>
  );
}
