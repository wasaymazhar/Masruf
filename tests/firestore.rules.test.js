import { readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import {
  assertFails, assertSucceeds, initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, setDoc, deleteDoc } from "firebase/firestore";

let environment;
const validSettings = {
  id: "settings",
  accounts: [{ id: "cash", name: "Cash", start: 0 }],
  limit: 0,
};
const validExpense = {
  id: "entry-1",
  type: "out",
  amt: 120,
  acc: "cash",
  date: "2026-12-01",
  cat: "Food",
  note: "",
};

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-kharcha-rules",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
});

afterEach(async () => environment.clearFirestore());
afterAll(async () => environment.cleanup());

describe("Firestore authorization and document validation", () => {
  it("allows owners to read and write valid settings and entries", async () => {
    const db = environment.authenticatedContext("owner").firestore();
    await assertSucceeds(setDoc(doc(db, "users/owner/items/settings"), validSettings));
    await assertSucceeds(setDoc(doc(db, "users/owner/items/entry-1"), validExpense));
    await assertSucceeds(deleteDoc(doc(db, "users/owner/items/entry-1")));
  });

  it("denies cross-user access and unauthenticated writes", async () => {
    const owner = environment.authenticatedContext("owner").firestore();
    const stranger = environment.authenticatedContext("stranger").firestore();
    const anonymous = environment.unauthenticatedContext().firestore();
    await assertSucceeds(setDoc(doc(owner, "users/owner/items/settings"), validSettings));
    await assertFails(setDoc(doc(stranger, "users/owner/items/entry-1"), validExpense));
    await assertFails(setDoc(doc(anonymous, "users/owner/items/entry-1"), validExpense));
  });

  it("rejects malformed entries and deletion of account settings", async () => {
    const db = environment.authenticatedContext("owner").firestore();
    await assertFails(setDoc(doc(db, "users/owner/items/entry-1"), { ...validExpense, amt: -1 }));
    await assertFails(setDoc(doc(db, "users/owner/items/entry-1"), { ...validExpense, type: "admin" }));
    await assertFails(setDoc(doc(db, "users/owner/items/entry-1"), {
      ...validExpense, type: "move", to: "cash",
    }));
    await assertFails(deleteDoc(doc(db, "users/owner/items/settings")));
  });

  it("allows valid category budgets and rejects invalid settings", async () => {
    const db = environment.authenticatedContext("owner").firestore();
    const reference = doc(db, "users/owner/items/settings");
    await assertSucceeds(setDoc(reference, {
      ...validSettings,
      budgets: { Food: 5000, "Mobile & internet": 1500 },
    }));
    await assertFails(setDoc(reference, { ...validSettings, budgets: { Food: -1 } }));
    await assertFails(setDoc(reference, { ...validSettings, extra: true }));
  });
});
