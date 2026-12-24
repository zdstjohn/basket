"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Plus, X } from "lucide-react";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Button, IconButton } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { splitFoods } from "@/lib/plan/answers";
import type { SeenFood } from "@/lib/plan/fridge";
import { askLine, choiceLabel, foundTitle, FRIDGE_COPY, notThis, tooMany, confirmLabel } from "@/lib/plan/fridge-words";
import { barBottom, photoTop, screenTop } from "@/lib/ui";
import { cleanUseUp, foodKey } from "@/lib/use-up/match";
import type { Fridge } from "./useFridge";

/** A button that opens the phone's own picker: the camera, or a photo already taken. */
export function PhotoButton({ children, variant = "ghost", disabled, className, onFile }: {
  children: ReactNode; variant?: "ghost" | "main"; disabled?: boolean; className?: string; onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={variant} disabled={disabled} className={`disabled:opacity-45 ${className ?? ""}`} onClick={() => input.current?.click()}>
        <span className="inline-flex items-center gap-2">
          <Icon icon={Camera} size={20} />
          {children}
        </span>
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** The photo with what was read from it, to be put right before any of it counts. */
export function FridgeCheck({ fridge, room, offline, step, onClose, onUsed }: {
  fridge: Fridge;
  /** How many more foods the week can hold. */
  room: number;
  offline: boolean;
  /** "Question 1 of 3", where there is room for it. */
  step: ReactNode;
  onClose: () => void;
  onUsed: () => void;
}) {
  const { phase, foods, unsure } = fridge;
  const checking = phase.is === "check";
  const n = foods.length;
  const over = n - room;

  // Each stage starts at its top, with a screen reader on its title.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [phase.is]);

  const [fixing, setFixing] = useState<SeenFood | "new" | null>(null);

  const head = checking ? foundTitle(n)
    : phase.is === "looking" ? FRIDGE_COPY.looking
    : phase.is === "failed" ? FRIDGE_COPY.failTitle
    : phase.old ? FRIDGE_COPY.oldTitle : FRIDGE_COPY.noneTitle;
  const under = checking ? FRIDGE_COPY.checkNote
    : phase.is === "looking" ? FRIDGE_COPY.lookingNote
    : phase.is === "failed" ? phase.say
    : phase.old ? FRIDGE_COPY.oldNote : FRIDGE_COPY.noneNote;
  const note = !checking ? null : (fridge.say ?? (over > 0 ? tooMany(over, room) : n === 0 && unsure.length === 0 ? FRIDGE_COPY.pickOne : null));

  return (
    <div data-testid="fridge-check" className="flex flex-1 flex-col">
      <div data-split="" className={`relative shrink-0 overflow-hidden bg-sunk wide:fixed wide:inset-y-0 wide:left-0 wide:h-auto wide:w-[47vw] ${checking ? "h-[19dvh] min-h-40" : "h-[46dvh]"}`}>
        {fridge.url && (
          // eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob
          <img src={fridge.url} alt={FRIDGE_COPY.alt} className="absolute inset-0 size-full object-cover" />
        )}
        <div className={`absolute inset-x-0 top-0 flex justify-end px-3 wide:hidden ${photoTop}`}>
          <IconButton onPhoto icon={X} label={FRIDGE_COPY.close} onClick={onClose} />
        </div>
      </div>

      <header data-bk-header className="bk-gutter pt-4 pb-2 wide:pt-0">
        <div className={`hidden wide:block ${screenTop}`}>
          <div className="flex min-h-11 items-center gap-1">
            <p className="min-w-0 flex-1 text-small text-ink-soft">{step}</p>
            <IconButton icon={X} label={FRIDGE_COPY.close} onClick={onClose} />
          </div>
        </div>
        <h1 ref={title} tabIndex={-1} className="font-display text-question text-balance text-ink outline-none">
          {head}
        </h1>
        <p role={phase.is === "failed" ? "alert" : undefined} className="mt-1 text-small text-ink-soft">
          {under}
        </p>
      </header>

      <div className="bk-gutter flex flex-col gap-4 pt-2 pb-8">
        {phase.is === "looking" && (
          <div aria-hidden="true" className="flex flex-wrap gap-2">
            {["w-28", "w-36", "w-32", "w-28", "w-40"].map((w, i) => (
              <div key={i} className={`bk-skeleton min-h-11 rounded-md ${w}`} />
            ))}
          </div>
        )}
        {checking && (
          <>
            {n > 0 && (
              <ul aria-label="Foods in your photo" className="flex flex-wrap gap-2">
                {foods.map((s) => (
                  <li key={s.food} className="max-w-full">
                    <Chip removeLabel={`Take ${s.food} off`} onRemove={() => fridge.remove(s.food)} disabled={fridge.saving} className="max-w-full">
                      <button
                        type="button"
                        aria-label={`Change ${s.food}`}
                        disabled={fridge.saving}
                        onClick={() => setFixing(s)}
                        className="-ml-3 min-h-11 min-w-0 break-words py-1 pl-3 text-left font-semibold bk-press"
                      >
                        {s.food}
                      </button>
                    </Chip>
                  </li>
                ))}
              </ul>
            )}
            {unsure.length > 0 && (
              <section aria-labelledby="fridge-unsure" className="flex flex-col gap-2">
                <h2 id="fridge-unsure" className="font-display text-title text-ink">
                  {FRIDGE_COPY.unsureHead}
                </h2>
                <ul className="divide-y divide-line border-y border-line">
                  {unsure.map((s) => (
                    <Unsure key={s.food} seen={s} disabled={fridge.saving} onAnswer={(food) => fridge.answer(s.food, food)} />
                  ))}
                </ul>
              </section>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={fridge.saving} onClick={() => setFixing("new")}>
                <Icon icon={Plus} size={18} />
                {FRIDGE_COPY.add}
              </Button>
              <PhotoButton disabled={fridge.saving || offline} onFile={fridge.look}>
                {FRIDGE_COPY.anotherShort}
              </PhotoButton>
            </div>
          </>
        )}
      </div>

      <div className="mt-auto" />
      <div className={barBottom}>
        <div className="flex flex-col gap-2 pt-1 pb-2 wide:items-end">
          {checking ? (
            <>
              <p id="fridge-note" role="status" className={note ? "text-center text-small text-ink-soft" : "sr-only"}>
                {note}
              </p>
              <Button
                variant="main"
                className="disabled:opacity-45 wide:max-w-80"
                disabled={n === 0 || over > 0}
                busy={fridge.saving}
                busyLabel="Adding…"
                aria-describedby="fridge-note"
                onClick={async () => {
                  if (await fridge.save()) onUsed();
                }}
              >
                {confirmLabel(n)}
              </Button>
            </>
          ) : phase.is === "looking" ? (
            <Button variant="ghost" className="w-full wide:max-w-80" onClick={onClose}>
              {FRIDGE_COPY.cancel}
            </Button>
          ) : (
            <>
              {(phase.is === "none" || phase.canRetry) && (
                <PhotoButton variant="main" disabled={offline} className="wide:max-w-80" onFile={fridge.look}>
                  {FRIDGE_COPY.tryAnother}
                </PhotoButton>
              )}
              <Button variant="ghost" className="w-full wide:max-w-80" onClick={onClose}>
                {FRIDGE_COPY.typeInstead}
              </Button>
            </>
          )}
        </div>
      </div>

      {fixing && (
        <FixSheet
          seen={fixing === "new" ? null : fixing}
          onSave={(names) => (fixing === "new" ? fridge.add(names) : fridge.rename(fixing.food, names[0]))}
          onTakeOff={() => fixing !== "new" && fridge.remove(fixing.food)}
          onClose={() => setFixing(null)}
        />
      )}
    </div>
  );
}

/** "Peppers or tomatoes?": one tap answers it. Left alone, it counts for nothing. */
function Unsure({ seen, disabled, onAnswer }: { seen: SeenFood; disabled: boolean; onAnswer: (food: string | null) => void }) {
  const names = [seen.food, ...seen.couldBe.slice(0, 2)];
  const alone = names.length === 1;
  return (
    <li className="flex flex-col gap-2 py-3 wide:flex-row wide:flex-wrap wide:items-center wide:justify-between">
      <p className="text-body font-semibold text-ink">{askLine(names)}</p>
      <div role="group" aria-label={askLine(names)} className="flex flex-wrap gap-2">
        {names.map((f) => (
          <Button key={f} variant="ghost" disabled={disabled} onClick={() => onAnswer(f)}>
            {alone ? FRIDGE_COPY.yes : choiceLabel(f)}
          </Button>
        ))}
        <Button variant="soft" disabled={disabled} onClick={() => onAnswer(null)}>
          {alone ? FRIDGE_COPY.no : FRIDGE_COPY.neither}
        </Button>
      </div>
    </li>
  );
}

type FixProps = { seen: SeenFood | null; onSave: (names: string[]) => void; onTakeOff: () => void };

/** Puts one food right, or adds what the photo missed. */
function FixSheet({ onClose, ...rest }: FixProps & { onClose: () => void }) {
  const title = rest.seen ? notThis(rest.seen.food) : FRIDGE_COPY.add;
  return (
    <Sheet label={title} title={title} onClose={onClose}>
      <FixBody {...rest} />
    </Sheet>
  );
}

function FixBody({ seen, onSave, onTakeOff }: FixProps) {
  const close = useSheetClose();
  const [name, setName] = useState(seen?.food ?? "");
  const [error, setError] = useState<string | undefined>();
  const save = (typed: string) => {
    // Several can be added at once, as on the question; a change is one food for one food.
    const names = seen ? [typed] : splitFoods(typed);
    const clean = names.flatMap((t) => cleanUseUp(t) ?? []).filter((t) => foodKey(t) !== "");
    if (clean.length === 0 || clean.length < names.length) {
      setError(names.some((t) => t.trim().length > 40) ? FRIDGE_COPY.tooLong : FRIDGE_COPY.empty);
      return;
    }
    onSave(clean);
    close();
  };
  return (
    <form
      className="flex flex-col gap-4 px-4 pb-6 pt-1"
      onSubmit={(e) => {
        e.preventDefault();
        save(name);
      }}
    >
      <TextField
        label={FRIDGE_COPY.whatIsIt}
        value={name}
        error={error}
        maxLength={300}
        enterKeyHint="done"
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      {seen && seen.couldBe.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-small font-semibold text-ink-soft">{FRIDGE_COPY.couldBe}</p>
          <div className="flex flex-wrap gap-2">
            {seen.couldBe.map((f) => (
              <Button key={f} variant="ghost" onClick={() => save(f)}>
                {f}
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Button variant="main" type="submit">
          {FRIDGE_COPY.save}
        </Button>
        {seen && (
          <Button
            variant="soft"
            onClick={() => {
              onTakeOff();
              close();
            }}
          >
            {FRIDGE_COPY.takeOff}
          </Button>
        )}
      </div>
    </form>
  );
}
