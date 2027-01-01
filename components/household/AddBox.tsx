"use client";

import { useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";

/** A box that adds one thing to the list over it. What could not be saved stays typed. */
export function AddBox({ label, onAdd }: { label: string; onAdd: (text: string) => Promise<boolean> }): ReactElement {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || busy) return;
        setBusy(true);
        void onAdd(text)
          .then((ok) => ok && setText(""))
          .finally(() => setBusy(false));
      }}
    >
      <TextField
        className="min-w-0 flex-1"
        label={label}
        hideLabel
        icon={Plus}
        placeholder="Add something"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={80}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {text.trim() && (
        <Button type="submit" variant="ghost" disabled={busy}>
          Add
        </Button>
      )}
    </form>
  );
}
