"use client";

import { useMemo, useState, type ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { TextAreaField } from "@/components/ui/Field";
import { ErrorBanner } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { createBrowserClient } from "@/lib/db/client";
import { setMealSteps } from "@/lib/db/queries/meals";
import { pasteCheck } from "@/lib/cook/paste";
import { saveCook, type CookSnapshot } from "@/lib/cook/store";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { cleanSteps, MAX_STEPS_CHARS } from "@/lib/domain/method";

const OFFLINE_LINE = "You’re offline. Your steps will keep here until you’re back.";
const CHANGED_LINE = "These steps were changed on the other phone. Here they are now.";

const sameSteps = (a: string[], b: string[]): boolean => a.length === b.length && a.every((s, i) => s === b[i]);

/** Paste or type the steps, one on each line. With steps to start from it is "Change the steps". */
export function AddStepsSheet({
  snap,
  was,
  onClose,
  onSaved,
}: {
  snap: CookSnapshot;
  /** What the screen showed: null or empty when the meal has no steps. */
  was: string[] | null;
  onClose: () => void;
  /** Called with the snapshot that now holds the saved steps. */
  onSaved: (next: CookSnapshot, changed: boolean) => void;
}): ReactElement {
  const mealId = snap.mealId;
  const key = `cook-steps:${mealId}`;
  const offline = useOffline();
  const sb = useMemo(() => createBrowserClient(), []);
  // What the box was opened against. After the other phone wins, it is what the meal has now.
  const [base, setBase] = useState<string[] | null>(was && was.length > 0 ? was : null);
  // "Change the steps" always opens on the saved steps. A draft lives only while the sheet is open (closing throws it
  // away), so the one left behind is a reload mid-edit, and only "Add the steps" picks it back up.
  const [text, setText] = useState(() => (was && was.length > 0 ? was.join("\n") : (loadDraft<string>(key) ?? "")));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  const check = pasteCheck(text);
  const title = base ? "Change the steps" : "Add the steps";

  const edit = (next: string) => {
    setText(next);
    setFailed(false);
    saveDraft(key, next);
  };

  // ✕, back or a swipe: the edit is not wanted. Saving closes through onClose directly, after its own clearDraft.
  const close = () => {
    clearDraft(key);
    onClose();
  };

  const save = async () => {
    if (!check.ok || saving || offline) return;
    setSaving(true);
    setFailed(false);
    try {
      const sent = cleanSteps(check.steps) ?? [];
      const now = await setMealSteps(sb, mealId, check.steps, base);
      const next: CookSnapshot = { ...snap, steps: now, needsFacts: false };
      saveCook(next);
      clearDraft(key);
      if (sameSteps(sent, now)) {
        onSaved(next, true);
        onClose();
        return;
      }
      // The other phone saved first: show what is there now, and keep the sheet open.
      setBase(now);
      setText(now.join("\n"));
      setChanged(true);
      onSaved(next, false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet label={title} title={title} onClose={close}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <p className="text-body text-ink">Paste or type them, one step on each line. Only your household sees them.</p>
        {changed && (
          <p role="status" className="rounded-md border border-line bg-surface p-3 text-body text-ink">
            {CHANGED_LINE}
          </p>
        )}
        <TextAreaField label="Steps" value={text} maxLength={MAX_STEPS_CHARS} rows={8} onChange={(e) => edit(e.target.value)} />
        <div aria-live="polite" className="flex flex-col gap-1">
          <p className="text-small text-ink-soft">{offline ? OFFLINE_LINE : check.line}</p>
          {check.warning && <p className="text-small text-ink">{check.warning}</p>}
        </div>
        {failed && <ErrorBanner message="That didn’t save. Try again." />}
        <Button variant="main" disabled={!check.ok || saving || offline} busy={saving} busyLabel="Saving…" onClick={() => void save()}>
          Save steps
        </Button>
      </div>
    </Sheet>
  );
}

