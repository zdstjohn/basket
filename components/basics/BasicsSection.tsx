"use client";

import { Disclosure } from "@/components/household/Disclosure";
import { Backpack, ChevronRight, Soup } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BasicEditor } from "@/components/basics/BasicEditor";
import { PickFlagLines } from "@/components/basics/PickFlagLines";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Icon } from "@/components/ui/Icon";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { listBasics, saveBasic } from "@/lib/db/queries/basics";
import { listStaples } from "@/lib/db/queries/list";
import { findWeek } from "@/lib/db/queries/weeks";
import type { Household } from "@/lib/db/rows";
import { cleanDays } from "@/lib/domain/busy";
import { isChild, type Basic, type BasicSlot, type Pick } from "@/lib/domain/basics";
import { personLabel } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";
import { daysOfWeek, weekStartFor, type Day } from "@/lib/domain/weeks";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { subscribeHousehold } from "@/lib/realtime";
import {
  BREAKFAST_ROW, LOAD_FAILED, NO_CHILDREN, SECTION_SUB, SECTION_TITLE, SET_UP, TRY_AGAIN,
  basicAllergyLines, boxRow, editorIntro, rowSummary, whoFor,
} from "@/lib/week/basics-copy";

/** The editor inside its sheet, closing with the sheet's own exit. */
function EditorInSheet(props: Omit<React.ComponentProps<typeof BasicEditor>, "onClose">) {
  const close = useSheetClose();
  return <BasicEditor {...props} onClose={close} />;
}

/** The usual breakfasts and each child's lunchbox, set up once. A row opens its editor through `onOpen`. */
export function BasicsSection({
  household,
  people,
  onOpen,
}: {
  household: Household;
  people: Person[];
  onOpen?: (slot: BasicSlot, person: Person | null) => void;
}) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [basics, setBasics] = useState<Basic[] | null>(null);
  const [staples, setStaples] = useState<{ canonical: string; active: boolean }[]>([]);
  const [daysOff, setDaysOff] = useState<Day[]>([]);
  const [open, setOpen] = useState<{ slot: BasicSlot; person: Person | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const offline = useOffline();
  const latest = useRef(0);

  const load = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const weekStart = weekStartFor(new Date(), household.week_start as Day, household.time_zone);
      // Read together, so no row opens before all three have arrived (staples and days off are the editor's).
      const [b, st, week] = await Promise.all([listBasics(sb, household.id), listStaples(sb, household.id), findWeek(sb, household.id, weekStart)]);
      if (mine !== latest.current) return;
      setBasics(b);
      setStaples(st);
      setDaysOff(cleanDays(week?.days_off));
      setFailed(false);
    } catch {
      if (mine === latest.current) setFailed(true);
    }
  }, [sb, household.id, household.week_start, household.time_zone]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  useEffect(() => subscribeHousehold(household.id, ["basics", "weeks", "staples"], () => void load()), [household.id, load]);

  const weekDays = useMemo(() => daysOfWeek(household.week_start as Day), [household.week_start]);
  const children = people.filter(isChild);
  const ready = basics !== null;

  const rows: { key: string; slot: BasicSlot; person: Person | null; title: string; basic: Basic | null }[] = [
    {
      key: "breakfast", slot: "breakfast", person: null, title: BREAKFAST_ROW,
      basic: basics?.find((b) => b.slot === "breakfast") ?? null,
    },
    ...children.map((p) => ({
      key: p.id, slot: "lunch" as const, person: p, title: boxRow(personLabel(p, people)),
      basic: basics?.find((b) => b.slot === "lunch" && b.personId === p.id) ?? null,
    })),
  ];

  const setUp = rows.filter((r) => r.basic !== null && r.basic.picks.length > 0).length;

  return (
    <Disclosure title={SECTION_TITLE} detail={ready ? (setUp === 0 ? "Not set up yet" : `${setUp} set up`) : undefined}>
      <div data-testid="basics-section" className="flex flex-col gap-2">
      <p className="text-small text-ink-soft">{SECTION_SUB}</p>
      {failed && <ErrorBanner message={LOAD_FAILED} actionLabel={TRY_AGAIN} onAction={() => void load()} />}
      {!ready && !failed && <Loading label="Loading your breakfasts and lunchboxes" />}
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const set = ready && r.basic !== null && r.basic.picks.length > 0;
          const lines = ready && r.basic ? basicAllergyLines(r.basic, whoFor(r.basic, r.person, people), people) : [];
          return (
            <li key={r.key}>
              <button
                type="button"
                data-testid="basics-row"
                disabled={!ready}
                onClick={() => {
                  setOpen({ slot: r.slot, person: r.person });
                  onOpen?.(r.slot, r.person);
                }}
                className="flex min-h-13 w-full items-center gap-3 py-2 text-left"
              >
                <Icon icon={r.slot === "breakfast" ? Soup : Backpack} size={22} className="text-ink-soft" />
                <span className="min-w-0 flex-1">
                  <span className="block text-body text-ink">{r.title}</span>
                  {ready ? (
                    <span className="block text-small text-ink-soft">{rowSummary(r.basic, weekDays)}</span>
                  ) : (
                    <SkeletonLines lines={1} size="small" />
                  )}
                </span>
                {ready && (set ? <Icon icon={ChevronRight} size={18} className="text-ink-soft" /> : <span className="text-small font-semibold text-ink">{SET_UP}</span>)}
              </button>
              {lines.length > 0 && (
                <div className="pb-3">
                  <PickFlagLines lines={lines} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {open && basics && (
        <Sheet label={editorIntro(open.slot, open.person, people).title} title={editorIntro(open.slot, open.person, people).title} onClose={() => setOpen(null)}>
          <EditorInSheet
            slot={open.slot}
            person={open.person}
            people={people}
            initial={basics.find((b) => b.slot === open.slot && (open.slot === "breakfast" || b.personId === open.person?.id)) ?? null}
            weekDays={weekDays}
            weekStart={weekStartFor(new Date(), household.week_start as Day, household.time_zone)}
            daysOff={daysOff}
            staples={staples}
            offline={offline}
            onSave={async (b: { days: Day[]; picks: Pick[] }) => {
              await saveBasic(sb, household.id, { slot: open.slot, personId: open.person?.id ?? null, ...b });
              await load();
            }}
          />
        </Sheet>
      )}
      {children.length === 0 && <p className="text-small text-ink-soft">{NO_CHILDREN}</p>}
      </div>
    </Disclosure>
  );
}
