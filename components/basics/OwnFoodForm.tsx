"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { OWN_UNITS, ownPick, type BasicSlot, type OwnUnit, type Pick, type PickKind } from "@/lib/domain/basics";

const PLURAL: Record<PickKind, string> = { main: "mains", side: "sides", snack: "snacks" };

/** Your own food: a name, how much goes in one box (or one adult's bowl), and one of the units the package maths handles. */
export function OwnFoodForm({
  kind,
  slot,
  onAdd,
  onCancel,
}: {
  kind: PickKind;
  slot: BasicSlot;
  onAdd: (p: Pick) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<OwnUnit>("each");
  const [error, setError] = useState<string | null>(null);
  const where = slot === "breakfast" ? "breakfasts" : PLURAL[kind];

  function add() {
    const n = amount.trim() === "" ? Number.NaN : Number(amount.trim().replace(",", "."));
    const r = ownPick(kind, name, n, unit);
    if ("error" in r) {
      setError(r.error);
      return;
    }
    onAdd(r.pick);
  }

  return (
    <div className="flex w-full flex-col gap-3 rounded-md border border-line bg-surface p-3">
      <TextField label="What is it?" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      <TextField
        label={slot === "breakfast" ? "For one adult" : "In one lunchbox"}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        autoComplete="off"
      />
      <div className="flex flex-col gap-1">
        <Segmented label="Unit" options={OWN_UNITS.map((u) => ({ id: u, label: u }))} value={unit} onChange={setUnit} />
        <p className="text-small text-ink-soft">Each is one whole item, like one apple or one cheese stick.</p>
      </div>
      {error && (
        <p role="alert" className="text-small text-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" onClick={add}>
          Add to {where}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
