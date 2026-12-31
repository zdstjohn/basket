"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";

export interface StoreChoice {
  id: string;
  name: string;
  address: string;
  chain: string;
}

type Status = "idle" | "searching" | "done" | "bad_zip" | "not_configured" | "error";
export interface StoreSearch {
  status: Status;
  stores: StoreChoice[];
}

/** What each answer that is not a list says. */
export const STORE_SEARCH_WORDS: Partial<Record<Status, string>> = {
  searching: "Looking for stores…",
  bad_zip: "Enter a 5-digit ZIP code.",
  not_configured: "Store prices aren’t set up yet.",
  error: "We couldn’t look up stores just now. Try again.",
};

/** The Kroger-family stores near a ZIP code. Never throws: what went wrong is the status. */
export async function findStores(zip: string): Promise<StoreSearch> {
  if (!/^\d{5}$/.test(zip)) return { status: "bad_zip", stores: [] };
  try {
    const res = await fetch(`/api/kroger/locations?zip=${zip}`);
    if (res.status === 503) return { status: "not_configured", stores: [] };
    if (!res.ok) return { status: "error", stores: [] };
    return { status: "done", stores: (await res.json()) as StoreChoice[] };
  } catch {
    return { status: "error", stores: [] };
  }
}

/** Looks up Kroger-family stores by ZIP code; tapping one chooses it. */
export function StorePicker({
  onChoose,
  onCancel,
}: {
  onChoose: (store: StoreChoice) => Promise<void>;
  onCancel: () => void;
}) {
  const [zip, setZip] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [stores, setStores] = useState<StoreChoice[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{5}$/.test(zip)) return setStatus("bad_zip");
    setStatus("searching");
    setSaveFailed(false);
    const found = await findStores(zip);
    setStores(found.stores);
    setStatus(found.status);
  }

  async function choose(s: StoreChoice) {
    setSaveFailed(false);
    try {
      await onChoose(s);
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <div className="grid gap-2 pb-3">
      <form onSubmit={search} className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          label="ZIP code"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={5}
          value={zip}
          onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))}
        />
        <Button type="submit" variant="ghost" busy={status === "searching"}>
          Search
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </form>
      <p aria-live="polite" role={status === "idle" || status === "searching" || status === "done" ? undefined : "alert"} className="text-small text-ink-soft empty:hidden">
        {STORE_SEARCH_WORDS[status]}
        {status === "done" && stores.length === 0 && "No stores found near that ZIP code."}
        {saveFailed && "That didn’t save. Try again."}
      </p>
      {status === "done" && stores.length > 0 && (
        <ul className="divide-y divide-line">
          {stores.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => void choose(s)} className="flex min-h-13 w-full flex-col justify-center py-2 text-left">
                <span className="text-body text-ink">{s.name}</span>
                <span className="text-small text-ink-soft">{s.address}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
