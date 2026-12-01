"use client";

import { CalendarPlus } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { entryLine } from "@/lib/domain/plan-words";

/** The way into Plan my week, at the top of the dinners. The parent shows it only while a night from today on is open. */
export function PlanEntry({ open }: { open: number }) {
  return (
    <div className="mb-3 flex flex-col gap-1">
      <ButtonLink variant="ghost" href="/week/plan" className="w-full" data-testid="plan-week">
        <Icon icon={CalendarPlus} size={18} />
        Plan my week
      </ButtonLink>
      <p className="text-center text-small text-ink-soft">{entryLine(open)}</p>
    </div>
  );
}
