"use client";

import { Clock } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Switch } from "@/components/ui/Switch";
import type { Day } from "@/lib/domain/weeks";
import { dayName } from "@/lib/week/format";

/** Above the add-a-meal tabs on a busy night: quick dinners first, with a switch to show every dinner. */
export function BusyBanner({ day, on, onChange }: { day: Day; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div data-testid="busy-banner" className="mt-2 flex items-center gap-3 rounded-md bg-sunk py-1 pl-3 pr-1">
      <Icon icon={Clock} size={18} className="shrink-0 text-ink-soft" />
      <div className="min-w-0 flex-1">
        <p className="text-small font-semibold text-ink">{dayName(day)} is a quick night</p>
        <p aria-live="polite" className="text-small text-ink-soft">
          {on ? "Showing quick dinners only." : "Showing every dinner."}
        </p>
      </div>
      <Switch checked={on} onChange={onChange} label="Quick dinners only" />
    </div>
  );
}
