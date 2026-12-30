"use client";

// One kid's turn: three photos, then their choice across the whole screen. It opens over the question on the browser's
// own modal dialog, so nothing behind it can be reached by a small thumb or by the keyboard.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Volume2, X } from "lucide-react";
import { IconButton } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner } from "@/components/ui/states";
import type { Person } from "@/lib/domain/types";
import { CHOICES } from "@/lib/plan/kids";
import { KIDS_COPY, pickedLine, turnOf, turnTitle } from "@/lib/plan/kids-words";
import { fullEnd, photoTop } from "@/lib/ui";
import { canSpeak, hush, speak } from "@/lib/speech";
import type { Kids } from "./useKids";

const FILL = "absolute! inset-0 aspect-auto!";

export function KidTurn({ kid, k, offline, onNext, onClose }: {
  kid: Person;
  k: Kids;
  offline: boolean;
  onNext: (kid: Person) => void;
  onClose: () => void;
}) {
  // The three on the screen stay where they are; only one that has to go is replaced.
  const [held, setHeld] = useState<string[]>([]);
  const [chosen, setChosen] = useState(false);
  const three = k.offer(kid, held);
  const ids = three.map((d) => d.c.meal.id);
  if (ids.join("|") !== held.join("|")) setHeld(ids);
  const mine = k.dinnerOf(kid);
  const showing = chosen && mine !== null;

  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
    return hush;
  }, [showing]);

  const who = k.label(kid);
  const next = k.after(kid);
  const missing = CHOICES - three.length;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="kid-title"
      data-testid={showing ? "kid-picked" : "kid-turn"}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={`m-0 size-full max-h-none max-w-none overflow-y-auto overscroll-contain border-0 p-0 ${showing ? "bg-accent text-on-accent" : "bg-ground text-ink"}`}
    >
      {showing ? (
        <div className="flex min-h-full flex-col wide:flex-row">
          <div className="relative min-h-[45svh] flex-1 wide:my-auto wide:ml-12 wide:aspect-[3/2] wide:min-h-0 wide:w-[47vw] wide:max-w-3xl wide:flex-none wide:overflow-hidden wide:rounded-md">
            <Photo src={mine.photo} name={mine.c.meal.name} crop="tile" hint={false} priority className={FILL} />
          </div>
          <div className={`bk-gutter flex min-h-[43svh] min-w-0 flex-col justify-between gap-6 pt-6 ${fullEnd} wide:flex-1 wide:justify-center wide:gap-8 wide:pb-6`}>
            <h1 id="kid-title" ref={title} tabIndex={-1} className="outline-none">
              <span className="mb-1 block text-item">{pickedLine(who)}</span>
              <span className="block break-words font-display text-picked text-balance wide:text-picked-wide">{mine.c.meal.name}</span>
            </h1>
            <div className="flex flex-col items-center gap-1 wide:flex-row wide:gap-6">
              <button
                type="button"
                className="flex min-h-13 w-full items-center justify-center rounded-pill bg-on-accent px-6 text-center text-item text-accent outline-on-accent! bk-press wide:max-w-80"
                onClick={() => (next ? onNext(next) : onClose())}
              >
                {next ? turnOf(k.label(next)) : KIDS_COPY.done}
              </button>
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center px-2 text-body font-semibold text-on-accent underline underline-offset-4 outline-on-accent! bk-press"
                onClick={() => setChosen(false)}
              >
                {KIDS_COPY.again}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className={`flex min-h-full flex-col ${fullEnd}`}>
          <header className={`bk-gutter flex items-center justify-between gap-2 ${photoTop} pb-2 wide:pt-6 wide:pb-4`}>
            <h1 id="kid-title" ref={title} tabIndex={-1} className="min-w-0 break-words font-display text-question text-balance outline-none wide:text-turn">
              {turnTitle(who)}
            </h1>
            <IconButton icon={X} label="Close" onClick={onClose} className="-mr-2.5 shrink-0" />
          </header>
          {three.length === 0 && !k.finding ? (
            <div className="bk-gutter pt-2">
              <ErrorBanner
                message={offline ? KIDS_COPY.noneOffline : KIDS_COPY.none}
                actionLabel={offline ? undefined : KIDS_COPY.lookAgain}
                onAction={offline ? undefined : k.lookAgain}
              />
            </div>
          ) : (
            <ul className="flex flex-1 flex-col wide:my-auto wide:flex-none wide:flex-row wide:gap-1">
              {three.map(({ c, photo }) => (
                <li key={c.meal.id} className="relative flex min-h-44 flex-1 flex-col">
                  <button
                    type="button"
                    className="flex flex-1 flex-col text-left outline-offset-[-4px]! bk-press"
                    onClick={() => {
                      k.pick(kid, c.meal.id);
                      setChosen(true);
                    }}
                  >
                    <span className="relative block w-full flex-1 wide:aspect-[3/2] wide:flex-none">
                      <Photo src={photo} name={c.meal.name} crop="tile" hint={false} priority className={FILL} onFallback={() => k.photoFailed(c.meal.id)} />
                    </span>
                    <span className={`bk-gutter flex min-h-14 w-full items-center py-2 font-display text-title text-balance ${canSpeak() ? "pr-16!" : ""}`}>
                      <span className="min-w-0 break-words">{c.meal.name}</span>
                    </span>
                  </button>
                  {canSpeak() && (
                    <IconButton
                      icon={Volume2}
                      label={`Hear ${c.meal.name}`}
                      onClick={() => speak(c.meal.name)}
                      className="absolute! right-[calc(var(--bk-gutter)-10px)] bottom-1.5"
                    />
                  )}
                </li>
              ))}
              {k.finding &&
                Array.from({ length: missing }, (_, i) => (
                  <li key={i} aria-hidden="true" className="flex min-h-44 flex-1 flex-col">
                    <span className="bk-skeleton flex-1 wide:aspect-[3/2] wide:flex-none" />
                    <span className="bk-gutter flex min-h-14 items-center text-small text-ink-soft">{KIDS_COPY.finding}</span>
                  </li>
                ))}
            </ul>
          )}
          <p role="status" className="sr-only">
            {k.finding && missing > 0 ? KIDS_COPY.finding : ""}
          </p>
        </div>
      )}
    </dialog>
  );
}
