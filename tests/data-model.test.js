import { describe, expect, it } from "vitest";
import {
  calculateBalance, createDefaultSettings, normalizeSettings,
  summarizeMonth, validateBackup, validateEntry,
} from "../src/data-model.js";

const validExpense = {
  id: "expense-1",
  type: "out",
  amt: 120,
  acc: "cash",
  date: "2026-12-01",
  cat: "Food",
  note: "",
};

describe("transaction validation", () => {
  it("accepts a valid expense and rejects invalid amounts and dates", () => {
    expect(validateEntry(validExpense)).toBeNull();
    expect(validateEntry({ ...validExpense, amt: 0 })).toMatch(/Amount/);
    expect(validateEntry({ ...validExpense, date: "2026-02-30" })).toMatch(/date/i);
  });

  it("requires a different destination for transfers", () => {
    const { cat: _cat, ...expense } = validExpense;
    const transfer = { ...expense, type: "move", to: "cash" };
    expect(validateEntry(transfer)).toMatch(/different accounts/);
    expect(validateEntry({ ...transfer, to: "bank" })).toBeNull();
  });

  it("requires a named person for loan entries", () => {
    const { cat: _cat, ...expense } = validExpense;
    expect(validateEntry({ ...expense, type: "lend" })).toMatch(/person/i);
    expect(validateEntry({ ...expense, type: "lend", person: "Ali" })).toBeNull();
  });

  it("rejects unexpected fields and inherited entry type names", () => {
    expect(validateEntry({ ...validExpense, unexpected: true })).toMatch(/unsupported/i);
    expect(validateEntry({ ...validExpense, type: "toString" })).toMatch(/type/i);
  });
});

describe("account and month summaries", () => {
  it("includes transfers once on each side and signed account transactions", () => {
    const entries = [
      { type: "out", amt: 100, acc: "cash" },
      { type: "move", amt: 25, acc: "cash", to: "bank" },
      { type: "in", amt: 10, acc: "cash" },
    ];
    expect(calculateBalance({ id: "cash", start: 200 }, entries)).toBe(85);
    expect(calculateBalance({ id: "bank", start: 50 }, entries)).toBe(75);
  });

  it("summarizes only expenses for the requested month", () => {
    const result = summarizeMonth([
      { type: "out", amt: 100, date: "2026-12-02", cat: "Food" },
      { type: "out", amt: 30, date: "2026-12-03", cat: "Food" },
      { type: "out", amt: 50, date: "2026-11-30", cat: "Bills" },
      { type: "in", amt: 25, date: "2026-12-03", cat: "Food" },
    ], "2026-12");
    expect(result).toEqual({ spent: 130, categories: [["Food", 130]] });
  });

  it("normalizes existing settings without breaking backups from before budgets", () => {
    const oldSettings = createDefaultSettings();
    oldSettings.accounts = [{ id: "cash", name: "Pocket cash", start: 0 }];
    delete oldSettings.budgets;
    expect(normalizeSettings(oldSettings).budgets).toEqual({});
    expect(validateBackup({
      format: "masruf-backup",
      version: 1,
      settings: oldSettings,
      entries: [{ ...validExpense, acc: oldSettings.accounts[0].id }],
    })).toBeNull();
  });

  it("rejects backups with mismatched account references or malformed settings", () => {
    const backup = {
      format: "masruf-backup",
      version: 1,
      settings: createDefaultSettings(),
      entries: [validExpense],
    };
    expect(validateBackup(backup)).toMatch(/account that is missing/);
    expect(validateBackup({ ...backup, settings: null })).toMatch(/backup is not supported/i);
  });

  it("preserves valid legacy settings with more accounts and larger account names", () => {
    const legacy = createDefaultSettings();
    legacy.accounts = Array.from({ length: 31 }, (_, index) => ({
      id: `legacy-${index}`,
      name: index === 0 ? "A".repeat(90) : `Account ${index}`,
      start: 0,
    }));
    legacy.limit = 2_000_000_000_000;
    expect(normalizeSettings(legacy)).toEqual(legacy);
  });
});
