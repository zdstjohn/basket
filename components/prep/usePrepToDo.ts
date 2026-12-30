"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { listPrepDinners, markPrep } from "@/lib/db/queries/reminders";
import type { Household } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import { dinnerClock } from "@/lib/domain/prep";
import { fillPrep } from "@/lib/list/prep-client";
import { localNow } from "@/lib/reminders/clock";
import type { PrepDinner } from "@/lib/reminders/due";
import { cardRows, type CardRow } from "@/lib/reminders/message";

type Sb = SupabaseClient<Database>;

/** How long a row just marked done stays, reading "Done" with an Undo. */
export const JUST_DONE_MS = 6000;
const TICK_MS = 60_000;

interface Loaded {
  dinners: PrepDinner[];
  dinnerTime: string;
  date: string;
}

/**
 * A step this phone marked (or unmarked) that a load may not show yet. `after` is the last load started when the
 * write settled (Infinity while it is out): only a load started later is sure to include it, and that one drops it.
 */
interface Mark {
  done: boolean;
  after: number;
}

export interface PrepToDo {
  rows: CardRow[];
  justDone: CardRow[];
  /** Every row to draw, in order: a row just marked done stays in its place. Not part of the brief's interface. */
  list: { row: CardRow; done: boolean }[];
  mark(row: CardRow, done: boolean): Promise<void>;
  error: boolean;
  offline: boolean;
}

/**
 * What to do ahead for tonight's and tomorrow's dinners. It loads on mount and whenever `changes` (counted by the
 * week's one realtime subscription) moves, and opens no subscription of its own; the other phone's Done arrives that
 * way. A newer load replaces an older one, and a failed load keeps the last rows. It recomputes once a minute, so a
 * dinner that has started drops off.
 */
export function usePrepToDo(household: Household, sb: Sb, changes: number): PrepToDo {
  const offline = useOffline();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(new Map());
  const [justDone, setJustDone] = useState<CardRow[]>([]);
  const [error, setError] = useState(false);
  const latest = useRef(0);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const { id: householdId, time_zone: timeZone } = household;

  const reload = useCallback(() => {
    const run = ++latest.current;
    const at = localNow(new Date(), timeZone);
    void (async () => {
      try {
        // The household prop is as old as the page, so dinner time is read with the load.
        const [hh, list] = await Promise.all([
          sb.from("households").select("dinner_time").eq("id", householdId).single(),
          listPrepDinners(sb, householdId, [at.date, at.tomorrow]),
        ]);
        if (hh.error) throw new Error(hh.error.message);
        if (run !== latest.current) return;
        setLoaded({ dinners: list.dinners, dinnerTime: dinnerClock(hh.data?.dinner_time), date: at.date });
        setMarks((m) => {
          const kept = new Map([...m].filter(([, v]) => run <= v.after));
          return kept.size === m.size ? m : kept;
        });
        void fillPrep(sb, list.unworked);
      } catch {
        // Keep the last rows; nothing new to show.
      }
    })();
  }, [sb, householdId, timeZone]);

  useEffect(() => {
    reload();
    // `changes` is the trigger: the week's subscription moved.
  }, [reload, changes]);

  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    const pending = timers.current;
    const counter = latest;
    return () => {
      clearInterval(tick);
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
      counter.current++;
    };
  }, []);

  const at = useMemo(() => localNow(now, timeZone), [now, timeZone]);
  // Past midnight the two dates have moved on: load the new pair.
  const loadedDate = loaded?.date;
  useEffect(() => {
    if (loadedDate && loadedDate !== at.date) reload();
  }, [loadedDate, at.date, reload]);

  const doneKeys = useMemo(() => new Set(justDone.map((r) => r.key)), [justDone]);

  const list = useMemo(() => {
    if (!loaded) return [];
    // What is done, with this phone's marks on top; a row just marked done is drawn as open so it keeps its place.
    const dinners = loaded.dinners.map((d) => {
      let prepDone = d.prepDone;
      for (const p of d.prep) {
        const key = `${d.weekMealId}:${p.id}`;
        const m = marks.get(key);
        const done = doneKeys.has(key) ? false : m ? m.done : prepDone.includes(p.id);
        if (done !== prepDone.includes(p.id)) prepDone = done ? [...prepDone, p.id] : prepDone.filter((id) => id !== p.id);
      }
      return prepDone === d.prepDone ? d : { ...d, prepDone };
    });
    const out = cardRows(dinners, at, loaded.dinnerTime).map((row) => ({ row, done: doneKeys.has(row.key) }));
    // A just-done row whose dinner has since gone from the list still shows until its time is up.
    for (const r of justDone) if (!out.some((o) => o.row.key === r.key)) out.push({ row: r, done: true });
    return out;
  }, [loaded, marks, doneKeys, justDone, at]);

  const rows = useMemo(() => list.filter((o) => !o.done).map((o) => o.row), [list]);

  const holdDone = useCallback((row: CardRow) => {
    const old = timers.current.get(row.key);
    if (old) clearTimeout(old);
    timers.current.set(
      row.key,
      setTimeout(() => {
        timers.current.delete(row.key);
        setJustDone((j) => j.filter((r) => r.key !== row.key));
      }, JUST_DONE_MS),
    );
    setJustDone((j) => [...j.filter((r) => r.key !== row.key), row]);
  }, []);

  const letGo = useCallback((row: CardRow) => {
    const old = timers.current.get(row.key);
    if (old) clearTimeout(old);
    timers.current.delete(row.key);
    setJustDone((j) => j.filter((r) => r.key !== row.key));
  }, []);

  const setMark = (key: string, m: Mark | null) =>
    setMarks((prev) => {
      const next = new Map(prev);
      if (m) next.set(key, m);
      else next.delete(key);
      return next;
    });

  const marksNow = useRef(marks);
  useEffect(() => {
    marksNow.current = marks;
  }, [marks]);

  const mark = useCallback(
    async (row: CardRow, done: boolean) => {
      setError(false);
      const before = marksNow.current.get(row.key) ?? null;
      setMark(row.key, { done, after: Infinity });
      if (done) holdDone(row);
      else letGo(row);
      try {
        await markPrep(sb, row.weekMealId, row.itemId, done);
        setMark(row.key, { done, after: latest.current });
      } catch {
        // Put it back as it was: an unsaved Done shows the step again, an unsaved Undo shows it done (its earlier
        // Done mark comes back; a load that has since shown it done needs no mark).
        setMark(row.key, before ?? (done ? null : { done: true, after: latest.current }));
        if (done) letGo(row);
        else holdDone(row);
        setError(true);
      }
    },
    [sb, holdDone, letGo],
  );

  return { rows, justDone, list, mark, error, offline };
}
