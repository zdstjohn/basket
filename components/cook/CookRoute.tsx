"use client";

import { useMemo, useSyncExternalStore, type ReactElement } from "react";
import { readTogetherParams } from "@/lib/cook/together-store";
import { CookScreen } from "./CookScreen";
import { TogetherScreen } from "./together/TogetherScreen";

/** A dinner with sides opens on its timeline; one recipe opens as it always has. */
export function CookRoute({ household }: { household: { id: string; time_zone: string } }): ReactElement {
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => null,
  );
  const together = useMemo(() => (search === null ? null : readTogetherParams(search)), [search]);
  return together ? <TogetherScreen household={household} params={together} /> : <CookScreen household={household} />;
}
