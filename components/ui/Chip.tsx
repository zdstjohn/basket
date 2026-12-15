"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./Button";

/**
 * A food, an allergen or a pick. With onRemove it carries a 44 px remove button (name it with removeLabel, "Remove {name}").
 * `disabled` turns the remove button off; `className` is added to the chip.
 */
type ChipProps = {
  children: ReactNode;
  disabled?: boolean;
  className?: string;
} & ({ onRemove?: undefined; removeLabel?: string } | { onRemove: () => void; removeLabel: string });

export function Chip({ children, onRemove, removeLabel, disabled, className }: ChipProps) {
  return (
    <span
      className={`inline-flex min-h-11 items-center rounded-pill bg-surface text-small font-semibold text-ink shadow-card ${onRemove ? "pl-3" : "px-3"}${className ? ` ${className}` : ""}`}
    >
      {children}
      {onRemove && <IconButton icon={X} size={18} label={removeLabel!} onClick={onRemove} disabled={disabled} />}
    </span>
  );
}
