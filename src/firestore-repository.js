import {
  collection, deleteDoc, doc, onSnapshot, runTransaction, setDoc, writeBatch,
} from "firebase/firestore";
import {
  CATEGORY_NAMES, validateEntry, validateBackup, normalizeSettings,
} from "./data-model.js";

export function subscribeToUserData(db, userId, onData, onError) {
  const path = `users/${userId}/items`;
  return onSnapshot(collection(db, path), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
  }, onError);
}

export async function writeEntry(db, userId, entry) {
  const error = validateEntry(entry);
  if (error) throw new Error(error);
  const reference = doc(db, `users/${userId}/items`, entry.id);
  await setDoc(reference, entry);
}

export async function deleteEntry(db, userId, id) {
  await deleteDoc(doc(db, `users/${userId}/items`, id));
}

export async function applyNextDueRecurringEntry(db, userId, currentMonth) {
  const collectionRef = collection(db, `users/${userId}/items`);
  const settingsRef = doc(collectionRef, "settings");
  return runTransaction(db, async (transaction) => {
    const settingsSnapshot = await transaction.get(settingsRef);
    const current = normalizeSettings(settingsSnapshot.exists() ? settingsSnapshot.data() : null);
    const rule = current.recurring.find((item) => item.nextMonth <= currentMonth);
    if (!rule) return false;
    if (rule.active !== false) {
      const entryId = `rec_${rule.id}_${rule.nextMonth}`;
      const entryRef = doc(collectionRef, entryId);
      const entrySnapshot = await transaction.get(entryRef);
      if (!entrySnapshot.exists()) {
        transaction.set(entryRef, {
          id: entryId,
          type: rule.type,
          amt: rule.amt,
          acc: rule.acc,
          date: `${rule.nextMonth}-${String(rule.day).padStart(2, "0")}`,
          note: rule.note,
          ...(rule.type === "out" ? { cat: rule.cat } : {}),
        });
      }
    }
    const [year, month] = rule.nextMonth.split("-").map(Number);
    const nextDate = new Date(year, month, 1);
    const nextMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}`;
    transaction.set(settingsRef, {
      ...current,
      recurring: current.recurring.map((item) => item.id === rule.id
        ? { ...item, ...(rule.active === false ? {} : { lastGenerated: rule.nextMonth }), nextMonth }
        : item),
    });
    return true;
  });
}

export async function updateSettings(db, userId, update) {
  const reference = doc(db, `users/${userId}/items/settings`);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const current = normalizeSettings(snapshot.exists() ? snapshot.data() : null);
    const next = normalizeSettings(update(current));
    transaction.set(reference, next);
  });
}

export async function restoreBackup(db, userId, backup, currentDocuments) {
  const validationError = validateBackup(backup);
  if (validationError) throw new Error(validationError);
  const existingEntries = currentDocuments.filter((item) => item.id !== "settings");
  const operationCount = existingEntries.length + backup.entries.length + 1;
  if (operationCount > 500) {
    throw new Error("This restore would exceed Firestore's 500-write atomic batch limit. Export and clear old entries first.");
  }

  const batch = writeBatch(db);
  const collectionRef = collection(db, `users/${userId}/items`);
  existingEntries.forEach((item) => batch.delete(doc(collectionRef, item.id)));
  batch.set(doc(collectionRef, "settings"), normalizeSettings(backup.settings));
  backup.entries.forEach((entry) => {
    const id = crypto.randomUUID();
    batch.set(doc(collectionRef, id), { ...entry, id });
  });
  await batch.commit();
}

export async function saveCategoryBudget(db, userId, category, amount, currency) {
  if (!CATEGORY_NAMES.includes(category) || !Number.isFinite(amount)
    || amount < 0 || amount > 1_000_000_000_000) {
    throw new Error("Category budget is invalid.");
  }
  await updateSettings(db, userId, (current) => {
    const budgets = { ...current.budgets };
    if (amount === 0) delete budgets[category];
    else budgets[category] = amount;
    return { ...current, budgets, budgetsCurrency: currency || current.budgetsCurrency || "PKR" };
  });
}
