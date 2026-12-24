"use client";

import { useState, type ReactElement } from "react";
import { Plus, Search } from "lucide-react";
import { Chip } from "@/components/ui/Chip";
import { Button, ButtonLink } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import type { Household } from "@/lib/db/rows";
import { MAX_USE_UP, searchHref } from "@/lib/use-up/match";
import { noneLine, noOpenLine, searchNote, USE_UP_COPY } from "@/lib/use-up/words";
import { ghostButton, screenEndOutside } from "@/lib/ui";
import { UseUpDinners } from "./UseUpDinners";
import { useWeekHref } from "@/components/useWeekPick";
import { useSayWeek } from "@/components/week/WeekScope";
import { useUseUp } from "./useUseUp";

/** Use it up: say what won't last this week, and see the saved dinners that use it. */
export function UseUpScreen({ household }: { household: Household }): ReactElement {
  const u = useUseUp(household);
  const weekHref = useWeekHref();
  const sayWeek = useSayWeek();
  const [typed, setTyped] = useState("");
  const [say, setSay] = useState<string | null>(null);

  const cached = u.state === "offline-cached";
  const full = u.foods.length >= MAX_USE_UP;
  const line = u.offline ? USE_UP_COPY.offline : (say ?? (full ? USE_UP_COPY.full : ""));

  const add = async (text: string, fromBox: boolean) => {
    const r = await u.add(text);
    setSay(r);
    if (fromBox && r === null) setTyped("");
  };
  const remove = async (food: string) => setSay(await u.remove(food));

  return (
    <section data-live={u.live ? "on" : undefined} className={`flex flex-1 flex-col ${screenEndOutside}`}>
      <ScreenHeader title={USE_UP_COPY.title} back={{ href: weekHref("/week"), label: "Back" }} />

      <div className="bk-gutter flex flex-col gap-4 pt-2">
        {u.state === "failed" && (
          <ErrorBanner message={sayWeek(USE_UP_COPY.loadFailed)} actionLabel="Try again" onAction={u.retry} />
        )}

        {u.state === "loading" && (
          <>
            <Loading label="Loading Use it up" />
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{USE_UP_COPY.heading}</h2>
              <SkeletonLines lines={3} size="small" />
            </div>
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{USE_UP_COPY.dinners}</h2>
              <SkeletonLines lines={3} size="small" />
            </div>
          </>
        )}

        {(u.state === "ready" || cached) && (
          <>
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{USE_UP_COPY.heading}</h2>
              {u.foods.length > 0 && (
                <ul aria-label="Using up" className="flex flex-wrap gap-2">
                  {u.foods.map((food) => (
                    <li key={food} className="max-w-full">
                      <Chip
                        removeLabel={`Remove ${food}`}
                        onRemove={() => void remove(food)}
                        disabled={u.offline}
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
                  void add(typed, true);
                }}
              >
                <TextField
                  className="min-w-0 flex-1"
                  label={USE_UP_COPY.addLabel}
                  hideLabel
                  placeholder={USE_UP_COPY.addLabel}
                  maxLength={40}
                  enterKeyHint="done"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  disabled={u.offline || full}
                />
                <Button variant="ghost" type="submit" disabled={u.offline || full}>
                  {USE_UP_COPY.add}
                </Button>
              </form>
              <p role="status" className={`text-small ${line === USE_UP_COPY.failed ? "text-error" : "text-ink-soft"}`}>
                {line}
              </p>

              {!cached && u.recent.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-small font-semibold text-ink-soft">{USE_UP_COPY.recent}</p>
                  <ul className="flex flex-wrap gap-2">
                    {u.recent.map((food) => (
                      <li key={food} className="max-w-full">
                        <button
                          type="button"
                          className={`${ghostButton} max-w-full break-words`}
                          aria-label={`Add ${food}`}
                          disabled={u.offline || full}
                          onClick={() => void add(food, false)}
                        >
                          <Icon icon={Plus} size={18} />
                          {food}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {u.foods.length === 0 ? (
              <p className="text-body text-ink">{USE_UP_COPY.empty}</p>
            ) : (
              <>
                <p className="text-small text-ink-soft">{sayWeek(USE_UP_COPY.haveNote)}</p>
                {!cached && (
                  <div className="flex flex-col gap-3">
                    <h2 className="font-display text-title text-ink">{USE_UP_COPY.dinners}</h2>
                    <UseUpDinners
                      dinners={u.dinners}
                      photos={u.photos}
                      people={u.people}
                      verdicts={u.verdicts}
                      dinnerDates={u.dinnerDates}
                      today={u.today}
                      nextNight={u.nextNight}
                      offline={u.offline}
                      plan={u.plan}
                    />
                    {u.dinners.length === 0 && <p className="text-body text-ink">{noneLine(u.foods)}</p>}
                    {u.nextNight === null ? (
                      <p className="text-small text-ink-soft">{sayWeek(noOpenLine(u.everyNightPlanned))}</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <ButtonLink variant="ghost" href={weekHref(searchHref({ day: u.nextNight, slot: u.slot, foods: u.foods }))}>
                          <Icon icon={Search} size={18} />
                          {USE_UP_COPY.search}
                        </ButtonLink>
                        <p className="text-small text-ink-soft">{searchNote(u.nextNight)}</p>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
