"use client";

import { useId, useRef } from "react";
import { Plus, X } from "lucide-react";
import { displayName } from "@/components/ListRow";
import { IconButton } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { formatMoney } from "@/lib/domain/money-input";
import type { KrogerStore } from "@/lib/kroger/banner";
import type { AddIdea, PricedIdea } from "@/lib/list/added";
import { storeLabel } from "@/lib/list/prices";

/** The box that puts anything on the list, and what it might be while someone types. */
export function AddItem({
  text,
  onText,
  ideas,
  kroger,
  busy,
  onAddTyped,
  onAddIdea,
}: {
  text: string;
  onText: (text: string) => void;
  ideas: PricedIdea[];
  kroger: KrogerStore;
  busy: boolean;
  onAddTyped: () => void;
  onAddIdea: (idea: AddIdea) => void;
}) {
  const listId = useId();
  const form = useRef<HTMLFormElement>(null);
  const typed = text.trim();
  const refocus = () => form.current?.querySelector("input")?.focus();
  const row = "flex min-h-14 w-full items-center justify-between gap-3 border-b border-line py-2 text-left bk-press";
  return (
    <div className="flex flex-col">
      <form
        ref={form}
        role="search"
        aria-label="Add to your list"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed && !busy) onAddTyped();
        }}
      >
        <TextField
          label="Add something to your list"
          hideLabel
          icon={Plus}
          placeholder="Add milk, foil, anything"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={80}
          value={text}
          aria-controls={typed ? listId : undefined}
          onChange={(e) => onText(e.target.value)}
        />
        {text !== "" && (
          <span className="absolute inset-y-0 right-1 flex items-center">
            <IconButton
              icon={X}
              label="Clear"
              onClick={() => {
                onText("");
                refocus();
              }}
            />
          </span>
        )}
      </form>
      {typed && (
        <ul id={listId} aria-label="Things to add" className="pt-1">
          {ideas.map((i) => (
            <li key={i.canonical}>
              <button type="button" disabled={busy} className={row} onClick={() => { onAddIdea(i); refocus(); }}>
                <span className="min-w-0">
                  <span className="block text-item text-ink">{displayName(i.canonical)}</span>
                  <span className="bk-price block text-small text-ink-soft">
                    {storeLabel(i.store, kroger)}
                    {i.cents !== null && `, ${formatMoney(i.cents)}`}
                  </span>
                </span>
                <Icon icon={Plus} className="shrink-0 text-ink" />
              </button>
            </li>
          ))}
          {!ideas.some((i) => i.canonical === typed.toLowerCase()) && (
            <li>
              <button type="button" disabled={busy} className={row} onClick={() => { onAddTyped(); refocus(); }}>
                <span className="min-w-0 break-words text-item text-ink">Add “{typed}”</span>
                <Icon icon={Plus} className="shrink-0 text-ink" />
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
