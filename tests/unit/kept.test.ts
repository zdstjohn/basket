import { describe, expect, it, vi } from "vitest";
import { watchWrites, writesSoFar } from "@/lib/db/writes";
import { kept } from "@/lib/kept";

const ok = vi.fn(async () => new Response("{}"));
const send = watchWrites(ok as unknown as typeof fetch);
const url = (table: string) => `https://x.supabase.co/rest/v1/${table}?id=eq.1`;

describe("what a screen last showed", () => {
  it("is shown again only to the same household, and only while this phone has changed nothing it shows", async () => {
    const k = kept<string>();
    k.set("h1", "week", writesSoFar());
    expect(k.get("h1")).toBe("week");
    expect(k.get("h2")).toBeNull();
    await send(url("week_meals"));
    await send(url("list_checks"), { method: "POST" });
    expect(k.get("h1")).toBe("week");
    await send(url("week_meals"), { method: "POST" });
    expect(k.get("h1")).toBeNull();
  });

  it("is not trusted when a change was made while it was being read", async () => {
    const k = kept<string>();
    const before = writesSoFar();
    await send(new Request(url("meals"), { method: "PATCH" }));
    k.set("h1", "read before the change", before);
    expect(k.get("h1")).toBeNull();
  });
});
