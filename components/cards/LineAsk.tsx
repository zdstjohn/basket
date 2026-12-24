"use client";

import type { ReactElement } from "react";
import { TextAreaField, TextField } from "@/components/ui/Field";
import type { Answer, CardItem } from "@/lib/cards/card";
import { textAction } from "@/lib/ui";
import { LineCrop, type Page } from "./LineCrop";

/** One line the reader was not sure of: the handwriting, the question, and a way to answer it. */
export function LineAsk({ item, page, answer, onAnswer }: { item: CardItem; page: Page | undefined; answer: Answer | undefined; onAnswer: (a: Answer | undefined) => void }): ReactElement | null {
  const ask = item.ask;
  if (!ask) return null;
  const step = item.part === "step";
  if (answer?.kind === "skip" || answer?.kind === "as_read") {
    return (
      <li className="flex items-center justify-between gap-3 rounded-md bg-surface px-3 py-1">
        <span className={`min-w-0 break-words text-body ${answer.kind === "skip" ? "text-ink-soft" : "text-ink"}`}>
          {answer.kind === "skip" ? `Left out: ${item.text || "a line we couldn’t read"}` : item.text}
        </span>
        <button type="button" className={`${textAction} shrink-0`} onClick={() => onAnswer(undefined)}>
          Undo
        </button>
      </li>
    );
  }
  const typed = answer?.kind === "words" ? answer.text : item.text;
  const words = { label: ask.question, value: typed, maxLength: step ? 1000 : 200, autoComplete: "off" };
  return (
    <li data-testid="line-ask" className="flex flex-col gap-2 rounded-md bg-surface p-3">
      {page && item.box ? <LineCrop page={page} box={item.box} /> : <p className="break-words text-body text-ink">{item.text ? `It reads: ${item.text}` : "A line we couldn’t read"}</p>}
      {ask.kind === "pick" ? (
        <>
          <p className="text-body font-semibold text-ink">{ask.question}</p>
          <div role="radiogroup" aria-label={ask.question} className="flex flex-wrap gap-2">
            {ask.choices.map((c, i) => {
              const on = answer?.kind === "pick" && answer.choice === i;
              return (
                // Two plain buttons to look at, real radios underneath, so arrow keys and readers work as they do anywhere.
                <label
                  key={c.label}
                  className={`relative inline-flex min-h-[46px] flex-1 items-center justify-center rounded-pill px-3 py-2 text-center text-body font-semibold bk-press has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent ${
                    on ? "bg-accent text-on-accent" : "text-ink ring-[1.5px] ring-inset ring-ink"
                  }`}
                >
                  <input
                    type="radio"
                    name={`ask-${item.id}`}
                    checked={on}
                    onChange={() => onAnswer({ kind: "pick", choice: i })}
                    className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
                  />
                  {c.label}
                </label>
              );
            })}
          </div>
        </>
      ) : (
        <>
          {step ? (
            <TextAreaField {...words} rows={3} onChange={(e) => onAnswer({ kind: "words", text: e.target.value })} />
          ) : (
            <TextField {...words} onChange={(e) => onAnswer({ kind: "words", text: e.target.value })} />
          )}
          <div className="flex flex-wrap gap-x-4">
            {item.text !== "" && typed.trim() === item.text && (
              <button type="button" className={textAction} onClick={() => onAnswer({ kind: "as_read" })}>
                It’s right as it is
              </button>
            )}
            <button type="button" className={textAction} onClick={() => onAnswer({ kind: "skip" })}>
              {step ? "Not a step" : "Not an ingredient"}
            </button>
          </div>
        </>
      )}
    </li>
  );
}
