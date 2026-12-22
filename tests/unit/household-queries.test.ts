import { afterEach, describe, expect, it, vi } from "vitest";
import { stub } from "../helpers/sb-stub";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import {
  createInviteLink,
  deletePerson,
  getMyHome,
  getMyHousehold,
  listPeople,
  StalePersonError,
  updateHousehold,
  upsertPerson,
} from "@/lib/db/queries/household";

type Call = [string, unknown[]];

// A chainable stand-in for the Supabase query builder: every method records
// its call and returns the builder; awaiting it resolves to `result`.
function mockClient(result: { data: unknown; error: unknown }) {
  const calls: Call[] = [];
  const builder: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (resolve: (value: unknown) => unknown) => resolve(result);
        }
        return (...args: unknown[]) => {
          calls.push([String(prop), args]);
          return builder;
        };
      },
    },
  );
  const sb = {
    from: (table: string) => {
      calls.push(["from", [table]]);
      return builder;
    },
    rpc: (name: string, ...rest: unknown[]) => {
      calls.push(["rpc", [name, ...rest]]);
      return builder;
    },
  } as unknown as SupabaseClient<Database>;
  return { sb, calls };
}

const find = (calls: Call[], name: string) =>
  calls.find(([n]) => n === name)?.[1];

const row = {
  id: "p1",
  created_at: "2026-11-26T00:00:00Z",
  household_id: "h1",
  name: "Mom",
  age: 39,
  diet: "vegetarian",
  appetite: 1,
  dislikes: ["mushrooms"],
  allergies: ["tree nuts"],
  sort: 1,
};

afterEach(() => vi.unstubAllGlobals());

describe("listPeople", () => {
  it("maps rows to Person, turning a null age into 0", async () => {
    const { sb, calls } = mockClient({
      data: [row, { ...row, id: "p2", name: "Baby", age: null, appetite: "0.5" }],
      error: null,
    });
    const people = await listPeople(sb, "h1");
    expect(people).toEqual([
      {
        id: "p1",
        name: "Mom",
        age: 39,
        diet: "vegetarian",
        appetite: 1,
        dislikes: ["mushrooms"],
        allergies: ["tree nuts"],
      },
      {
        id: "p2", name: "Baby", age: 0, diet: "vegetarian", appetite: 0.5,
        dislikes: ["mushrooms"], allergies: ["tree nuts"],
      },
    ]);
    expect(find(calls, "from")).toEqual(["people"]);
    expect(find(calls, "eq")).toEqual(["household_id", "h1"]);
  });

  it("maps a row with no allergies to an empty list", async () => {
    const { allergies: _omit, ...old } = row;
    void _omit;
    const { sb } = mockClient({ data: [old], error: null });
    const [p] = await listPeople(sb, "h1");
    expect(p.allergies).toEqual([]);
  });

  it("throws when the query fails", async () => {
    const { sb } = mockClient({ data: null, error: { message: "nope" } });
    await expect(listPeople(sb, "h1")).rejects.toThrow("nope");
  });
});

describe("upsertPerson", () => {
  const person = {
    name: "Mom",
    age: 39,
    diet: "vegetarian" as const,
    appetite: 1,
    dislikes: [],
  };

  it("inserts with the household id and sort when there is no id", async () => {
    const { sb, calls } = mockClient({ data: row, error: null });
    const saved = await upsertPerson(sb, "h1", person, 3);
    expect(find(calls, "insert")).toEqual([
      { household_id: "h1", ...person, sort: 3 },
    ]);
    expect(find(calls, "update")).toBeUndefined();
    expect(saved.id).toBe("p1");
    expect(saved.age).toBe(39);
  });

  it("sends allergies on insert and on update", async () => {
    const withAllergy = { ...person, dislikes: ["olives"], allergies: ["tree nuts"] };
    const a = mockClient({ data: row, error: null });
    await upsertPerson(a.sb, "h1", withAllergy, 3);
    expect(find(a.calls, "insert")).toEqual([
      {
        household_id: "h1", name: "Mom", age: 39, diet: "vegetarian", appetite: 1,
        dislikes: ["olives"], allergies: ["tree nuts"], sort: 3,
      },
    ]);
    const b = mockClient({ data: row, error: null });
    await upsertPerson(b.sb, "h1", { ...withAllergy, id: "p1" });
    expect(find(b.calls, "update")).toEqual([
      { name: "Mom", age: 39, diet: "vegetarian", appetite: 1, dislikes: ["olives"], allergies: ["tree nuts"] },
    ]);
  });

  it("updates by id when an id is given, without touching the household", async () => {
    const { sb, calls } = mockClient({ data: row, error: null });
    await upsertPerson(sb, "h1", { ...person, id: "p1" });
    expect(find(calls, "update")).toEqual([person]);
    expect(find(calls, "eq")).toEqual(["id", "p1"]);
    expect(find(calls, "insert")).toBeUndefined();
  });
});

describe("upsertPerson only writes over the row it read", () => {
  // Each awaited query takes the next result, in order.
  function sequence(results: { data: unknown; error: unknown }[]) {
    const calls: Call[] = [];
    let i = 0;
    const builder: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") return (resolve: (v: unknown) => unknown) => resolve(results[i++]);
          return (...args: unknown[]) => {
            calls.push([String(prop), args]);
            return builder;
          };
        },
      },
    );
    const sb = { from: (t: string) => (calls.push(["from", [t]]), builder) } as unknown as SupabaseClient<Database>;
    return { sb, calls };
  }
  const read = "2026-11-30T10:00:00.123456+00:00";
  const mine = { id: "p1", name: "Mom", age: 39, diet: "vegetarian" as const, appetite: 1.25, dislikes: [], allergies: [], updatedAt: read };

  it("reads updated_at into the person", async () => {
    const { sb } = mockClient({ data: [{ ...row, updated_at: read }], error: null });
    expect((await listPeople(sb, "h1"))[0].updatedAt).toBe(read);
  });

  it("matches the row on the updated_at it read, and never sends updated_at itself", async () => {
    const { sb, calls } = sequence([{ data: { ...row, updated_at: "2026-11-30T10:00:05Z" }, error: null }]);
    const saved = await upsertPerson(sb, "h1", mine);
    expect(find(calls, "update")).toEqual([{ name: "Mom", age: 39, diet: "vegetarian", appetite: 1.25, dislikes: [], allergies: [] }]);
    expect(calls.filter(([n]) => n === "eq").map(([, a]) => a)).toEqual([["id", "p1"], ["updated_at", read]]);
    expect(saved.updatedAt).toBe("2026-11-30T10:00:05Z");
  });

  it("a stale save writes nothing and throws with the latest person", async () => {
    const theirs = { ...row, allergies: ["sesame"], updated_at: "2026-11-30T10:00:03Z" };
    const { sb } = sequence([{ data: null, error: null }, { data: theirs, error: null }]);
    const err = await upsertPerson(sb, "h1", mine).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StalePersonError);
    expect((err as StalePersonError).latest).toMatchObject({ id: "p1", allergies: ["sesame"], appetite: 1, updatedAt: "2026-11-30T10:00:03Z" });
  });

  it("a person deleted on the other phone is a stale save with no latest", async () => {
    const { sb } = sequence([{ data: null, error: null }, { data: null, error: null }]);
    const err = await upsertPerson(sb, "h1", mine).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StalePersonError);
    expect((err as StalePersonError).latest).toBeNull();
  });

  it("a person read before updated_at existed saves as before", async () => {
    const { sb, calls } = sequence([{ data: row, error: null }]);
    const { updatedAt: _u, ...old } = mine;
    void _u;
    await upsertPerson(sb, "h1", old);
    expect(calls.filter(([n]) => n === "eq").map(([, a]) => a)).toEqual([["id", "p1"]]);
  });
});

describe("deletePerson", () => {
  it("deletes by id", async () => {
    const { sb, calls } = mockClient({ data: null, error: null });
    await deletePerson(sb, "p1");
    expect(find(calls, "from")).toEqual(["people"]);
    expect(calls.some(([n]) => n === "delete")).toBe(true);
    expect(find(calls, "eq")).toEqual(["id", "p1"]);
  });
});

describe("updateHousehold", () => {
  it("sends only the patched columns", async () => {
    const { sb, calls } = mockClient({ data: null, error: null });
    await updateHousehold(sb, "h1", { budget_cents: 22000 });
    expect(find(calls, "from")).toEqual(["households"]);
    expect(find(calls, "update")).toEqual([{ budget_cents: 22000 }]);
    expect(find(calls, "eq")).toEqual(["id", "h1"]);
  });
});

describe("createInviteLink", () => {
  it("builds an absolute URL from the token and the given origin", async () => {
    const { sb, calls } = mockClient({ data: "abc123", error: null });
    const link = await createInviteLink(sb, "https://basket.test");
    expect(find(calls, "rpc")).toEqual(["create_invite"]);
    expect(link).toBe("https://basket.test/invite/abc123");
  });

  it("defaults to the browser origin", async () => {
    vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
    const { sb } = mockClient({ data: "tok", error: null });
    expect(await createInviteLink(sb)).toBe("http://localhost:3000/invite/tok");
  });
});

describe("getMyHousehold", () => {
  it("keeps the database's error code, so a signed-out read can be told apart", async () => {
    const { sb } = mockClient({ data: null, error: { message: "permission denied for table households", code: "42501" } });
    await expect(getMyHousehold(sb)).rejects.toMatchObject({ message: "permission denied for table households", code: "42501" });
  });
});

describe('getMyHome (the household and how many people it has, in one read)', () => {
  it('embeds the count and keeps it off the household', async () => {
    const { sb, ops } = stub(() => ({ data: { id: 'h', name: 'Us', people: [{ count: 5 }] } }));
    expect(await getMyHome(sb)).toEqual({ household: { id: 'h', name: 'Us' }, people: 5 });
    expect(ops).toHaveLength(1);
    expect(ops[0].filters).toContainEqual(['select', '*, people(count)']);
  });
  it('is null with no household, zero people when none are counted, and keeps the error code', async () => {
    expect(await getMyHome(stub(() => ({ data: null })).sb)).toBeNull();
    expect((await getMyHome(stub(() => ({ data: { id: 'h', people: [] } })).sb))?.people).toBe(0);
    await expect(getMyHome(stub(() => ({ error: { message: 'no', code: '42501' } })).sb)).rejects.toMatchObject({ code: '42501' });
  });
});
