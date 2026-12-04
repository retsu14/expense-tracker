import { describe, expect, it } from "vitest";

import type { LedgerDeps } from "@/modules/ledger/application/deps";
import type { Category } from "@/modules/ledger/domain/category";
import type { LedgerRepository, NewTransaction } from "@/modules/ledger/domain/ports";
import { type Debt, debtProgress } from "@/modules/planning/domain/debt";
import type { PlanningRepository } from "@/modules/planning/domain/ports";
import type { Recurring, RecurringPost } from "@/modules/planning/domain/recurring";

import { recordDebtPayment, updateDebt } from "./debts.use-cases";
import {
  autoPostDue,
  billOccurrences,
  createRecurring,
  type PlanningDeps,
  setRecurringActive,
  updateRecurring,
} from "./planning.use-cases";

const USER = "00000000-0000-7000-8000-000000000001";
const CASH = "00000000-0000-7000-8000-0000000000a1";
const RENT = "00000000-0000-7000-8000-0000000000c1";

// "Today" is Sunday 2026-03-15 in Asia/Manila (12:00 local).
function fakeDeps() {
  let seq = 0;
  const now = new Date("2026-03-15T04:00:00Z");
  const items: Recurring[] = [];
  const posts: RecurringPost[] = [];
  const txs: NewTransaction[] = [];
  const category: Category = {
    id: RENT,
    userId: USER,
    name: "Rent",
    kind: "expense",
    icon: "home",
    color: "#E8E2D6",
    archived: false,
    sort: 0,
    system: null,
  };

  const ledger: Partial<LedgerRepository> = {
    getSettings: () => Promise.resolve(null),
    getAccount: (_u, id) =>
      Promise.resolve(
        id === CASH
          ? {
              id: CASH,
              userId: USER,
              name: "Cash",
              type: "cash",
              openingBalance: 0,
              color: "#8FB996",
              archived: false,
              sort: 0,
              createdAt: now,
            }
          : null,
      ),
    getCategory: (_u, id) => Promise.resolve(id === RENT ? category : null),
    listAccounts: () => Promise.resolve([]),
    findByIdempotencyKey: () => Promise.resolve(null),
    applyChanges: (_u, changes) => {
      txs.push(...(changes.insert ?? []));
      return Promise.resolve();
    },
  };

  const planning: Partial<PlanningRepository> = {
    listRecurring: () => Promise.resolve(items.map((i) => ({ ...i }))),
    getRecurring: (_u, id) => {
      const item = items.find((i) => i.id === id);
      return Promise.resolve(item ? { ...item } : null);
    },
    createRecurring: (item) => {
      items.push({ ...item });
      return Promise.resolve();
    },
    updateRecurring: (_u, id, patch) => {
      const item = items.find((i) => i.id === id);
      if (item) Object.assign(item, patch);
      return Promise.resolve(Boolean(item));
    },
    listPosts: (_u, from, to) =>
      Promise.resolve(posts.filter((p) => p.dueDate >= from && p.dueDate <= to)),
    savePost: (_u, post) => {
      // Same as the DB: primary key (recurringId, dueDate), ON CONFLICT DO NOTHING.
      if (posts.some((p) => p.recurringId === post.recurringId && p.dueDate === post.dueDate)) {
        return Promise.resolve(false);
      }
      posts.push(post);
      return Promise.resolve(true);
    },
    createNotification: () => Promise.resolve(true),
  };

  const ledgerDeps: LedgerDeps = {
    ledger: ledger as LedgerRepository,
    clock: { now: () => now },
    newId: () => `00000000-0000-7000-8000-${String(++seq).padStart(12, "0")}`,
  };
  const deps: PlanningDeps = { planning: planning as PlanningRepository, ledger: ledgerDeps };
  return { deps, items, posts, txs };
}

const bill = (over: Record<string, unknown> = {}) => ({
  kind: "expense",
  name: "Rent",
  amount: "5000",
  accountId: CASH,
  categoryId: RENT,
  schedule: { type: "monthly", day: 1 },
  startDate: "2026-01-01",
  autoPost: true,
  remindDays: 3,
  ...over,
});

describe("editing a debt", () => {
  function debtDeps(paid: number, settledAt: Date | null) {
    const { deps } = fakeDeps();
    const debt: Debt & { paid: number } = {
      id: "00000000-0000-7000-8000-0000000000d1",
      userId: USER,
      direction: "i_owe",
      person: "Ana",
      principal: 100000,
      dueDate: null,
      note: "",
      settledAt,
      paid,
    };
    deps.planning.getDebt = () => Promise.resolve({ ...debt });
    deps.planning.updateDebt = (_u, _id, patch) => {
      Object.assign(debt, patch);
      return Promise.resolve(true);
    };
    deps.planning.addDebtPayment = (p) => {
      debt.paid += p.amount;
      return Promise.resolve();
    };
    return { deps, debt };
  }
  const input = (amount: string) => ({ direction: "i_owe", person: "Ana", amount, note: "x" });
  const settled = new Date("2026-03-01T00:00:00Z");

  it("keeps a hand-settled debt settled when the amount is unchanged", async () => {
    const { deps, debt } = debtDeps(20000, settled);
    expect((await updateDebt(deps, USER, debt.id, input("1000"))).ok).toBe(true);
    expect(debt.settledAt).toEqual(settled);
  });

  it("re-checks settlement when the amount changes", async () => {
    const { deps, debt } = debtDeps(20000, settled);
    await updateDebt(deps, USER, debt.id, input("1500"));
    expect(debt.settledAt).toBeNull();
    // Lowered to at or below what's paid: settled through the numbers, no hand flag needed.
    await updateDebt(deps, USER, debt.id, input("150"));
    expect(debt.settledAt).toBeNull();
    expect(debtProgress(debt, debt.paid, "2026-03-15").status).toBe("settled");
  });

  it("a final payment settles through the numbers, so trashing it reopens the debt", async () => {
    const { deps, debt } = debtDeps(20000, null);
    const res = await recordDebtPayment(deps, USER, { debtId: debt.id, amount: "800" });
    expect(res.ok && res.value).toEqual({ remaining: 0, settled: true });
    expect(debt.settledAt).toBeNull();
    expect(debtProgress(debt, 100000, "2026-03-15").status).toBe("settled");
    // The 800 payment's transaction goes to the Trash: paid drops back to 200.
    expect(debtProgress(debt, 20000, "2026-03-15").status).toBe("open");
  });

  it("rejects an impossible due date", async () => {
    const { deps, debt } = debtDeps(0, null);
    const res = await updateDebt(deps, USER, debt.id, { ...input("1000"), dueDate: "2026-02-31" });
    expect(res.ok).toBe(false);
  });
});

const skippedDates = (posts: RecurringPost[]) =>
  posts.filter((p) => p.status === "skipped").map((p) => p.dueDate);

describe("auto-post never back-fills old occurrences", () => {
  it("a new auto-post bill with a past start date records nothing from before today", async () => {
    const { deps, posts, txs } = fakeDeps();
    const res = await createRecurring(deps, USER, bill());
    expect(res.ok).toBe(true);
    expect(skippedDates(posts)).toEqual(["2026-02-01", "2026-03-01"]);
    expect(await autoPostDue(deps, USER)).toBe(0);
    expect(txs).toHaveLength(0);
  });

  it("still posts an occurrence that falls on today", async () => {
    const { deps, txs } = fakeDeps();
    await createRecurring(deps, USER, bill({ schedule: { type: "monthly", day: 15 } }));
    expect(await autoPostDue(deps, USER)).toBe(1);
    expect(txs).toHaveLength(1);
    expect(await autoPostDue(deps, USER)).toBe(0);
  });

  it("changing the schedule doesn't re-post past dates of the new schedule", async () => {
    const { deps, items, posts, txs } = fakeDeps();
    const res = await createRecurring(deps, USER, bill({ startDate: "2026-03-15" }));
    if (!res.ok) throw res.error;
    // Simulate a bill that has existed since Mar 1 and auto-posted Mar 1.
    Object.assign(items[0] ?? {}, { startDate: "2026-03-01" });
    expect(await autoPostDue(deps, USER)).toBe(1);
    expect(txs).toHaveLength(1);

    await updateRecurring(
      deps,
      USER,
      res.value,
      bill({ startDate: "2026-03-01", schedule: { type: "monthly", day: 10 } }),
    );
    expect(skippedDates(posts)).toEqual(["2026-03-10"]);
    expect(await autoPostDue(deps, USER)).toBe(0);
    expect(txs).toHaveLength(1);
  });

  it("an edit that leaves the timing alone adds no skipped rows", async () => {
    const { deps, posts } = fakeDeps();
    const res = await createRecurring(deps, USER, bill({ startDate: "2026-03-15" }));
    if (!res.ok) throw res.error;
    await updateRecurring(deps, USER, res.value, bill({ startDate: "2026-03-15", amount: "6000" }));
    expect(posts).toHaveLength(0);
  });

  it("resuming a paused bill skips the paused weeks but posts today", async () => {
    const { deps, items, posts, txs } = fakeDeps();
    const res = await createRecurring(
      deps,
      USER,
      bill({ schedule: { type: "weekly", weekday: 0 }, startDate: "2026-03-15", autoPost: false }),
    );
    if (!res.ok) throw res.error;
    await setRecurringActive(deps, USER, res.value, false);
    const item = items[0];
    if (!item) throw new Error("missing bill");
    // Simulate: it was an auto-post bill started long ago, paused since.
    Object.assign(item, { autoPost: true, startDate: "2026-01-04" });

    await setRecurringActive(deps, USER, res.value, true);
    expect(skippedDates(posts)).toEqual([
      "2026-01-18",
      "2026-01-25",
      "2026-02-01",
      "2026-02-08",
      "2026-02-15",
      "2026-02-22",
      "2026-03-01",
      "2026-03-08",
    ]);
    expect(await autoPostDue(deps, USER)).toBe(1);
    expect(txs[0]?.occurredAt.toISOString()).toBe("2026-03-15T01:00:00.000Z"); // 09:00 Manila
  });

  it("leaves manual bills alone: past dates stay overdue, skipped ones aren't overdue", async () => {
    const { deps, posts } = fakeDeps();
    await createRecurring(deps, USER, bill({ autoPost: false, startDate: "2026-03-01" }));
    expect(posts).toHaveLength(0);
    expect((await billOccurrences(deps, USER)).map((o) => [o.due, o.status])).toEqual([
      ["2026-03-01", "overdue"],
      ["2026-04-01", "upcoming"],
    ]);

    const { deps: d2 } = fakeDeps();
    await createRecurring(d2, USER, bill({ startDate: "2026-03-01" }));
    expect((await billOccurrences(d2, USER)).map((o) => [o.due, o.status])).toEqual([
      ["2026-04-01", "upcoming"],
    ]);
  });
});
