"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure, seeFridge } from "@/components/add-meal/api";
import type { UseUp } from "@/components/use-up/useUseUp";
import { MAX_IMAGE_BYTES } from "@/lib/photos/image-type";
import { resizeForUpload, toBase64 } from "@/lib/photos/upload";
import { addSeen, mergeSeen, renameSeen, type FridgeFoods, type SeenFood } from "@/lib/plan/fridge";
import { FRIDGE_COPY, FRIDGE_FAILURE } from "@/lib/plan/fridge-words";
import { foodKey } from "@/lib/use-up/match";
import { USE_UP_COPY } from "@/lib/use-up/words";

/** Bigger than a dish's photo: a fridge is full of small things and labels. */
const PHOTO_EDGE = 1568;
const SMALLER_EDGE = 1024;

const NOTHING: FridgeFoods = { foods: [], unsure: [] };

export type FridgePhase =
  | { is: "looking" }
  | { is: "check" }
  /** old: food was seen, all of it on the week's list already. */
  | { is: "none"; old: boolean }
  | { is: "failed"; say: string; canRetry: boolean };

export interface Fridge {
  /** The photo on screen (a link to it on this phone), or null when none is being checked. */
  url: string | null;
  phase: FridgePhase;
  foods: SeenFood[];
  unsure: SeenFood[];
  say: string | null;
  saving: boolean;
  /** A photo was used on this visit. */
  used: boolean;
  look: (file: File) => void;
  rename: (food: string, to: string) => void;
  remove: (food: string) => void;
  add: (names: string[]) => void;
  /** An unsure food answered: the food it is, or null for none of them. */
  answer: (asked: string, food: string | null) => void;
  /** Saves the checked foods to the week. True when every one is saved. */
  save: () => Promise<boolean>;
  /** Drops the photo and what was read from it. */
  drop: () => void;
}

/** The photo as it is sent: shrunk on the phone, and again should it still be too heavy. */
async function shrink(file: File): Promise<Blob> {
  const blob = await resizeForUpload(file, PHOTO_EDGE);
  return blob.size <= MAX_IMAGE_BYTES ? blob : resizeForUpload(file, SMALLER_EDGE);
}

/** One or more photos of the fridge, and the foods read from them. Nothing is saved to the week before `save`. */
export function useFridge(u: UseUp): Fridge {
  const [url, setUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<FridgePhase>({ is: "looking" });
  const [held, setHeld] = useState<FridgeFoods>(NOTHING);
  const [say, setSay] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [used, setUsed] = useState(false);

  // Only the newest photo's answer counts; a cancelled one is dropped when it comes.
  const no = useRef(0);
  const latest = useRef({ held, saved: u.foods });
  useEffect(() => {
    latest.current = { held, saved: u.foods };
  });
  const link = useRef<string | null>(null);
  const show = useCallback((next: string | null) => {
    if (link.current) URL.revokeObjectURL(link.current);
    link.current = next;
    setUrl(next);
  }, []);
  useEffect(
    () => () => {
      no.current++;
      if (link.current) URL.revokeObjectURL(link.current);
      link.current = null;
    },
    [],
  );

  const read = async (file: File) => {
    const mine = ++no.current;
    show(URL.createObjectURL(file));
    setSay(null);
    setPhase({ is: "looking" });
    // With foods from an earlier photo still to check, a photo that gives nothing only says so.
    const stay = (line: string): boolean => {
      const { foods, unsure } = latest.current.held;
      if (foods.length + unsure.length === 0) return false;
      setSay(line);
      setPhase({ is: "check" });
      return true;
    };
    let image: string;
    try {
      image = await toBase64(await shrink(file));
    } catch {
      if (mine === no.current && !stay(FRIDGE_COPY.badPhoto)) setPhase({ is: "failed", say: FRIDGE_COPY.badPhoto, canRetry: true });
      return;
    }
    if (mine !== no.current) return;
    try {
      const seen = await seeFridge(image);
      if (mine !== no.current) return;
      const { held: before, saved } = latest.current;
      const after = mergeSeen(before, seen, saved);
      const more = after.foods.length + after.unsure.length > before.foods.length + before.unsure.length;
      if (!more && stay(FRIDGE_COPY.nothingMore)) return;
      if (!more) {
        setPhase({ is: "none", old: seen.foods.length + seen.unsure.length > 0 });
        return;
      }
      setHeld(after);
      setPhase({ is: "check" });
    } catch (e) {
      if (mine !== no.current) return;
      const kind = e instanceof ApiFailure ? e.kind : "other";
      if (!stay(FRIDGE_FAILURE[kind])) setPhase({ is: "failed", say: FRIDGE_FAILURE[kind], canRetry: kind !== "cap" });
    }
  };

  const setFoods = (to: (list: SeenFood[]) => SeenFood[]) => {
    setSay(null);
    setHeld((h) => ({ ...h, foods: to(h.foods) }));
  };

  const drop = useCallback(() => {
    no.current++;
    show(null);
    setHeld(NOTHING);
    setSay(null);
  }, [show]);

  const busy = useRef(false);
  const save = async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setSaving(true);
    setSay(null);
    try {
      for (const { food } of held.foods) {
        const r = await u.add(food);
        if (r !== null && r !== USE_UP_COPY.repeat) {
          // What was saved is on the week; the rest stays here to try again.
          setSay(r);
          return false;
        }
        setHeld((h) => ({ ...h, foods: h.foods.filter((s) => foodKey(s.food) !== foodKey(food)) }));
      }
      setUsed(true);
      return true;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return {
    url, phase, foods: held.foods, unsure: held.unsure, say, saving, used,
    look: (file) => void read(file),
    rename: (food, to) => setFoods((l) => renameSeen(l, food, to)),
    remove: (food) => setFoods((l) => l.filter((s) => s.food !== food)),
    add: (names) => setFoods((l) => addSeen(l, names)),
    answer: (asked, food) => {
      setSay(null);
      setHeld((h) => ({
        foods: food === null ? h.foods : addSeen(h.foods, [food]),
        unsure: h.unsure.filter((s) => s.food !== asked),
      }));
    },
    save,
    drop,
  };
}
