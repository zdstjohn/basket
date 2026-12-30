"use client";

import { useMemo, useState } from "react";
import type { ListItem } from "@/lib/domain/list";
import { formatQuantity, shownNeed } from "@/lib/domain/units";

/** The route takes at most 40 characters of amount words per row. */
const MAX_TEXT = 40;

const ABOVE = "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order. Instacart’s prices and fees are its own. Instacart prices often run higher than in the store.";
const AFTER = "Opened Instacart. Pick Safeway there, then check your cart before you pay.";

/** The row's amount words: every part, joined with " + ", or the main amount when that would be too long. */
function amountText(item: ListItem): string {
  const all = item.parts.map((p) => formatQuantity(shownNeed(p))).join(" + ");
  return (all.length <= MAX_TEXT ? all : formatQuantity(shownNeed(item.qty))).slice(0, MAX_TEXT);
}

/**
 * Instacart's dark "Shop on Instacart" button, for the Safeway tab. It posts the rows still to get (food name and
 * amount only) to the route in a new tab; the family picks Safeway, checks the cart and pays in Instacart.
 */
export function InstacartSend({ items, checked, week = null }: { items: ListItem[]; checked: ReadonlySet<string>; week?: string | null }) {
  const [opened, setOpened] = useState(false);
  const rows = useMemo(
    () =>
      items
        .filter((i) => !checked.has(i.key) && !i.haveIt && !i.alwaysHave)
        .map((i) => ({ canonical: i.canonical, text: amountText(i), qty: i.qty })),
    [items, checked],
  );

  return (
    <form
      method="post"
      action="/api/instacart/list"
      target="_blank"
      rel="noopener"
      onSubmit={() => setOpened(true)}
      className="flex flex-col items-start gap-2 wide:row-span-2"
    >
      <p role="status" className="text-small text-ink-soft">
        {opened ? AFTER : ABOVE}
      </p>
      <input type="hidden" name="items" value={JSON.stringify(rows)} />
      {/* The way back is to the same week's list. */}
      {week && <input type="hidden" name="week" value={week} />}
      <button
        type="submit"
        disabled={rows.length === 0}
        className="inline-flex items-center gap-2 py-4 h-[var(--bk-instacart-h)] px-[var(--bk-instacart-px)] rounded-instacart bg-instacart-kale text-instacart-cashew text-body font-semibold disabled:opacity-60"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- Instacart's logo, served as-is at 22 px */}
        <img src="/instacart/logo.svg" width={22} height={22} alt="" />
        Shop on Instacart
      </button>
    </form>
  );
}
