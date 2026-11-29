"use client";

import { useId, useLayoutEffect, useRef, type InputHTMLAttributes, type RefObject, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { curly } from "@/lib/text/typography";
import { textInput } from "@/lib/ui";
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
 * On a slow phone the page shows before its scripts run, and a person can type into a field React has not taken over
 * yet. Hydration leaves that text in the field but React's state is still empty, so the next render would wipe it and
 * anything that reads the state (a disabled Search, a sign-in) would not see it. On mount, a controlled field that React
 * thinks is empty but that holds text passes the text to its own onChange as a real input event.
 */
function useKeepEarlyTyping(ref: RefObject<HTMLInputElement | HTMLTextAreaElement | null>, value: unknown): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || value !== "" || el.value === "") return;
    const typed = el.value;
    const setOnPage = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
    if (!setOnPage) return;
    // React remembers the last value it saw; tell it "" through the element, put the text back past it, then announce it.
    el.value = "";
    setOnPage.call(el, typed);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    // Once, for the text typed before this field was hydrated; later typing goes through onChange as usual.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
  id,
  ...inputProps
}: Shared & { icon?: LucideIcon } & Omit<InputHTMLAttributes<HTMLInputElement>, "className">) {
  const auto = useId();
  const fid = id ?? auto;
  const ref = useRef<HTMLInputElement>(null);
  useKeepEarlyTyping(ref, inputProps.value);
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
          className={`${BOX} ${icon ? "pl-12" : ""}`}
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
  useKeepEarlyTyping(ref, areaProps.value);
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
