"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Camera, X } from "lucide-react";
import { ApiFailure, messageFor, readCard } from "@/components/add-meal/api";
import { toBase64 } from "@/components/add-meal/FindMyDish";
import { Button, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TextField } from "@/components/ui/Field";
import { ErrorBanner, SkeletonLines } from "@/components/ui/states";
import { blankCard, MAX_FROM, MAX_PAGES, type CardRead, type PageProblem } from "@/lib/cards/card";
import { readyPage } from "@/lib/cards/pages";
import { createBrowserClient } from "@/lib/db/client";
import { listPeople } from "@/lib/db/queries/household";
import type { Household } from "@/lib/db/rows";
import { householdServings } from "@/lib/domain/portions";
import type { Person } from "@/lib/domain/types";
import { watchPeople } from "@/lib/people-watch";
import { subscribeHousehold } from "@/lib/realtime";
import { barBottom, ghostButton, textAction } from "@/lib/ui";
import { CheckCard } from "./CheckCard";
import type { Page } from "./LineCrop";

const WHY: Record<PageProblem, string> = {
  dark: "It’s too dark. Try near a window or under a light, without a shadow across it.",
  blurry: "It’s blurry. Hold the phone still, tap the writing to focus, and fill the screen with the card.",
  cut_off: "Part of it is cut off. Step back until the whole card or page is in view.",
  not_recipe: "There’s no recipe in this photo. Take one of the card or the cookbook page itself.",
};

type Phase =
  | { at: "photos" }
  | { at: "reading" }
  | { at: "retake"; pages: { page: number; problem: PageProblem }[] }
  | { at: "check"; read: CardRead; byHand: boolean };

/** Photograph a recipe card or a cookbook page: take the photos, have them read, check what was read, save it. */
export function PhotographScreen({ household, next }: { household: Household; /** The night it was started for, from Add a dinner. */ next: string | null }): ReactElement {
  const router = useRouter();
  const sb = useMemo(() => createBrowserClient(), []);
  const [pages, setPages] = useState<Page[]>([]);
  const [from, setFrom] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "photos" });
  const [adding, setAdding] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [peopleFailed, setPeopleFailed] = useState(false);
  const watch = useRef<{ retry: () => void } | null>(null);
  // Bumped when a read is left behind, so its late answer opens nothing.
  const token = useRef(0);

  // Nothing is saved before the household has loaded: the allergy check needs it.
  useEffect(() => {
    const w = watchPeople({
      load: () => listPeople(sb, household.id),
      subscribe: (onChange) => subscribeHousehold(household.id, ["people"], onChange),
      onPeople: setPeople,
      onFailed: setPeopleFailed,
    });
    watch.current = w;
    return () => {
      watch.current = null;
      w.stop();
    };
  }, [sb, household.id]);

  const urls = useRef(new Set<string>());
  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  async function add(files: FileList | null, replace: number | null = null) {
    const list = [...(files ?? [])].slice(0, replace === null ? MAX_PAGES - pages.length : 1);
    if (list.length === 0) return;
    setError(null);
    setAdding((n) => n + 1);
    try {
      // One at a time: four full-size photos decoded at once can close the app on an older phone.
      for (const f of list) {
        const page = await readyPage(f);
        urls.current.add(page.url);
        setPages((ps) => (replace === null ? [...ps, page].slice(0, MAX_PAGES) : ps.map((p, i) => (i === replace ? page : p))));
      }
      if (replace !== null) {
        setPhase((p) => {
          if (p.at !== "retake") return p;
          const left = p.pages.filter((x) => x.page !== replace);
          return left.length > 0 ? { at: "retake", pages: left } : { at: "photos" };
        });
      }
    } catch {
      setError("We couldn’t use that photo. Try another one.");
    } finally {
      setAdding((n) => n - 1);
    }
  }

  async function read() {
    const mine = ++token.current;
    setError(null);
    setPhase({ at: "reading" });
    window.scrollTo(0, 0);
    try {
      const images: string[] = [];
      for (const p of pages) images.push(await toBase64(p.blob));
      const result = await readCard(images);
      if (token.current !== mine) return;
      if (result.ok) setPhase({ at: "check", byHand: false, read: { ...result.read, from: from.trim() || result.read.from } });
      else setPhase({ at: "retake", pages: result.pages });
    } catch (e) {
      if (token.current !== mine) return;
      setPhase({ at: "photos" });
      const kind = e instanceof ApiFailure ? e.kind : null;
      setError(
        kind === "unreadable"
          ? "We couldn’t read a recipe in these photos. Try again in better light, or type it yourself."
          : kind === "cap"
            ? "This month’s recipe help is used up. You can still type it yourself, and the photos are kept with it."
            : messageFor(e),
      );
    }
    window.scrollTo(0, 0);
  }

  const typeIt = () => {
    token.current += 1;
    setError(null);
    setPhase({ at: "check", byHand: true, read: blankCard(people ? householdServings(people) : 4, from.trim() || null) });
    window.scrollTo(0, 0);
  };

  if (phase.at === "check") {
    return (
      <CheckCard
        household={household}
        read={phase.read}
        byHand={phase.byHand}
        pages={pages}
        people={people}
        peopleFailed={peopleFailed}
        onRetryPeople={() => watch.current?.retry()}
        onBack={() => setPhase({ at: "photos" })}
        onSaved={(id) => router.replace(`/favorites/recipe?meal=${id}${next ? `&${next}` : ""}`)}
      />
    );
  }

  if (phase.at === "retake") {
    const [first] = phase.pages;
    const shown = pages[first.page];
    const fine = pages.length - phase.pages.length;
    return (
      <section className="flex flex-1 flex-col">
        <ScreenHeader title={pages.length > 1 ? `We couldn’t read page ${first.page + 1}` : "We couldn’t read it"} stacked back={{ href: next ? `/week/add?${next}` : "/favorites", label: "Close" }} />
        <div className="bk-gutter flex flex-col gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob */}
          {shown && <img src={shown.url} alt={`Page ${first.page + 1} as you took it`} className="max-h-[36svh] w-full rounded-md bg-sunk object-contain" />}
          <p className="text-body text-ink">{WHY[first.problem]}</p>
          {fine > 0 && <p className="text-small text-ink-soft">{fine === 1 ? "The other page is fine" : `The other ${fine} pages are fine`}, so you don’t need to take {fine === 1 ? "it" : "them"} again.</p>}
          {error && <ErrorBanner message={error} />}
        </div>
        <div className={`${barBottom} mt-auto grid gap-2`}>
          <Button variant="ghost" onClick={typeIt}>
            Type it myself
          </Button>
          <PhotoInput main camera label={pages.length > 1 ? `Take page ${first.page + 1} again` : "Take it again"} busy={adding > 0} onFiles={(f) => void add(f, first.page)} />
        </div>
      </section>
    );
  }

  const reading = phase.at === "reading";
  const full = pages.length >= MAX_PAGES;
  return (
    <section className="flex flex-1 flex-col">
      <ScreenHeader title="Photograph the recipe" stacked back={{ href: next ? `/week/add?${next}` : "/favorites", label: "Close" }} />
      <div className="bk-gutter flex flex-col gap-4 pb-6">
        <p className="text-body text-ink-soft">A handwritten card or a cookbook page. Lay it flat in good light, with the whole page in view.</p>
        {pages.length > 0 && (
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {pages.map((p, i) => (
              <li key={p.url} data-testid="card-page">
                <div className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob */}
                  <img src={p.url} alt={`Page ${i + 1}`} className="aspect-[4/3] w-full rounded-md bg-sunk object-cover" />
                  {!reading && (
                    <IconButton
                      onPhoto
                      icon={X}
                      size={18}
                      label={`Remove page ${i + 1}`}
                      className="absolute top-1 right-1"
                      onClick={() => setPages((ps) => ps.filter((x) => x.url !== p.url))}
                    />
                  )}
                </div>
                <p className="mt-1 text-body font-semibold text-ink">Page {i + 1}</p>
              </li>
            ))}
          </ul>
        )}
        {reading ? (
          <div>
            <SkeletonLines lines={4} size="body" />
            <p role="status" className="mt-3 text-small text-ink-soft">
              Reading the recipe. Handwriting can take up to a minute.
            </p>
          </div>
        ) : (
          <>
            {!full && (
              <div className="grid grid-cols-2 gap-2">
                <PhotoInput camera label={pages.length === 0 ? "Take a photo" : "Take another"} busy={adding > 0} onFiles={(f) => void add(f)} />
                <PhotoInput multiple label="Choose photos" busy={adding > 0} onFiles={(f) => void add(f)} />
              </div>
            )}
            <p className="text-small text-ink-soft">
              {full ? `That’s all ${MAX_PAGES} photos a recipe can have.` : `Add the back, or the next page, if the recipe goes on. Up to ${MAX_PAGES} photos.`}
            </p>
            <TextField label="Who is it from? Optional" value={from} onChange={(e) => setFrom(e.target.value)} maxLength={MAX_FROM} autoComplete="off" placeholder="Grandma, or a cookbook’s name" />
            {error && (
              <div className="flex flex-col items-start gap-1">
                <div className="w-full">
                  <ErrorBanner message={error} />
                </div>
                {pages.length > 0 && (
                  <button type="button" className={textAction} onClick={typeIt}>
                    Type it myself
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div className={`${barBottom} mt-auto`}>
        {/* Said before they are sent: who sees them, and that a service reads them. */}
        <p className="mb-2 text-center text-small text-ink-soft">Only your household sees these photos. An AI service reads them once.</p>
        <Button variant="main" disabled={pages.length === 0 || adding > 0} busy={reading} busyLabel="Reading…" onClick={() => void read()}>
          Read the recipe
        </Button>
      </div>
    </section>
  );
}

/** A button that opens the phone's camera, or its photos. The file input is on top of the words' own label, so a reader hears one control. */
function PhotoInput({
  label,
  onFiles,
  camera = false,
  multiple = false,
  main = false,
  busy,
}: {
  label: string;
  onFiles: (files: FileList | null) => void;
  camera?: boolean;
  multiple?: boolean;
  main?: boolean;
  busy: boolean;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      {main ? (
        <Button variant="main" busy={busy} busyLabel="Adding…" onClick={() => input.current?.click()}>
          {label}
        </Button>
      ) : (
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className={`${ghostButton} px-2!`}>
          {camera && <Icon icon={Camera} size={18} />}
          {label}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        multiple={multiple}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid={camera ? "card-camera" : "card-photos"}
        onChange={(e) => {
          // The list empties with the field, so it is copied first.
          const copy = new DataTransfer();
          for (const f of e.target.files ?? []) copy.items.add(f);
          e.target.value = "";
          onFiles(copy.files);
        }}
      />
    </>
  );
}
