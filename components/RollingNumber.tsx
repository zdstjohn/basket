"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "@/lib/motion/motion";
import { rollDigits, type RollDigit } from "@/lib/motion/roll";

type Shown = { value: string; digits: RollDigit[] | null; go: boolean; fade: boolean };

const plain = (value: string): RollDigit[] => value.split("").map((char) => ({ char, from: null, delayMs: 0 }));

/**
 * An amount whose digits roll when it changes. Screen readers hear the value once (the live span);
 * the rolling characters are aria-hidden. Under reduced motion the row crossfades over 120 ms.
 */
export function RollingNumber({ value, direction, testId, from }: {
  value: string;
  direction: "up" | "down";
  testId?: string;
  /** What stood here a moment ago, on the page this one took over from: the digits roll from it. */
  from?: string | null;
}) {
  const [shown, setShown] = useState<Shown>({ value: from ?? value, digits: null, go: false, fade: false });
  if (shown.value !== value) {
    if (prefersReducedMotion()) setShown({ value, digits: null, go: true, fade: true });
    else setShown({ value, digits: rollDigits(shown.value, value), go: false, fade: false });
  }

  useEffect(() => {
    if (shown.go || !shown.digits) return;
    let b = 0;
    const a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setShown((s) => (s.value === shown.value ? { ...s, go: true } : s)));
    });
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
    };
  }, [shown.go, shown.digits, shown.value]);

  const up = direction === "up";
  const digits = shown.digits ?? plain(shown.value);
  return (
    <span className="inline-flex">
      <span className="sr-only" aria-live="polite" data-testid={testId}>
        {value}
      </span>
      <span
        aria-hidden="true"
        className={`inline-flex whitespace-nowrap ${shown.fade ? "bk-fade-in" : ""}`}
        style={shown.fade ? { animationDuration: "var(--bk-dur-fast)" } : undefined}
        key={shown.fade ? shown.value : "row"}
      >
        {digits.map((d, i) =>
          d.from === null ? (
            <span key={i}>{d.char}</span>
          ) : (
            <span key={`${shown.value}:${i}`} className="bk-roll">
              {/* The new digit is in its place from the start and sets the width; the old one is laid over it and rolls off. */}
              <span style={{ transform: shown.go ? "translateY(0)" : `translateY(${up ? "100%" : "-100%"})`, transitionDelay: `${d.delayMs}ms` }}>{d.char}</span>
              <span className="absolute inset-x-0 top-0" style={{ transform: shown.go ? `translateY(${up ? "-100%" : "100%"})` : "translateY(0)", transitionDelay: `${d.delayMs}ms` }}>
                {d.from}
              </span>
            </span>
          ),
        )}
      </span>
    </span>
  );
}
