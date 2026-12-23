"use client";

import { useId, useLayoutEffect, useRef, type InputHTMLAttributes, type RefObject, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { earlyTyping, GENERATED_ID } from "@/lib/early-typing";
import { curly } from "@/lib/text/typography";
import { searchInput, textInput } from "@/lib/ui";
import { Icon } from "./Icon";

type Shared = {
  label: string;
  error?: string;
  /** Hides the label from sight; readers still get it. */
  hideLabel?: boolean;
  className?: string;
};

function Frame({
  id,
  label,
  hideLabel,
  error,
  className,
  children,
}: Shared & { id: string; children: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : "mb-1 block text-small text-ink-soft"}>
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-small text-error">
          {curly(error)}
        </p>
      )}
    </div>
  );
}

const BOX = `${textInput} placeholder:text-ink-soft`;

/**
 * Keeps what a person typed when React missed it (see lib/early-typing.ts): on mount, text typed before the field was
 * hydrated goes to the field's own onChange as a real input event; and one tick after each input, if React's value is
 * still empty though the person typed, the text is passed on again. Only for controlled fields; a field that turns
 * the text into something else (a formatter) is left alone, as React did see the text there.
 * The field's onChange must be idempotent: the same text may reach it twice (once as typed, once passed on again).
 */
function useKeepTyping(ref: RefObject<HTMLInputElement | HTMLTextAreaElement | null>, value: unknown): void {
  const valueRef = useRef(value);
  // The last text typed, and whether React has rendered with it since.
  const typedRef = useRef<{ text: string; seen: boolean } | null>(null);
  useLayoutEffect(() => {
    valueRef.current = value;
    if (typedRef.current && value === typedRef.current.text) typedRef.current.seen = true;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || valueRef.current === undefined) return;
    const early = earlyTyping();
    early?.live.add(el);
    let own = false;
    // React remembers the last value it saw: tell it "" through the element, put the text back past it, then announce it.
    const pass = (text: string) => {
      const setOnPage = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
      if (!setOnPage || !el.isConnected) return;
      own = true;
      try {
        el.value = "";
        setOnPage.call(el, text);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      } finally {
        own = false;
      }
    };
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const check = (text: string) => {
      typedRef.current = { text, seen: valueRef.current === text };
      const t = setTimeout(() => {
        timers.delete(t);
        const typed = typedRef.current;
        // Missed: React never rendered the text and still holds "", and the field shows the text or was put back to "".
        if (!typed || typed.text !== text || typed.seen || valueRef.current !== "" || (el.value !== text && el.value !== "")) return;
        pass(text);
      }, 0);
      timers.add(t);
    };

    const before = early?.byEl.get(el) ?? (el.id ? early?.byId[el.id] : undefined) ?? el.value;
    if (el.id && early && !GENERATED_ID.test(el.id)) delete early.byId[el.id];
    if (before && valueRef.current === "") {
      pass(before);
      check(before);
    }
    const onInput = () => {
      if (!own && el.value !== "") check(el.value);
    };
    el.addEventListener("input", onInput);
    return () => {
      el.removeEventListener("input", onInput);
      timers.forEach(clearTimeout);
    };
  }, [ref]);
}

/** The caller's own aria-describedby plus the error's id; aria-invalid stays whatever the caller set unless there is an error. */
function aria(fid: string, error: string | undefined, props: { "aria-describedby"?: string; "aria-invalid"?: boolean | "true" | "false" | "grammar" | "spelling" }) {
  const ids = [props["aria-describedby"], error ? `${fid}-error` : undefined].filter(Boolean).join(" ");
  return {
    "aria-describedby": ids || undefined,
    "aria-invalid": error ? true : props["aria-invalid"],
  };
}

export function TextField({
  label,
  error,
  hideLabel,
  className,
  icon,
  lead = false,
  id,
  ...inputProps
}: Shared & { icon?: LucideIcon; /** The box that leads its screen: taller, with an ink edge. */ lead?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  const auto = useId();
  const fid = id ?? auto;
  const ref = useRef<HTMLInputElement>(null);
  useKeepTyping(ref, inputProps.value);
  return (
    <Frame id={fid} label={label} hideLabel={hideLabel} error={error} className={className}>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-soft">
            <Icon icon={icon} size={18} />
          </span>
        )}
        <input
          ref={ref}
          id={fid}
          className={lead ? `${searchInput} placeholder:text-ink-soft` : `${BOX} ${icon ? "pl-12" : ""}`}
          {...inputProps}
          {...aria(fid, error, inputProps)}
        />
      </div>
    </Frame>
  );
}

export function TextAreaField({
  label,
  error,
  hideLabel,
  className,
  id,
  ...areaProps
}: Shared & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className">) {
  const auto = useId();
  const fid = id ?? auto;
  const ref = useRef<HTMLTextAreaElement>(null);
  useKeepTyping(ref, areaProps.value);
  return (
    <Frame id={fid} label={label} hideLabel={hideLabel} error={error} className={className}>
      <textarea
        ref={ref}
        id={fid}
        className={`${BOX.replace("min-h-11 ", "")} min-h-24 py-2`}
        {...areaProps}
        {...aria(fid, error, areaProps)}
      />
    </Frame>
  );
}

export function SelectField({
  label,
  error,
  hideLabel,
  className,
  id,
  children,
  ...selectProps
}: Shared & Omit<SelectHTMLAttributes<HTMLSelectElement>, "className">) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Frame id={fid} label={label} hideLabel={hideLabel} error={error} className={className}>
      <div className="relative">
        <select
          id={fid}
          className={`${BOX} appearance-none pr-12`}
          {...selectProps}
          {...aria(fid, error, selectProps)}
        >
          {children}
        </select>
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-soft">
          <Icon icon={ChevronDown} size={18} />
        </span>
      </div>
    </Frame>
  );
}
