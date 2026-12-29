const RATE_API = "https://api.frankfurter.dev/v2/rate";
const CACHE_PREFIX = "kharcha-fx-v1:";
const memoryCache = new Map();

export function readCachedExchangeRate(from, to) {
  const base = String(from).toUpperCase();
  const quote = String(to).toUpperCase();
  if (base === quote) return { rate: 1, date: localDate(), stale: false };
  try {
    const cached = JSON.parse(localStorage.getItem(`${CACHE_PREFIX}${base}:${quote}`) || "null");
    if (cached && Number.isFinite(cached.rate) && cached.rate > 0 && typeof cached.date === "string") {
      return { ...cached, stale: true };
    }
  } catch {
    return null;
  }
  return null;
}
const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export async function fetchExchangeRate(from, to) {
  const base = String(from).toUpperCase();
  const quote = String(to).toUpperCase();
  if (base === quote) return { rate: 1, date: localDate(), stale: false };
  const cachedInMemory = memoryCache.get(`${base}:${quote}`);
  if (cachedInMemory && Date.now() - cachedInMemory.savedAt < 60_000) return cachedInMemory.value;
  const cacheKey = `${CACHE_PREFIX}${base}:${quote}`;
  let cached;
  try {
    cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
  } catch {
    cached = null;
  }
  try {
    const response = await fetch(`${RATE_API}/${encodeURIComponent(base.toLowerCase())}/${encodeURIComponent(quote.toLowerCase())}`);
    if (!response.ok) throw new Error(`Exchange rate request failed (${response.status}).`);
    const result = await response.json();
    if (!Number.isFinite(result.rate) || result.rate <= 0 || typeof result.date !== "string") {
      throw new Error("Exchange rate response was invalid.");
    }
    const rate = { rate: result.rate, date: result.date, stale: false };
    memoryCache.set(`${base}:${quote}`, { value: rate, savedAt: Date.now() });
    try {
      localStorage.setItem(cacheKey, JSON.stringify(rate));
    } catch {
      // Keep the fresh in-memory value if local storage is unavailable.
    }
    return rate;
  } catch (error) {
    if (cached && Number.isFinite(cached.rate) && cached.rate > 0) return { ...cached, stale: true };
    throw error;
  }
}
