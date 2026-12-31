import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const realtime = { accessTokenValue: "signed-in" as string | null, setAuth: vi.fn(async () => {}) };
const channel = { on: vi.fn(), subscribe: vi.fn() };
channel.on.mockReturnValue(channel);
vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({ realtime, channel: () => channel, removeChannel: vi.fn() }) }));

import { subscribeHousehold } from "@/lib/realtime";

describe("subscribeHousehold on a returning phone", () => {
  let visible: () => void = () => {};
  let status: (s: string) => void = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
    channel.subscribe.mockImplementation((cb: (s: string) => void) => void (status = cb));
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener: (n: string, f: () => void) => void (n === "visibilitychange" && (visible = f)),
      removeEventListener: () => {},
    });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("ignores a visibilitychange within 2 s of the last refetch, and still refetches on connect", () => {
    const onChange = vi.fn();
    subscribeHousehold("h1", ["week_meals"], onChange);
    status("SUBSCRIBED");
    vi.advanceTimersByTime(1700);
    expect(onChange).toHaveBeenCalledTimes(1); // the refetch on connect stays, even when the database side never says it listens
    visible();
    vi.advanceTimersByTime(200);
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    visible();
    vi.advanceTimersByTime(200);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("refetches once, when the database side starts listening, which can be after SUBSCRIBED", () => {
    const onChange = vi.fn();
    channel.on.mockClear();
    subscribeHousehold("h1", ["week_meals"], onChange);
    const system = channel.on.mock.calls.find((c) => c[0] === "system")![2] as (m: object) => void;
    status("SUBSCRIBED");
    vi.advanceTimersByTime(200);
    system({ extension: "presence", status: "ok" });
    vi.advanceTimersByTime(200);
    expect(onChange).toHaveBeenCalledTimes(0);
    system({ extension: "postgres_changes", status: "ok" });
    vi.advanceTimersByTime(200);
    expect(onChange).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(onChange).toHaveBeenCalledTimes(1); // not a second time for the same connection
  });

  it("on a page just opened, joins only once the sign-in is read, and not at all if it was left first", async () => {
    realtime.accessTokenValue = null;
    let signedIn: () => void = () => {};
    realtime.setAuth.mockImplementation(() => new Promise<void>((r) => (signedIn = r)));
    channel.subscribe.mockClear();
    subscribeHousehold("h1", ["week_meals"], vi.fn());
    expect(channel.subscribe).not.toHaveBeenCalled();
    signedIn();
    await vi.advanceTimersByTimeAsync(0);
    expect(channel.subscribe).toHaveBeenCalledTimes(1);

    const stop = subscribeHousehold("h1", ["week_meals"], vi.fn());
    stop();
    signedIn();
    await vi.advanceTimersByTimeAsync(0);
    expect(channel.subscribe).toHaveBeenCalledTimes(1);
    realtime.accessTokenValue = "signed-in";
  });
});
