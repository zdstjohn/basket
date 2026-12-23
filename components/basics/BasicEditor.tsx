"use client";

import { useState } from "react";
import { PickChips } from "@/components/basics/PickChips";
import { PickFlagLines } from "@/components/basics/PickFlagLines";
import { Button } from "@/components/ui/Button";
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from "@/lib/domain/basic-picks";
import { activeDays, planBasic, weekIndex, type Basic, type BasicSlot, type Pick, type PickKind } from "@/lib/domain/basics";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { ghostButton } from "@/lib/ui";
import {
  NO_MAIN, OFFLINE, SAVE_FAILED, boxWeekLines, breakfastNotes, breakfastWeekLine, editorIntro, showsLabelsLine, stapleNote, whoFor,
} from "@/lib/week/basics-copy";
import { dayShort } from "@/lib/week/format";

const SCHOOL_WEEK: Day[] = ["mon", "tue", "wed", "thu", "fri"];
const KINDS: PickKind[] = ["main", "side", "snack"];

/** The built-in picks of a kind, each as the household saved it if it did, then the household's own picks of that kind. */
function offered(builtIn: readonly Pick[], kind: PickKind, saved: Pick[]): Pick[] {
  const mine = saved.filter((p) => p.kind === kind);
  return [...builtIn.map((b) => mine.find((p) => p.key === b.key) ?? b), ...mine.filter((p) => !builtIn.some((b) => b.key === p.key))];
}

/** Sets up one basic: its school days (or weekdays) and what goes in. Saves the days and the picked picks only. */
export function BasicEditor({
  slot,
  person,
  people,
  initial,
  weekDays,
  weekStart,
  daysOff,
  staples,
  offline,
  onSave,
  onClose,
}: {
  slot: BasicSlot;
  person: Person | null;
  people: Person[];
  initial: Basic | null;
  weekDays: Day[];
  /** The week being shown, so the rotation carries on from week to week the way the list does. */
  weekStart: string;
  daysOff: Day[];
  staples: { canonical: string; active: boolean }[];
  offline: boolean;
  onSave: (b: { days: Day[]; picks: Pick[] }) => Promise<void>;
  onClose: () => void;
}) {
  const [days, setDays] = useState<Day[]>(initial?.days ?? SCHOOL_WEEK);
  const [picks, setPicks] = useState<Pick[]>(initial?.picks ?? []);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // The offer is fixed when the sheet opens, so a pick you un-pick stays there until you close it.
  const [saved] = useState<Pick[]>(initial?.picks ?? []);

  const who = whoFor({ slot }, person, people);
  const intro = editorIntro(slot, person, people);
  const draft: Basic = { id: initial?.id ?? "", slot, personId: person?.id ?? null, days, picks };
  const staple = stapleNote(picks, staples);

  const setKind = (kind: PickKind, v: Pick[]) =>
    setPicks(KINDS.flatMap((k) => (k === kind ? v : picks.filter((p) => p.kind === k))));
  const toggleDay = (d: Day) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

  const turns = weekIndex(weekStart) * draft.days.length;
  const week = activeDays(draft, weekDays, { daysOff: [], replaced: [] });
  let box: { head: string; sub: string | null; notes?: string };
  if (slot === "breakfast") {
    box = { head: breakfastWeekLine(planBasic(draft, week, turns)), sub: null, notes: breakfastNotes(draft, people) };
  } else if (!picks.some((p) => p.kind === "main")) {
    box = NO_MAIN;
  } else {
    const going = activeDays(draft, weekDays, { daysOff, replaced: [] });
    box = boxWeekLines(planBasic(draft, going).length, week.length, daysOff.filter((d) => draft.days.includes(d)), weekDays);
  }

  async function save() {
    if (busy || offline) return;
    setBusy(true);
    setFailed(false);
    try {
      await onSave({ days: weekDays.filter((d) => days.includes(d)), picks });
    } catch {
      setFailed(true);
      setBusy(false);
      return;
    }
    setBusy(false);
    onClose();
  }

  const chips = (label: string, kind: PickKind, builtIn: readonly Pick[]) => (
    <PickChips
      key={kind}
      label={label}
      kind={kind}
      slot={slot}
      options={offered(builtIn, kind, saved)}
      value={picks.filter((p) => p.kind === kind)}
      who={who}
      people={people}
      disabled={offline}
      onChange={(v) => setKind(kind, v)}
    />
  );

  return (
    <div className="flex flex-col gap-4 px-4 pb-6">
      <p className="text-small text-ink-soft">{intro.sub}</p>
      {showsLabelsLine(who) && <PickFlagLines lines={[]} labelsLine />}
      <div role="group" aria-label="Days" className="flex flex-wrap gap-2">
        {weekDays.map((d) => {
          const on = days.includes(d);
          return (
            <button
              key={d}
              type="button"
              aria-pressed={on}
              disabled={offline}
              onClick={() => toggleDay(d)}
              className={`inline-flex min-h-[46px] min-w-11 items-center justify-center rounded-md px-3 py-2 text-body ${
                on ? "border border-ink bg-ink font-semibold text-ground" : ghostButton
              }`}
            >
              {dayShort(d)}
            </button>
          );
        })}
      </div>
      {slot === "breakfast" ? (
        chips("Breakfasts", "main", BREAKFASTS)
      ) : (
        <>
          {chips("Mains", "main", LUNCH_MAINS)}
          {chips("Sides", "side", LUNCH_SIDES)}
          {chips("Snacks", "snack", LUNCH_SNACKS)}
        </>
      )}
      {staple !== null && <p className="text-small text-ink-soft">{staple}</p>}
      <div aria-live="polite" className="flex flex-col gap-1 rounded-md bg-sunk p-3">
        <p className="text-small font-semibold text-ink">{box.head}</p>
        {box.sub && <p className="text-small text-ink-soft">{box.sub}</p>}
        {box.notes && <p className="text-small text-ink-soft">{box.notes}</p>}
      </div>
      {offline && <p className="text-small text-ink-soft">{OFFLINE}</p>}
      {failed && (
        <p role="alert" className="text-small text-error">
          {SAVE_FAILED}
        </p>
      )}
      <Button variant="main" disabled={offline} busy={busy} busyLabel="Saving…" onClick={() => void save()}>
        Save
      </Button>
    </div>
  );
}
