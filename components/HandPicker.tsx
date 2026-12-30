"use client";

import { useId, useSyncExternalStore } from "react";
import { RadioRows } from "@/components/ui/RadioRows";
import { chooseHand, readHand, watchHand, type Hand } from "@/lib/hand";

const OPTIONS: { value: Hand; label: string; detail: string }[] = [
  { value: "right", label: "Right-handed", detail: "Back on the right, Save on the left" },
  { value: "left", label: "Left-handed", detail: "Back on the left, Save on the right" },
];

const useHand = (): Hand => useSyncExternalStore(watchHand, readHand, () => "right" as Hand);

/** The hand in use, in words. */
export function useHandWords(): string {
  const hand = useHand();
  return OPTIONS.find((o) => o.value === hand)!.label;
}

/** Which side a dinner's Back and Save buttons are on. Saved on this device only. */
export function HandPicker() {
  const name = useId();
  return <RadioRows label="Left or right handed" name={name} options={OPTIONS} value={useHand()} onChange={chooseHand} />;
}
