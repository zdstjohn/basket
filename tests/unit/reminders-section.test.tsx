// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readPushEnv = vi.fn();
const turnOn = vi.fn();
const turnOff = vi.fn();
const getPrefs = vi.fn();
const savePrefs = vi.fn();
const updateHousehold = vi.fn();
const offline = { value: false };

vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/push/client", async (orig) => ({
  ...(await orig<typeof import("@/lib/push/client")>()),
  readPushEnv: (...a: unknown[]) => readPushEnv(...a),
  turnOn: (...a: unknown[]) => turnOn(...a),
  turnOff: (...a: unknown[]) => turnOff(...a),
}));
vi.mock("@/lib/db/queries/reminders", async (orig) => ({
  ...(await orig<typeof import("@/lib/db/queries/reminders")>()),
  getPrefs: (...a: unknown[]) => getPrefs(...a),
  savePrefs: (...a: unknown[]) => savePrefs(...a),
}));
vi.mock("@/lib/db/queries/household", () => ({ updateHousehold: (...a: unknown[]) => updateHousehold(...a) }));
vi.mock("@/components/verdicts/useDinnerToAsk", () => ({ useOffline: () => offline.value }));

import { RemindersSection } from "@/components/household/RemindersSection";
import type { Household } from "@/lib/db/rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const household = { id: "h1", dinner_time: "18:00:00" } as unknown as Household;
const PREFS = { eveningOn: true, eveningTime: "19:30", timedOn: true, quietStart: "21:00", quietEnd: "07:00" };
const ENV = { hasPush: true, isIos: false, standalone: false, permission: "default", linked: false };

let host: HTMLDivElement;
let root: Root;

async function show(env: object, prefs = PREFS) {
  readPushEnv.mockResolvedValue({ ...ENV, ...env });
  getPrefs.mockResolvedValue(prefs);
  await act(async () => root.render(<RemindersSection household={household} />));
  await act(async () => {});
}
const ON = { permission: "granted", linked: true };
const text = () => host.textContent ?? "";
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name)) as HTMLButtonElement | undefined;
const select = (label: string) => {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent === label);
  return (l ? host.querySelector(`#${CSS.escape(l.getAttribute("for") ?? "")}`) : host.querySelector(`select[aria-label="${label}"]`)) as HTMLSelectElement;
};
async function pick(el: HTMLSelectElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    set.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  offline.value = false;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  savePrefs.mockResolvedValue(PREFS);
  updateHousehold.mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("the five states", () => {
  it("off: the pitch and one button", async () => {
    await show({});
    expect(host.querySelector("section")?.getAttribute("aria-labelledby")).toBe("household-reminders");
    expect(text()).toContain("Get a heads-up when a dinner needs a head start");
    expect(text()).toContain("Each of you turns it on on your own phone.");
    expect(text()).toContain("Either way, things to do ahead show on This week for everyone.");
    expect(button("Turn on reminders on this phone")).toBeTruthy();
  });
  it("needs_home_screen: words, no button", async () => {
    await show({ isIos: true });
    expect(text()).toContain("On iPhone, reminders need the Home Screen icon");
    expect(text()).toContain("Add to Home Screen");
    expect(host.querySelector("button")).toBeNull();
  });
  it("blocked", async () => {
    await show({ permission: "denied" });
    expect(text()).toContain("Notifications are blocked for Basket on this phone");
    expect(host.querySelector("button")).toBeNull();
  });
  it("unsupported", async () => {
    await show({ hasPush: false });
    expect(text()).toContain("This phone can’t get notifications from Basket. Things to do ahead still show on This week.");
  });
  it("on: the settings", async () => {
    await show(ON);
    expect(text()).toContain("On for this phone");
    expect(text()).toContain("Dinner is usually at");
    expect(select("Dinner is usually at").value).toBe("18:00");
    expect(select("At").value).toBe("19:30");
    expect(select("Quiet from").options.length).toBe(96);
    expect(select("At").options.length).toBe(25);
    expect(button("Send a test")).toBeTruthy();
  });
});

describe("turning on", () => {
  it("calls turnOn once; failed says so", async () => {
    turnOn.mockResolvedValue("failed");
    await show({});
    await act(async () => button("Turn on reminders on this phone")!.click());
    expect(turnOn).toHaveBeenCalledTimes(1);
    expect(text()).toContain("That didn’t turn on. Try again.");
  });
  it("blocked shows the blocked words", async () => {
    turnOn.mockResolvedValue("blocked");
    await show({});
    await act(async () => button("Turn on reminders on this phone")!.click());
    expect(text()).toContain("Notifications are blocked");
  });
  it("on moves to the settings", async () => {
    turnOn.mockResolvedValue("on");
    await show({});
    readPushEnv.mockResolvedValue({ ...ENV, ...ON });
    await act(async () => button("Turn on reminders on this phone")!.click());
    expect(text()).toContain("On for this phone");
  });
});

describe("saving", () => {
  it("evening time saves at once", async () => {
    await show(ON);
    await pick(select("At"), "20:15");
    expect(savePrefs).toHaveBeenCalledWith(expect.anything(), { eveningTime: "20:15" });
    expect(select("At").value).toBe("20:15");
  });
  it("a failed save puts it back and says so", async () => {
    savePrefs.mockRejectedValue(new Error("x"));
    await show(ON);
    await pick(select("At"), "20:15");
    expect(select("At").value).toBe("19:30");
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("That didn’t save. Try again.");
  });
  it("the evening switch off disables At", async () => {
    await show(ON, { ...PREFS, eveningOn: false });
    expect(select("At").disabled).toBe(true);
  });
  it("dinner time goes to the household", async () => {
    await show(ON);
    await pick(select("Dinner is usually at"), "17:30");
    expect(updateHousehold).toHaveBeenCalledWith(expect.anything(), "h1", { dinner_time: "17:30" });
  });
  it("turn off takes one tap", async () => {
    turnOff.mockResolvedValue(undefined);
    await show(ON);
    readPushEnv.mockResolvedValue({ ...ENV, permission: "granted", linked: false });
    await act(async () => button("Turn off on this phone")!.click());
    expect(turnOff).toHaveBeenCalledTimes(1);
    expect(button("Turn on reminders on this phone")).toBeTruthy();
  });
});

describe("failures", () => {
  it("prefs that don’t load show an error, locked rows, and Retry loads them", async () => {
    readPushEnv.mockResolvedValue({ ...ENV, ...ON });
    getPrefs.mockRejectedValueOnce(new Error("x"));
    await act(async () => root.render(<RemindersSection household={household} />));
    await act(async () => {});
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("That didn’t load. Try again.");
    const locked = [...host.querySelectorAll("select, input")] as HTMLSelectElement[];
    expect(locked.length).toBeGreaterThan(5);
    expect(locked.every((c) => c.disabled)).toBe(true);
    getPrefs.mockResolvedValue({ ...PREFS, quietStart: "22:00" });
    await act(async () => button("Retry")!.click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(select("Quiet from").disabled).toBe(false);
    expect(select("Quiet from").value).toBe("22:00");
  });
  it("a failed turn off says so and stays on", async () => {
    turnOff.mockRejectedValue(new Error("x"));
    await show(ON);
    await act(async () => button("Turn off on this phone")!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("That didn’t turn off. Try again.");
    expect(text()).toContain("On for this phone");
  });
});

describe("send a test", () => {
  const reply = (status: number) => vi.stubGlobal("fetch", vi.fn(async () => ({ ok: status < 300, status })));
  it("200", async () => {
    reply(200);
    await show(ON);
    await act(async () => button("Send a test")!.click());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Sent. It should arrive within a minute.");
  });
  it("429", async () => {
    reply(429);
    await show(ON);
    await act(async () => button("Send a test")!.click());
    expect(text()).toContain("That’s enough tests for today.");
  });
  it("anything else", async () => {
    reply(500);
    await show(ON);
    await act(async () => button("Send a test")!.click());
    expect(text()).toContain("That didn’t send. Try again.");
  });
});

describe("quiet hours line", () => {
  const LINE = "That’s inside your quiet hours, so it won’t be sent.";
  it("shown when the evening time is quiet", async () => {
    await show(ON, { ...PREFS, eveningTime: "21:15", quietStart: "21:00" });
    expect(text()).toContain(LINE);
  });
  it("not shown when the evening summary is off", async () => {
    await show(ON, { ...PREFS, eveningOn: false, eveningTime: "21:15", quietStart: "21:00" });
    expect(text()).not.toContain(LINE);
  });
  it("not shown at 7:30 pm", async () => {
    await show(ON);
    expect(text()).not.toContain(LINE);
  });
});

describe("offline", () => {
  it("says so and disables every control (on)", async () => {
    offline.value = true;
    await show(ON);
    expect(text()).toContain("You’re offline. Reminders can be changed when you’re back.");
    const controls = [...host.querySelectorAll("button, select, input")] as HTMLButtonElement[];
    expect(controls.length).toBeGreaterThan(5);
    expect(controls.every((c) => c.disabled)).toBe(true);
  });
  it("disables the turn on button", async () => {
    offline.value = true;
    await show({});
    expect(button("Turn on reminders on this phone")!.disabled).toBe(true);
  });
});
