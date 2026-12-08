"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { SelectField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { Switch } from "@/components/ui/Switch";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { createBrowserClient } from "@/lib/db/client";
import { updateHousehold } from "@/lib/db/queries/household";
import { DEFAULT_PREFS, getPrefs, savePrefs } from "@/lib/db/queries/reminders";
import type { Household } from "@/lib/db/rows";
import { clockMinutes, clockWords, dinnerClock } from "@/lib/domain/prep";
import { pushState, readPushEnv, turnOff, turnOn, type PushState } from "@/lib/push/client";
import { inQuiet, type Prefs } from "@/lib/reminders/due";

/** Every quarter hour from `from` to `to` (inclusive), as "HH:MM" and "7:30 pm". */
function quarters(from: string, to: string, also?: string): { value: string; label: string }[] {
  const out: string[] = [];
  for (let m = clockMinutes(from); m <= clockMinutes(to); m += 15) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
  }
  if (also && !out.includes(also)) out.push(also);
  return out.map((value) => ({ value, label: clockWords(value) }));
}

const EVENING = (also: string) => quarters("16:00", "22:00", also);
const DINNER = (also: string) => quarters("16:00", "21:00", also);
const ALL_DAY = (also: string) => quarters("00:00", "23:45", also);

const SAVE_FAILED = "That didn’t save. Try again.";

type Phase = "loading" | PushState;
type Test = "sent" | "tooMany" | "failed" | null;

function Options({ list }: { list: { value: string; label: string }[] }) {
  return (
    <>
      {list.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </>
  );
}

function Row({ title, detail, children }: { title: string; detail: string; children?: React.ReactNode }) {
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex min-h-13 items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-body text-ink">{title}</p>
          <p className="text-small text-ink-soft">{detail}</p>
        </div>
      </div>
      {children}
    </li>
  );
}

/** Reminders on this phone: turned on and off here, with the settings that go with them. Everything saves at once. */
export function RemindersSection({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const offline = useOffline();
  const [phase, setPhase] = useState<Phase>("loading");
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [dinner, setDinner] = useState(dinnerClock(household.dinner_time));
  const [turnOnFailed, setTurnOnFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [prefsFailed, setPrefsFailed] = useState(false);
  const [test, setTest] = useState<Test>(null);
  const [testing, setTesting] = useState(false);
  const alive = useRef(true);
  const quietNote = useId();

  const load = useCallback(async () => {
    try {
      const next = pushState(await readPushEnv(sb));
      if (next === "on") {
        try {
          const p = await getPrefs(sb);
          if (alive.current) {
            setPrefs(p);
            setPrefsFailed(false);
          }
        } catch {
          // Never show defaults as if they were saved: the rows stay locked until a retry loads them.
          if (alive.current) setPrefsFailed(true);
        }
      }
      if (alive.current) setPhase(next);
    } catch {
      if (alive.current) setPhase("unsupported");
    }
  }, [sb]);
  useEffect(() => {
    alive.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      alive.current = false;
    };
  }, [load]);

  async function enable() {
    const result = turnOn(sb); // the permission prompt must be the first thing the tap does
    setBusy(true);
    setTurnOnFailed(false);
    const r = await result;
    if (!alive.current) return;
    setBusy(false);
    if (r === "failed") {
      setTurnOnFailed(true);
      return;
    }
    if (r === "blocked") {
      setPhase("blocked");
      return;
    }
    await load();
  }

  async function disable() {
    setBusy(true);
    setAlert(null);
    try {
      await turnOff(sb);
    } catch {
      if (alive.current) {
        setBusy(false);
        setAlert("That didn’t turn off. Try again.");
      }
      return;
    }
    setBusy(false);
    setTest(null);
    await load();
  }

  async function change(patch: Partial<Prefs>) {
    const before = prefs;
    setAlert(null);
    setPrefs({ ...before, ...patch });
    try {
      await savePrefs(sb, patch);
    } catch {
      if (alive.current) {
        setPrefs(before);
        setAlert(SAVE_FAILED);
      }
    }
  }

  async function changeDinner(value: string) {
    const before = dinner;
    setAlert(null);
    setDinner(value);
    try {
      await updateHousehold(sb, household.id, { dinner_time: value });
    } catch {
      if (alive.current) {
        setDinner(before);
        setAlert(SAVE_FAILED);
      }
    }
  }

  async function sendTest() {
    setTesting(true);
    setTest(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      if (alive.current) setTest(res.ok ? "sent" : res.status === 429 ? "tooMany" : "failed");
    } catch {
      if (alive.current) setTest("failed");
    } finally {
      if (alive.current) setTesting(false);
    }
  }

  const quietNow = inQuiet(clockMinutes(prefs.eveningTime), prefs.quietStart, prefs.quietEnd);
  const note = "text-small text-ink-soft";
  const locked = offline || prefsFailed;

  return (
    <section aria-labelledby="household-reminders" className="flex flex-col gap-2">
      <h2 id="household-reminders" className="text-heading text-ink">
        Reminders
      </h2>
      {offline && <Banner>You’re offline. Reminders can be changed when you’re back.</Banner>}

      {phase === "loading" && (
        <>
          <SkeletonLines lines={5} size="body" />
          <Loading label="Loading reminders" />
        </>
      )}

      {phase === "off" && (
        <>
          <p className="text-body text-ink">
            Get a heads-up when a dinner needs a head start: thaw, soak, marinate, or start the slow cooker by a set time.
          </p>
          <p className={note}>
            One message the evening before, and a timed one only when timing matters. Each of you turns it on on your own phone.
          </p>
          {turnOnFailed && <ErrorBanner message="That didn’t turn on. Try again." />}
          <Button variant="ghost" className="self-start" disabled={offline} busy={busy} onClick={() => void enable()}>
            Turn on reminders on this phone
          </Button>
          <p className={note}>Either way, things to do ahead show on This week for everyone.</p>
        </>
      )}

      {phase === "needs_home_screen" && (
        <>
          <p className="text-body font-semibold text-ink">On iPhone, reminders need the Home Screen icon</p>
          <p className={note}>In Safari, tap Share, then “Add to Home Screen”. Open Basket from that icon and come back here.</p>
        </>
      )}

      {phase === "blocked" && (
        <>
          <p className="text-body font-semibold text-ink">Notifications are blocked for Basket on this phone</p>
          <p className={note}>
            Allow them in your phone’s Settings, under Notifications, then Basket. Then come back and turn reminders on.
          </p>
        </>
      )}

      {phase === "unsupported" && (
        <p className={note}>This phone can’t get notifications from Basket. Things to do ahead still show on This week.</p>
      )}

      {phase === "on" && (
        <>
          <p className="flex items-center gap-1 text-body text-ink">
            <Icon icon={Check} size={18} />
            On for this phone
          </p>
          <ul className="divide-y divide-line">
            <Row title="Evening summary" detail="The night before, if there’s something to do">
              <div className="flex items-end gap-3">
                <SelectField
                  className="min-w-0 flex-1"
                  label="At"
                  value={prefs.eveningTime}
                  disabled={locked || !prefs.eveningOn}
                  onChange={(e) => void change({ eveningTime: e.target.value })}
                >
                  <Options list={EVENING(prefs.eveningTime)} />
                </SelectField>
                <Switch
                  label="Evening summary"
                  checked={prefs.eveningOn}
                  disabled={locked}
                  describedBy={quietNow && prefs.eveningOn ? quietNote : undefined}
                  onChange={(on) => void change({ eveningOn: on })}
                />
              </div>
              {quietNow && prefs.eveningOn && (
                <p id={quietNote} className={note}>
                  That’s inside your quiet hours, so it won’t be sent.
                </p>
              )}
            </Row>
            <li className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-body text-ink">Timed reminders</p>
                <p className="text-small text-ink-soft">Like “start the slow cooker by 10:00 am”</p>
              </div>
              <Switch
                label="Timed reminders"
                checked={prefs.timedOn}
                disabled={locked}
                onChange={(on) => void change({ timedOn: on })}
              />
            </li>
            <Row title="Quiet hours" detail="Nothing is sent between these">
              <div className="flex items-end gap-3">
                <SelectField
                  className="min-w-0 flex-1"
                  label="Quiet from"
                  value={prefs.quietStart}
                  disabled={locked}
                  onChange={(e) => void change({ quietStart: e.target.value })}
                >
                  <Options list={ALL_DAY(prefs.quietStart)} />
                </SelectField>
                <span className="flex min-h-12 items-center text-body text-ink-soft">to</span>
                <SelectField
                  className="min-w-0 flex-1"
                  label="Quiet until"
                  value={prefs.quietEnd}
                  disabled={locked}
                  onChange={(e) => void change({ quietEnd: e.target.value })}
                >
                  <Options list={ALL_DAY(prefs.quietEnd)} />
                </SelectField>
              </div>
            </Row>
            <Row title="Dinner is usually at" detail="For everyone in the household">
              <SelectField
                label="Dinner is usually at"
                hideLabel
                value={dinner}
                disabled={locked}
                onChange={(e) => void changeDinner(e.target.value)}
              >
                <Options list={DINNER(dinner)} />
              </SelectField>
            </Row>
          </ul>
          {prefsFailed && <ErrorBanner message="That didn’t load. Try again." actionLabel="Retry" onAction={() => void load()} />}
          {alert && <ErrorBanner message={alert} />}
          {test === "sent" && (
            <Banner>Sent. It should arrive within a minute. If it doesn’t, check that your phone isn’t on Do Not Disturb.</Banner>
          )}
          {test === "tooMany" && <Banner>That’s enough tests for today.</Banner>}
          {test === "failed" && <Banner>That didn’t send. Try again.</Banner>}
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={offline} busy={testing} onClick={() => void sendTest()}>
              Send a test
            </Button>
            <Button variant="ghost" disabled={offline} busy={busy} onClick={() => void disable()}>
              Turn off on this phone
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
