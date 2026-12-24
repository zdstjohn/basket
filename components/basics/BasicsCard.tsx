"use client";

import { Backpack, CalendarDays, Soup } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { PickFlagLines } from "@/components/basics/PickFlagLines";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { personLabel } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import type { PlannedBasic } from "@/lib/domain/basics";
import { LABELS_LINE, addsLine, basicAllergyLines, cardCopy, schoolDaysOf, schoolLine, showsLabelsLine, whoFor } from "@/lib/week/basics-copy";

/**
 * The usual breakfasts and lunchboxes on the week. Self-contained: it draws nothing until something is set up, so a
 * household that has not used Household's section sees the week as it was. No heading of its own, and no accent.
 */
export function BasicsCard({
  planned,
  people,
  weekDays,
  daysOff,
  addsCents,
  onSchoolDays,
}: {
  planned: PlannedBasic[];
  people: Person[];
  weekDays: Day[];
  daysOff: Day[];
  addsCents: number | null;
  onSchoolDays: () => void;
}) {
  const sayWeek = useSayWeek();
  const copy = cardCopy(planned, people, weekDays);
  if (copy.breakfast === null && copy.boxHead === null) return null;

  const breakfast = copy.breakfast === null ? null : planned.find((p) => p.basic.slot === "breakfast" && p.basic.picks.some((k) => k.kind === "main"));
  const boxes =
    copy.boxHead === null
      ? []
      : planned.filter((p) => p.basic.slot === "lunch" && p.person && p.basic.picks.some((k) => k.kind === "main"));
  const shown = [...(breakfast ? [breakfast] : []), ...boxes];
  const labels = shown.some((p) => showsLabelsLine(whoFor(p.basic, p.person, people)));
  const adds = addsCents === null ? null : addsLine(addsCents);
  const school = schoolDaysOf(planned);

  return (
    <div className="bk-gutter">
      <section aria-label="Breakfasts and lunchboxes" data-testid="basics-card" className="flex flex-col gap-3 rounded-md bg-surface shadow-card p-3">
        {breakfast && copy.breakfast !== null && (
          <div className="flex items-start gap-3">
            <Icon icon={Soup} size={22} className="mt-0.5 text-ink-soft" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-body font-semibold text-ink">Breakfasts</p>
              <p className="break-words text-small text-ink-soft">{copy.breakfast}</p>
              <PickFlagLines lines={basicAllergyLines(breakfast.basic, people, people)} />
            </div>
          </div>
        )}
        {copy.boxHead !== null && (
          <div className="flex items-start gap-3">
            <Icon icon={Backpack} size={22} className="mt-0.5 text-ink-soft" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-body font-semibold text-ink">{sayWeek(copy.boxHead)}</p>
              {copy.boxSub !== null && <p className="break-words text-small text-ink-soft">{copy.boxSub}</p>}
              {boxes.map((p) => {
                const child = p.person as Person;
                const lines = p.plan.length > 0 ? basicAllergyLines(p.basic, [child], people) : [];
                return lines.length === 0 ? null : (
                  <div key={p.basic.id} data-testid={`box-flags-${child.id}`}>
                    <span className="sr-only">{personLabel(child, people)}’s lunchbox</span>
                    <PickFlagLines lines={lines} />
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {labels && <p className="text-small text-ink-soft">{LABELS_LINE}</p>}
        {adds !== null && <p className="text-small text-ink-soft">{sayWeek(adds)}</p>}
        {copy.boxHead !== null && (
          <div className="flex items-center gap-3">
            <Icon icon={CalendarDays} size={22} className="text-ink-soft" />
            <p className="min-w-0 flex-1 text-small text-ink">{schoolLine(school, daysOff, weekDays)}</p>
            <Button variant="ghost" onClick={onSchoolDays}>
              Change
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
