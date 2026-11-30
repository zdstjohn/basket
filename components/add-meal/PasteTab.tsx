"use client";

import { useState } from "react";
import type { RecipeDraft } from "@/lib/ai/schemas";
import { blankDraft } from "@/lib/add-meal-saved";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/states";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { ghostButton, quietLink } from "@/lib/ui";
import { draftFromText, messageFor } from "./api";

/** Paste recipe text, or a link to a recipe page; or start one by hand with only its name (no AI, no network). */
export function PasteTab({
  value,
  onChange,
  onDraft,
  onStart,
}: {
  value: string;
  onChange: (v: string) => void;
  onDraft: (d: RecipeDraft) => void;
  onStart: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState("");

  async function read() {
    const text = value.trim();
    if (!text) return;
    onStart();
    setLoading(true);
    setError(null);
    try {
      onDraft(await draftFromText(text));
    } catch (e) {
      setError(messageFor(e, /^https?:\/\//i.test(text)));
    } finally {
      setLoading(false);
    }
  }

  function start() {
    if (!name.trim()) return;
    const draft = blankDraft(name);
    onStart();
    setError(null);
    onDraft(draft);
    // Back to the paste box if they let this one go.
    setTyping(false);
    setName("");
  }

  if (typing) {
    return (
      <form
        className="bk-gutter mt-3 flex flex-col items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <TextField
          id="typed-name"
          label="What’s it called?"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoComplete="off"
          className="w-full"
        />
        <Button variant="ghost" type="submit" disabled={!name.trim()}>
          Start
        </Button>
        <button type="button" onClick={() => setTyping(false)} className={quietLink}>
          Paste a recipe instead
        </button>
      </form>
    );
  }

  return (
    <form
      className="bk-gutter mt-3 flex flex-col items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void read();
      }}
    >
      <TextAreaField
        id="paste"
        label="Recipe text or link"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        placeholder="Paste the ingredients, or a link to the recipe"
        className="w-full [&_textarea]:min-h-32"
      />
      <button type="submit" disabled={loading || !value.trim()} className={ghostButton}>
        {loading ? "Reading…" : "Read recipe"}
      </button>
      <button type="button" onClick={() => setTyping(true)} className={quietLink}>
        Type it myself
      </button>
      {error && (
        <div className="w-full">
          <ErrorBanner message={error} />
        </div>
      )}
    </form>
  );
}
