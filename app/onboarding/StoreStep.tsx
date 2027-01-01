"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { findStores, STORE_SEARCH_WORDS, type StoreChoice, type StoreSearch } from "@/components/StorePicker";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { RadioRows } from "@/components/ui/RadioRows";
import { ErrorBanner } from "@/components/ui/states";
import { barBottom, textAction } from "@/lib/ui";

/** Setup's last step: the store the list takes its products and prices from. */
export function StoreStep({ onChoose, onSkip }: { onChoose: (s: StoreChoice) => Promise<void>; onSkip: () => void }): ReactElement {
  const [zip, setZip] = useState("");
  const [search, setSearch] = useState<StoreSearch>({ status: "idle", stores: [] });
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { status, stores } = search;
  const chosen = stores.find((s) => s.id === picked);

  async function find(e: FormEvent) {
    e.preventDefault();
    setPicked("");
    setSearch({ status: "searching", stores: [] });
    setSearch(await findStores(zip));
  }

  async function save() {
    if (!chosen || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onChoose(chosen);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  const words = STORE_SEARCH_WORDS[status] ?? (status === "done" && stores.length === 0 ? "No stores found near that ZIP code." : null);
  return (
    <>
      <div className="bk-gutter flex flex-1 flex-col gap-3 pb-6 pt-2">
        <form onSubmit={(e) => void find(e)} className="flex items-end gap-2">
          <TextField
            className="min-w-0 flex-1"
            label="ZIP code"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            value={zip}
            onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))}
          />
          <Button type="submit" variant="ghost" className="min-h-12!" busy={status === "searching"}>
            Find stores
          </Button>
        </form>
        <p aria-live="polite" className="text-small text-ink-soft empty:hidden">
          {words}
        </p>
        {stores.length > 0 && (
          <div className="border-b border-line">
            <RadioRows label="Your store" name="setup-store" options={stores.map((s) => ({ value: s.id, label: s.name, detail: s.address }))} value={picked} onChange={setPicked} />
          </div>
        )}
        <p className="text-small text-ink-soft">Also shop at Costco or Amazon? You can add them later in Household.</p>
        {failed && <ErrorBanner message="That didn’t save. Try again." />}
      </div>
      <div className={`${barBottom} flex flex-col items-center`}>
        <Button variant="main" disabled={!chosen} busy={busy} busyLabel="Saving…" onClick={() => void save()}>
          Start planning
        </Button>
        <button type="button" className={textAction} disabled={busy} onClick={onSkip}>
          Skip for now
        </button>
      </div>
    </>
  );
}
