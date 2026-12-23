"use client";

import { useEffect, useRef, useState } from "react";
import type { RecipeDraft } from "@/lib/ai/schemas";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/states";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { ghostButton } from "@/lib/ui";
import { draftFromText, messageFor } from "./api";

/** Paste recipe text, or a link to a recipe page; or start one by hand with only its name (no AI, no network). */
export function PasteTab({
  value,
  onChange,
  onDraft,
  onStart,
  onTyped,
  typing,
  focusFirst = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onDraft: (d: RecipeDraft) => void;
  onStart: () => void;
  /** Starts a meal typed by hand from its name (trimmed, never empty). No network: it never waits for anything. */
  onTyped: (name: string) => void;
  /** The name field in place of the paste box. */
  typing: boolean;
  /** Opened from the words at the foot of the page: its field takes the focus at once. */
  focusFirst?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  // The words that switched modes are gone, so focus moves to the field that took their place.
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current || focusFirst) document.getElementById(typing ? "typed-name" : "paste")?.focus();
    mounted.current = true;
  }, [typing, focusFirst]);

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
    setError(null);
    onTyped(name);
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
      {error && (
        <div className="w-full">
          <ErrorBanner message={error} />
        </div>
      )}
    </form>
  );
}
