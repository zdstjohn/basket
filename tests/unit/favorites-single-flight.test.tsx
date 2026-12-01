// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household } from "@/lib/db/rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listFavorites = vi.fn();
let onChange: () => void = () => {};

vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/db/queries/household", () => ({ listPeople: async () => [] }));
vi.mock("@/lib/db/queries/list", () => ({ listItemStores: async () => new Map(), listPrices: async () => [] }));
vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: async () => [], listDinnerDates: async () => [] }));
vi.mock("@/lib/db/queries/meals", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/meals")>()),
  listFavorites: (...a: unknown[]) => listFavorites(...a),
  mealPhotoSrcs: async () => ({}),
}));
vi.mock("@/lib/photos/ensure-previews", () => ({ ensurePreviews: () => {} }));
vi.mock("@/lib/list/facts-client", () => ({ fillFacts: async () => 0, mealsNeedingFacts: () => [], useFactsFetching: () => false }));
vi.mock("@/lib/realtime", () => ({
  subscribeHousehold: (_id: string, _tables: string[], cb: () => void) => {
    onChange = cb;
    return () => {};
  },
}));

import { FavoritesBrowser } from "@/components/FavoritesBrowser";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  listFavorites.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const household = { id: "h1", slots: ["dinner"], time_zone: "America/Los_Angeles", category_store: {} } as unknown as Household;

describe("FavoritesBrowser: one load at a time", () => {
  it("a burst of realtime changes while a load is out makes one more load, not one each", async () => {
    let release!: () => void;
    listFavorites.mockImplementationOnce(() => new Promise((r) => (release = () => r([])))).mockResolvedValue([]);
    await act(async () => {
      root.render(<FavoritesBrowser household={household} showChips={false} addLabel={() => "Add"} onAdd={() => {}} />);
    });
    expect(listFavorites).toHaveBeenCalledTimes(1);

    // The backfill's writes (or anyone's) arrive while the first read is still out.
    for (let i = 0; i < 6; i++) onChange();
    await act(async () => {});
    expect(listFavorites).toHaveBeenCalledTimes(1);

    await act(async () => release());
    await act(async () => {});
    expect(listFavorites).toHaveBeenCalledTimes(2);
  });
});
