"use client";

import { pushConfigured } from "@/lib/push/config";
import { OfflineSavedLine } from "@/components/household/OfflineSavedLine";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { BasicsSection } from "@/components/basics/BasicsSection";
import { AlwaysHaveSection } from "@/components/household/AlwaysHaveSection";
import { useStoreSetup } from "@/components/StoreSetup";
import { SignOutButton } from "@/components/household/SignOutButton";
import { Disclosure } from "@/components/household/Disclosure";
import { DinnerTimeRow } from "@/components/household/DinnerTimeRow";
import { RemindersSection } from "@/components/household/RemindersSection";
import { StaplesSection } from "@/components/household/StaplesSection";
import { StoresSection } from "@/components/household/StoresSection";
import { personLabel } from "@/lib/domain/flags";
import { HandPicker, useHandWords } from "@/components/HandPicker";
import { LookPicker, useLookWords } from "@/components/LookPicker";
import { PersonRow } from "@/components/PersonRow";
import { StorePicker, type StoreChoice } from "@/components/StorePicker";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner } from "@/components/ui/states";
import { householdWritten } from "@/lib/db/writes";
import { createBrowserClient } from "@/lib/db/client";
import {
  createInviteLink,
  deletePerson,
  listPeople,
  StalePersonError,
  updateHousehold,
  upsertPerson,
} from "@/lib/db/queries/household";
import type { Household } from "@/lib/db/rows";
import { formatDollars, formatExtra, parseMoneyToCents } from "@/lib/domain/money-input";
import { householdServings } from "@/lib/domain/portions";
import type { Person } from "@/lib/domain/types";
import { connectedDetail, krogerStore } from "@/lib/kroger/banner";
import { fmNotices } from "@/lib/list/fm-notices";
import { subscribeHousehold } from "@/lib/realtime";
import { servingsText } from "@/lib/text/typography";
import { ghostButton, textAction } from "@/lib/ui";
import { PersonEditor, type PersonDraft } from "./PersonEditor";

const NEW_PERSON: PersonDraft = { name: "", age: 0, diet: "none", appetite: 1, dislikes: [], allergies: [] };

const STORES = [
  { label: "Fred Meyer", detail: "Pickup and delivery" },
  { label: "Amazon", detail: "Saved items" },
  { label: "Costco", detail: "Checklist only" },
];

export function HouseholdScreen({
  household,
  initialPeople,
  memberCount,
  isOwner,
  krogerEnabled,
  cartEnabled,
  fredMeyerConnected,
  fredMeyerNotice,
}: {
  household: Household;
  initialPeople: Person[];
  memberCount: number;
  isOwner: boolean;
  /** Whether Kroger shelf prices can be looked up on this server. */
  krogerEnabled: boolean;
  /** Whether people can connect their own Kroger account here. */
  cartEnabled: boolean;
  fredMeyerConnected: boolean;
  /** How the last connect attempt ended, from the `fm` address parameter. */
  fredMeyerNotice: "connected" | "denied" | "failed" | null;
}) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [people, setPeople] = useState(initialPeople);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  // A save found the person deleted on the other phone: they are gone from here too, and this says why.
  const [removedElsewhere, setRemovedElsewhere] = useState(false);
  const [budget, setBudget] = useState(formatDollars(household.budget_cents));
  const [cushion, setCushion] = useState(formatExtra(household.cushion_cents));
  const [saved, setSaved] = useState({ budget: household.budget_cents, cushion: household.cushion_cents });
  const [fieldError, setFieldError] = useState<{ field: "budget" | "cushion"; message: string } | null>(null);
  const [saveFailed, setSaveFailed] = useState<"budget" | "cushion" | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteState, setInviteState] = useState<"idle" | "working" | "error">("idle");
  const [copied, setCopied] = useState(false);
  const linkField = useRef<HTMLDivElement>(null);
  const { cartChains, safeway } = useStoreSetup();
  const [krogerName, setKrogerName] = useState(household.kroger_location_name);
  const kroger = krogerStore(krogerName, cartChains);
  const notices = fmNotices(kroger.name);
  const [picking, setPicking] = useState(false);
  const [connected, setConnected] = useState(fredMeyerConnected);
  const [fmNotice, setFmNotice] = useState<keyof ReturnType<typeof fmNotices> | null>(fredMeyerNotice);
  useEffect(() => {
    // The notice is shown once: take ?fm= out of the address so a reload or a shared link does not repeat it.
    const url = new URL(window.location.href);
    if (!url.searchParams.has("fm")) return;
    url.searchParams.delete("fm");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const [disconnecting, setDisconnecting] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), 4000);
    return () => clearTimeout(t);
  }, [justSaved]);

  async function disconnectFredMeyer() {
    setDisconnecting(true);
    try {
      const res = await fetch("/api/kroger/disconnect", { method: "POST" });
      if (res.status !== 204) throw new Error("disconnect failed");
      setConnected(false);
      householdWritten();
      setFmNotice(null);
    } catch {
      setFmNotice("disconnectFailed");
    } finally {
      setDisconnecting(false);
    }
  }

  // Another phone may change a person (an allergy added, say): reload so this one never saves over it.
  useEffect(() => {
    let current = true;
    const stop = subscribeHousehold(household.id, ["people"], () => {
      listPeople(sb, household.id)
        .then((fresh) => {
          if (current) setPeople(fresh);
        })
        .catch(() => {}); // keep what is on screen; the next change or foreground tries again
    });
    return () => {
      current = false;
      stop();
    };
  }, [sb, household.id]);

  async function chooseKrogerStore(s: StoreChoice) {
    await updateHousehold(sb, household.id, { kroger_location_id: s.id, kroger_location_name: s.name });
    setKrogerName(s.name);
    setPicking(false);
  }

  async function savePerson(draft: PersonDraft) {
    let person: Person;
    try {
      person = await upsertPerson(sb, household.id, draft, draft.id ? undefined : people.length);
    } catch (e) {
      // The other phone saved first: the row shows what it saved, and the editor reloads (it reads the error too).
      // Deleted there: the person goes from here as well.
      if (e instanceof StalePersonError) {
        const latest = e.latest;
        if (latest) setPeople((list) => list.map((p) => (p.id === latest.id ? latest : p)));
        else {
          setPeople((list) => list.filter((p) => p.id !== draft.id));
          setEditing(null);
          setRemovedElsewhere(true);
          return;
        }
      }
      throw e;
    }
    setPeople((list) =>
      draft.id ? list.map((p) => (p.id === person.id ? person : p)) : [...list, person],
    );
    setEditing(null);
  }

  async function removePerson(id: string) {
    await deletePerson(sb, id);
    setPeople((list) => list.filter((p) => p.id !== id));
    setEditing(null);
  }

  async function saveBudget(field: "budget" | "cushion") {
    const text = field === "budget" ? budget : cushion;
    const cents = parseMoneyToCents(text);
    const show = field === "budget" ? setBudget : setCushion;
    const format = field === "budget" ? formatDollars : formatExtra;
    setSaveFailed(null);
    setJustSaved(false);
    if (cents === null) {
      show(format(saved[field]));
      setFieldError({ field, message: "Enter an amount like $200." });
      return;
    }
    setFieldError(null);
    show(format(cents));
    if (cents === saved[field]) return;
    try {
      await updateHousehold(
        sb,
        household.id,
        field === "budget" ? { budget_cents: cents } : { cushion_cents: cents },
      );
      setSaved((was) => ({ ...was, [field]: cents }));
      setJustSaved(true);
    } catch {
      // What was typed stays in the box, so Retry sends the same amount.
      setSaveFailed(field);
    }
  }

  async function invite() {
    setInviteState("working");
    setCopied(false);
    try {
      setInviteLink(await createInviteLink(sb));
      setInviteState("idle");
    } catch {
      setInviteState("error");
    }
  }

  async function copyLink() {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
    } catch {
      linkField.current?.querySelector("input")?.select(); // clipboard blocked: leave it selected to copy by hand
    }
  }

  const servings = householdServings(people);
  const rowBase = "flex min-h-13 items-center gap-3 py-2";
  const title = "font-display text-title text-ink";
  const lookWords = useLookWords();
  const handWords = useHandWords();
  const failure = fmNotice === "failed" || fmNotice === "disconnectFailed";

  return (
    <div className="flex flex-col">
      <ScreenHeader title="Household" />
      <div className="bk-gutter flex flex-col gap-[var(--bk-card-gap)] pt-2 pb-8">
        <section aria-label="At the table" className="flex flex-col">
          <h2 className={title}>At the table</h2>
          <ul className="divide-y divide-line border-b border-line">
            {people.map((p) => (
              <li key={p.id}>
                <PersonRow
                  person={p}
                  label={personLabel(p, people)}
                  expanded={editing === p.id}
                  onClick={() => {
                    setRemovedElsewhere(false);
                    setEditing(editing === p.id ? null : p.id);
                  }}
                />
                {editing === p.id && (
                  <div className="pb-3">
                    <PersonEditor
                      key={p.id}
                      initial={p}
                      onSave={savePerson}
                      onDelete={() => removePerson(p.id)}
                      deleteLabel={personLabel(p, people)}
                      onCancel={() => setEditing(null)}
                    />
                  </div>
                )}
              </li>
            ))}
            {editing === "new" && (
              <li className="py-3">
                <PersonEditor initial={NEW_PERSON} onSave={savePerson} onCancel={() => setEditing(null)} />
              </li>
            )}
          </ul>
          <p role="status" className={removedElsewhere ? "text-small font-semibold text-ink" : "sr-only"}>
            {removedElsewhere ? "Removed on the other phone." : ""}
          </p>
          <div className="flex items-center justify-between gap-3 border-b border-line py-2">
            <p className="min-w-0 text-small text-ink-soft">{servingsText(servings)} at dinner</p>
            <button
              type="button"
              className={`${textAction} shrink-0`}
              onClick={() => {
                setRemovedElsewhere(false);
                setEditing("new");
              }}
            >
              Add person
            </button>
          </div>
          <DinnerTimeRow household={household} />
          <BasicsSection household={household} people={people} />
          <Disclosure title="Shared with" detail={memberCount === 1 ? "Just you so far" : `${memberCount} people`}>
            {isOwner ? (
              <Button variant="ghost" className="self-start" onClick={invite} busy={inviteState === "working"}>
                Invite
              </Button>
            ) : (
              <p className="text-small text-ink-soft">Whoever set up this household can invite someone.</p>
            )}
              {inviteState === "error" && (
                <div className="pb-3">
                  <ErrorBanner message="We couldn’t make an invite just now. Try again." />
                </div>
              )}
              {inviteLink && (
                <div className="grid gap-2 pb-3">
                  <div ref={linkField}>
                    <TextField label="Invite link" readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} />
                  </div>
                  <div className="flex items-center gap-3">
                    <Button variant="ghost" onClick={copyLink}>
                      Copy
                    </Button>
                    <span aria-live="polite" className="text-small text-ink-soft">
                      {copied ? "Copied. The link works once and lasts a week." : ""}
                    </span>
                  </div>
                </div>
              )}
          </Disclosure>
        </section>

        <section aria-label="Shopping" className="flex flex-col">
          <h2 className={title}>Shopping</h2>
          <Disclosure title="Weekly budget" detail={`${formatDollars(saved.budget)}, plus ${formatDollars(saved.cushion)} wiggle room`}>
          <div className="grid grid-cols-2 items-start gap-3">
            <TextField
              className="[&_input]:tabular-nums"
              label="Weekly budget"
              aria-label="Weekly budget target"
              inputMode="decimal"
              value={budget}
              error={fieldError?.field === "budget" ? fieldError.message : undefined}
              onChange={(e) => {
                setBudget(e.target.value);
                setFieldError(null);
              }}
              onBlur={() => void saveBudget("budget")}
            />
            <TextField
              className="[&_input]:tabular-nums"
              label="Wiggle room"
              inputMode="decimal"
              value={cushion}
              error={fieldError?.field === "cushion" ? fieldError.message : undefined}
              onChange={(e) => {
                setCushion(e.target.value);
                setFieldError(null);
              }}
              onBlur={() => void saveBudget("cushion")}
            />
          </div>
          {saveFailed && <ErrorBanner message="That didn’t save." actionLabel="Retry" onAction={() => void saveBudget(saveFailed)} />}
          <div role="status">{justSaved && <Banner role={null}>Saved.</Banner>}</div>
          </Disclosure>
          <Disclosure
            title="Stores"
            anchor="stores"
            startOpen={fredMeyerNotice !== null}
            detail={krogerName ? `Your ${kroger.name}${connected ? ", connected" : ""}` : "Pick your store for real shelf prices"}
          >
          <ul className="divide-y divide-line">
            {STORES.map((s) => {
              const shelf = krogerEnabled && s.label === "Fred Meyer";
              return (
                <li key={s.label}>
                  <Row
                    title={shelf ? (krogerName ? `Your ${kroger.name}` : "Fred Meyer or QFC") : s.label}
                    detail={shelf ? ((krogerName ? kroger.place : null) ?? "Pick your store for real shelf prices") : s.detail}
                    base={rowBase}
                  >
                    {shelf ? (
                      !picking && (
                        <Button variant="ghost" onClick={() => setPicking(true)}>
                          {krogerName ? "Change" : "Choose store"}
                        </Button>
                      )
                    ) : null}
                  </Row>
                  {shelf && picking && <StorePicker onChoose={chooseKrogerStore} onCancel={() => setPicking(false)} />}
                </li>
              );
            })}
            {safeway && (
              <li>
                <Row title="Safeway" detail="Through Instacart. Prices and checkout are in Instacart." base={rowBase} />
              </li>
            )}
            {((cartEnabled && kroger.canSendCart) || connected) && (
              <li>
                <Row
                  title={`${kroger.name} account`}
                  base={rowBase}
                  detail={
                    connected ? (
                      <span className="flex items-center gap-1 text-ink">
                        <Icon icon={Check} size={18} />
                        {connectedDetail(kroger)}
                      </span>
                    ) : (
                      `You’ll sign in on ${kroger.name}’s own page. Basket never sees your password.`
                    )
                  }
                >
                  {connected ? (
                    <Button variant="ghost" onClick={disconnectFredMeyer} busy={disconnecting}>
                      Disconnect
                    </Button>
                  ) : cartEnabled ? (
                    <a href="/api/kroger/connect?next=/household" className={ghostButton}>
                      Connect
                    </a>
                  ) : null}
                </Row>
                {fmNotice && (
                  <div className="pb-3">
                    {failure ? <ErrorBanner message={notices[fmNotice]} /> : <Banner>{notices[fmNotice]}</Banner>}
                  </div>
                )}
              </li>
            )}
          </ul>
          </Disclosure>
          <StoresSection household={household} kroger={kroger} />
          <StaplesSection household={household} />
          <AlwaysHaveSection household={household} />
        </section>

        <section aria-label="This phone" className="flex flex-col">
          <h2 className={title}>This phone</h2>
          {pushConfigured() && <RemindersSection />}
          <Disclosure title="Light or dark" detail={lookWords}>
            <LookPicker />
          </Disclosure>
          <Disclosure title="Left or right handed" detail={handWords}>
            <HandPicker />
          </Disclosure>
          <div className="flex flex-col gap-4 pt-4">
            <OfflineSavedLine />
            <SignOutButton />
          </div>
        </section>
      </div>
    </div>
  );
}

/** A 52 px row: the name and a line of detail on the left, an action on the right. */
function Row({ title, detail, base, children }: { title: string; detail: ReactNode; base: string; children?: ReactNode }) {
  return (
    <div className={base}>
      <span className="min-w-0 flex-1">
        <span className="block text-body text-ink">{title}</span>
        <span className="block text-small text-ink-soft">{detail}</span>
      </span>
      {children}
    </div>
  );
}
