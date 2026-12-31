"use client";

import type { ReactElement } from "react";
import { AlwaysHaveSection } from "@/components/household/AlwaysHaveSection";
import { StaplesSection } from "@/components/household/StaplesSection";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import type { Household } from "@/lib/db/rows";

/** What goes on every shopping list, and what never does. */
export function GroceriesScreen({ household }: { household: Household }): ReactElement {
  return (
    <div className="flex flex-col">
      <ScreenHeader stacked title="Groceries" back={{ href: "/household", label: "Back to Household" }} />
      <div className="bk-gutter flex flex-col gap-8 pt-2 pb-8 wide:grid wide:grid-cols-2 wide:items-start wide:gap-12">
        <StaplesSection household={household} />
        <AlwaysHaveSection household={household} />
      </div>
    </div>
  );
}
