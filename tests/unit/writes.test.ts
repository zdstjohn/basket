import { describe, expect, it, vi } from "vitest";
import { onHouseholdWrite, watchWrites, writesSoFar } from "@/lib/db/writes";

const send = (path: string, method: string, body?: unknown) =>
  watchWrites(vi.fn(async () => new Response(null, { status: 204 })))(`http://db.test/rest/v1/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });

describe("what counts as a change on this phone", () => {
  it("counts a changed dinner, and nothing for a read", async () => {
    const was = writesSoFar();
    await send("meals?id=eq.1", "GET");
    expect(writesSoFar()).toBe(was);
    await send("meals?id=eq.1", "PATCH", { name: "Soup" });
    expect(writesSoFar()).toBe(was + 2);
  });

  it("does not count a photo's measured size, but does when anything else is written with it", async () => {
    const was = writesSoFar();
    await send("meals?id=eq.1", "PATCH", { photo_width: 400 });
    expect(writesSoFar()).toBe(was);
    await send("meals?id=eq.1", "PATCH", { photo_width: 400, photo_url: "x" });
    expect(writesSoFar()).toBe(was + 2);
  });

  it("tells who listens about the household and its people only, once answered, until they stop", async () => {
    const heard = vi.fn();
    const stop = onHouseholdWrite(heard);
    await send("meals?id=eq.1", "PATCH", { name: "Soup" });
    expect(heard).not.toHaveBeenCalled();
    await send("households?id=eq.1", "PATCH", { budget_cents: 1 });
    await send("people?id=eq.1", "DELETE");
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    await send("people?id=eq.1", "DELETE");
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
