export const CATEGORY_NAMES = ["Food", "Transport", "Mobile & internet", "Bills", "Shopping", "Study", "Family", "Other"];
export const MAX_ACCOUNTS = 1000;
export const MAX_BACKUP_ENTRIES = 499;
export const ENTRY_TYPES = {
  out: ["Spent", -1],
  in: ["Money received", 1],
  move: ["Transfer", -1],
  lend: ["I lent", -1],
  getback: ["Got my loan back", 1],
  borrow: ["I borrowed", 1],
  payback: ["I paid back a loan", -1],
};

export function createDefaultSettings() {
  return {
    id: "settings",
    accounts: [],
    limit: 0,
    budgets: {},
    displayCurrency: "PKR",
    limitCurrency: "PKR",
    budgetsCurrency: "PKR",
    recurring: [],
  };
}

export function normalizeSettings(value) {
  const defaults = createDefaultSettings();
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const accounts = [];
  const accountIds = new Set();
  const sourceAccounts = Array.isArray(value.accounts) ? value.accounts.slice(0, MAX_ACCOUNTS) : [];
  sourceAccounts.forEach((account) => {
    if (!account || typeof account.id !== "string" || !account.id || accountIds.has(account.id)
      || typeof account.name !== "string" || !Number.isFinite(account.start)
      || (account.currency !== undefined && !isValidCurrency(account.currency))) return;
    accounts.push(account);
    accountIds.add(account.id);
  });
  const budgets = {};
  if (value.budgets && typeof value.budgets === "object" && !Array.isArray(value.budgets)) {
    Object.entries(value.budgets).forEach(([category, amount]) => {
      if (CATEGORY_NAMES.includes(category) && Number.isFinite(amount) && amount >= 0
        && amount <= 1_000_000_000_000) budgets[category] = amount;
    });
  }
  const recurring = Array.isArray(value.recurring) && value.recurring.length <= 100
    ? value.recurring.filter((rule) => isValidRecurringRule(rule, accountIds)) : [];
  return {
    ...defaults,
    ...value,
    accounts,
    limit: Number.isFinite(value.limit) && value.limit >= 0 ? value.limit : 0,
    budgets,
    displayCurrency: isValidCurrency(value.displayCurrency) ? value.displayCurrency : "PKR",
    limitCurrency: isValidCurrency(value.limitCurrency) ? value.limitCurrency : "PKR",
    budgetsCurrency: isValidCurrency(value.budgetsCurrency) ? value.budgetsCurrency : "PKR",
    recurring,
    id: "settings",
  };
}

export function validateEntry(entry) {
  if (!entry || typeof entry !== "object"
    || !Object.prototype.hasOwnProperty.call(ENTRY_TYPES, entry.type)) return "Choose a valid entry type.";
  if (Object.keys(entry).some((key) => !["id", "type", "amt", "acc", "date", "note", "to", "toAmt", "cat", "person"].includes(key))) {
    return "Entry contains unsupported fields.";
  }
  if (typeof entry.id !== "string" || !entry.id || entry.id.length > 128) return "Entry identifier is invalid.";
  if (!Number.isFinite(entry.amt) || entry.amt <= 0 || entry.amt > 1_000_000_000_000) {
    return "Amount must be greater than zero and within the supported range.";
  }
  if (typeof entry.acc !== "string" || !entry.acc || entry.acc.length > 80) return "Choose an account.";
  if (!isValidDate(entry.date)) return "Choose a valid date.";
  if (typeof entry.note !== "string" || entry.note.length > 200) return "Notes must be 200 characters or fewer.";
  if (entry.type === "move" && (typeof entry.to !== "string" || !entry.to
    || entry.to.length > 80 || entry.to === entry.acc)) return "Choose two different accounts for a transfer.";
  if (entry.toAmt !== undefined && (entry.type !== "move" || !Number.isFinite(entry.toAmt)
    || entry.toAmt <= 0 || entry.toAmt > 1_000_000_000_000)) return "Transfer received amount is invalid.";
  if (entry.type !== "move" && entry.to !== undefined) return "Only transfers can have a destination account.";
  if (entry.type === "out" && !CATEGORY_NAMES.includes(entry.cat)) return "Choose a valid category.";
  if (entry.type !== "out" && entry.cat !== undefined) return "Only expenses can have a spending category.";
  if (["lend", "getback", "borrow", "payback"].includes(entry.type)
    && (typeof entry.person !== "string" || !entry.person.trim() || entry.person.length > 80)) {
    return "Enter a person's name (up to 80 characters).";
  }
  if (!["lend", "getback", "borrow", "payback"].includes(entry.type) && entry.person !== undefined) {
    return "Only loan entries can have a person's name.";
  }
  return null;
}

export function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function isValidCurrency(value) {
  return typeof value === "string" && /^[A-Z0-9]{3,5}$/.test(value);
}

export function isValidRecurringRule(rule, accountIds) {
  return Boolean(rule && typeof rule === "object" && typeof rule.id === "string" && rule.id && rule.id.length <= 80
    && ["out", "in"].includes(rule.type) && Number.isFinite(rule.amt) && rule.amt > 0
    && rule.amt <= 1_000_000_000_000 && typeof rule.acc === "string"
    && accountIds.has(rule.acc) && Number.isInteger(rule.day) && rule.day >= 1 && rule.day <= 28
    && isValidMonth(rule.nextMonth) && (rule.lastGenerated === undefined || isValidMonth(rule.lastGenerated))
    && typeof rule.note === "string" && rule.note.length <= 200
    && (rule.type !== "out" || CATEGORY_NAMES.includes(rule.cat))
    && (rule.active === undefined || typeof rule.active === "boolean"));
}

function isValidMonth(value) {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function calculateBalance(account, entries) {
  return account.start + entries.reduce((sum, entry) => {
    if (Number.isFinite(entry.amt) && entry.acc === account.id) {
      sum += (ENTRY_TYPES[entry.type]?.[1] || 0) * entry.amt;
    }
    if (Number.isFinite(entry.amt) && entry.to === account.id) {
      if (entry.toAmt === undefined) sum += entry.amt;
      else if (Number.isFinite(entry.toAmt)) sum += entry.toAmt;
    }
    return sum;
  }, 0);
}

export function summarizeMonth(entries, month) {
  const expenses = entries.filter((entry) => entry.type === "out"
    && typeof entry.date === "string" && entry.date.startsWith(month) && Number.isFinite(entry.amt));
  const categories = {};
  for (const entry of expenses) categories[entry.cat] = (categories[entry.cat] || 0) + entry.amt;
  return {
    spent: expenses.reduce((sum, entry) => sum + entry.amt, 0),
    categories: Object.entries(categories).sort((a, b) => b[1] - a[1]),
  };
}

export function validateBackup(backup) {
  if (!backup || backup.format !== "masruf-backup" || backup.version !== 1
    || !Array.isArray(backup.entries) || backup.entries.length > MAX_BACKUP_ENTRIES
    || !backup.settings || !Array.isArray(backup.settings.accounts)) {
    return `This backup is not supported or contains too many entries (maximum ${MAX_BACKUP_ENTRIES}).`;
  }
  const settings = backup.settings;
  if (settings.accounts.length > MAX_ACCOUNTS) {
    return `The backup must contain no more than ${MAX_ACCOUNTS} accounts.`;
  }
  if (settings.accounts.some((account) => !account || typeof account.id !== "string" || !account.id
    || typeof account.name !== "string"
    || !Number.isFinite(account.start)
    || (account.currency !== undefined && !isValidCurrency(account.currency)))) {
    return "A backup account has invalid details.";
  }
  if (new Set(settings.accounts.map((account) => account.id)).size !== settings.accounts.length) {
    return "A backup contains duplicate account identifiers.";
  }
  if (!Number.isFinite(settings.limit) || settings.limit < 0) {
    return "The backup has an invalid monthly limit.";
  }
  if ([settings.displayCurrency, settings.limitCurrency, settings.budgetsCurrency]
    .some((currency) => currency !== undefined && !isValidCurrency(currency))) {
    return "The backup contains an invalid currency code.";
  }
  if (settings.budgets !== undefined && (!settings.budgets || typeof settings.budgets !== "object"
    || Array.isArray(settings.budgets) || Object.entries(settings.budgets).some(([category, amount]) =>
      !CATEGORY_NAMES.includes(category) || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000_000))) {
    return "The backup contains an invalid category budget.";
  }
  const accountIds = new Set(settings.accounts.map((account) => account.id));
  if (settings.recurring !== undefined && (!Array.isArray(settings.recurring) || settings.recurring.length > 100
    || settings.recurring.some((rule) => !isValidRecurringRule(rule, accountIds)))) {
    return "The backup contains an invalid recurring item.";
  }
  for (const entry of backup.entries) {
    const error = validateEntry(entry);
    if (error) return `Invalid backup entry: ${error}`;
    if (!accountIds.has(entry.acc) || (entry.to && !accountIds.has(entry.to))) {
      return "A backup entry refers to an account that is missing.";
    }
  }
  return null;
}
