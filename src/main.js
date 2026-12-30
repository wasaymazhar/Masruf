import "./styles.css";
import "./liquid-glass.css";
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup,
} from "firebase/auth";
import { app, auth, getDatabase } from "./firebase-client.js";
import { fetchExchangeRate, readCachedExchangeRate } from "./currency-service.js";
import { prepareGoogleDriveBackup, uploadBackupToGoogleDrive } from "./google-drive-backup.js";
import { PrivacyLockController } from "./privacy-lock.js";
import {
  CATEGORY_NAMES, ENTRY_TYPES, MAX_ACCOUNTS, calculateBalance, createDefaultSettings,
  normalizeSettings, summarizeMonth, validateEntry, validateBackup,
} from "./data-model.js";

const $ = (selector) => document.querySelector(selector);
const privacyLock = new PrivacyLockController(auth, $("#dlg"));
const COLORS = ["#8298ad", "#8b9b91", "#9d8f7d", "#8987a1", "#9b858a", "#728f98", "#929978"];
const ANALYTICS_CONSENT_KEY = "masruf-analytics-consent";
const ERROR_CONSENT_KEY = "masruf-error-monitoring-consent";
const HERO_BALANCE_CACHE_PREFIX = "masruf-hero-balance-v1:";
const THEME_KEY = "masruf-theme";
function getThemePreference() {
  const saved = readPreference(THEME_KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}
function isEffectiveLightTheme() {
  const pref = getThemePreference();
  if (pref === "light") return true;
  if (pref === "dark") return false;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;
}
function applyThemePreference(mode) {
  const next = mode === "light" || mode === "dark" ? mode : "system";
  if (next === "system") {
    delete document.documentElement.dataset.theme;
    clearPreference(THEME_KEY);
  } else {
    document.documentElement.dataset.theme = next;
    writePreference(THEME_KEY, next);
  }
}
function switchThemeWithRipple(mode, originElement, clickEvent) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const rect = originElement?.getBoundingClientRect?.();
  const x = clickEvent?.clientX || (rect ? rect.left + rect.width / 2 : window.innerWidth / 2);
  const y = clickEvent?.clientY || (rect ? rect.top + rect.height / 2 : 0);
  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );
  if (reducedMotion || typeof document.startViewTransition !== "function") {
    if (!reducedMotion) {
      document.documentElement.classList.add("theme-animating");
      setTimeout(() => document.documentElement.classList.remove("theme-animating"), 400);
    }
    applyThemePreference(mode);
    render();
    return;
  }
  const transition = document.startViewTransition(() => {
    applyThemePreference(mode);
    render();
  });
  transition.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`] },
      { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  }).catch(() => {});
}
function readPreference(key) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}
function writePreference(key, value) {
  try { localStorage.setItem(key, value); return true; }
  catch { return false; }
}
function clearPreference(key) {
  try { localStorage.removeItem(key); }
  catch { /* Preferences are optional when browser storage is blocked. */ }
}
const ICONS = {
  wallet: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v16H6.5A2.5 2.5 0 0 1 4 17.5z"/><path d="M4 7h13a3 3 0 0 1 3 3v1h-5a2 2 0 0 0 0 4h5"/><path d="M15 13h.01"/></svg>',
  plus: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  arrow: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h13v13"/><path d="M20 7 9 18l-5-5"/></svg>',
  receipt: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v18l-3-2-4 2-4-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  chevronRight: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  chevronLeft: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
  google: '<svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285F4" d="M21.8 12.23c0-.72-.06-1.42-.18-2.09H12v3.96h5.5a4.7 4.7 0 0 1-2.04 3.09v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.52Z"/><path fill="#34A853" d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10 10 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.28 13.74a6.02 6.02 0 0 1 0-3.48V7.62H2.87a10 10 0 0 0 0 8.76l3.41-2.64Z"/><path fill="#EA4335" d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.07 2.99 14.76 2 12 2a10 10 0 0 0-9.13 5.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"/></svg>',
  chart: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/></svg>',
  empty: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>',
};
let tx = [];
let documents = [];
let state = createDefaultSettings();
let tab = "home";
let activeUser = null;
let db = null;
let repository = null;
let unsubscribe = null;
const INITIAL_LOAD_DURATION_MS = 2000;
let hasLoadedUserData = false;
let initialLoadStartedAt = 0;
let initialLoadTimer = null;
let pendingInitialDocuments = null;
let reportMonth = "";
let historyQuery = "";
let historyType = "all";
let historyAccount = "all";
let fxRates = {};
let fxRateDates = {};
let fxRatesLoading = false;
let heroCountFrame = null;
let heroDisplayedAmount = 0;
let heroCountInitialized = false;
let pendingHeroAnimation = null;
let analytics = null;
let sentrySdk = null;
let recurringRunActive = false;
let tabBarMounted = false;
let settingsWriteActive = false;
let settingsView = false;
let tutorialStep = 0;
const TUTORIAL_STEPS = [
  ["Your overview", "See your total balance, this month’s spending, your monthly limit, and your accounts together."],
  ["Add money activity", "Use the floating Add button to record money spent, received, or transferred. Choose the account and add a note so it is easy to find later."],
  ["Manage accounts", "Tap an account to update its details or balance. Accounts with history can be archived so old activity remains accurate."],
  ["Find the rest", "Use the tabs for Activity, Loans, and Reports. Open Settings for currency, backups, privacy, account management, and sign out."],
];

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
function formatMoney(amount, currency) {
  const fractionalDigits = ["BTC", "ETH", "SOL", "XRP", "LTC", "BNB", "ADA", "DOT", "AVAX", "LINK"].includes(currency) ? 8
    : ["USDT", "USDC"].includes(currency) ? 4 : 2;
  let rounded = Math.round(amount * (10 ** fractionalDigits)) / (10 ** fractionalDigits);
  if (Object.is(rounded, -0)) rounded = 0;
  if (currency === "PKR") return `${rounded < 0 ? "−" : ""}Rs ${Math.abs(rounded).toLocaleString("en-PK")}`;
  if (currency === "USDT") return `${rounded < 0 ? "−" : ""}USDT ${Math.abs(rounded).toLocaleString("en-US", { maximumFractionDigits: fractionalDigits })}`;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: fractionalDigits }).format(rounded);
  } catch {
    return `${currency} ${rounded.toLocaleString("en-US", { maximumFractionDigits: fractionalDigits })}`;
  }
}
function convertAmount(amount, from, to = state.displayCurrency) {
  if (from === to) return amount;
  const rate = fxRates[`${from}_${to}`];
  return Number.isFinite(rate) ? amount * rate : null;
}
function showAmount(amount, currency) {
  const equivalent = convertAmount(amount, currency);
  return equivalent === null ? `${formatMoney(amount, currency)} · rate unavailable`
    : currency === state.displayCurrency ? formatMoney(amount, currency)
      : `${formatMoney(amount, currency)} · ${formatMoney(equivalent, state.displayCurrency)}`;
}
async function refreshFxRates() {
  const userId = activeUser?.uid;
  const display = state.displayCurrency || "PKR";
  const currencies = [...new Set([
    ...state.accounts.map((account) => account.currency || "PKR"),
    ...(state.limit > 0 ? [state.limitCurrency || "PKR"] : []),
    ...(Object.keys(state.budgets).length ? [state.budgetsCurrency || "PKR"] : []),
  ])].filter((currency) => currency !== display);
  if (!currencies.length) {
    fxRates = {};
    fxRateDates = {};
    fxRatesLoading = false;
    return;
  }
  fxRatesLoading = true;
  const results = await Promise.all(currencies.map(async (currency) => {
    try {
      return [currency, await fetchExchangeRate(currency, display)];
    } catch (error) {
      console.warn(`No exchange rate available for ${currency}/${display}`, error);
      return [currency, null];
    }
  }));
  if (!userId || activeUser?.uid !== userId || state.displayCurrency !== display) return;
  fxRatesLoading = false;
  fxRates = {};
  fxRateDates = {};
  results.forEach(([currency, result]) => {
    if (result) {
      fxRates[`${currency}_${display}`] = result.rate;
      fxRateDates[`${currency}_${display}`] = result;
    }
  });
  render();
}
function seedCachedFxRates() {
  const display = state.displayCurrency || "PKR";
  const currencies = [...new Set([
    ...state.accounts.map((account) => account.currency || "PKR"),
    ...(state.limit > 0 ? [state.limitCurrency || "PKR"] : []),
    ...(Object.keys(state.budgets).length ? [state.budgetsCurrency || "PKR"] : []),
  ])].filter((currency) => currency !== display);
  currencies.forEach((currency) => {
    const key = `${currency}_${display}`;
    if (fxRates[key]) return;
    const cached = readCachedExchangeRate(currency, display);
    if (cached) {
      fxRates[key] = cached.rate;
      fxRateDates[key] = cached;
    }
  });
}
function readCachedHeroBalance(userId, currency) {
  if (!userId) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(`${HERO_BALANCE_CACHE_PREFIX}${userId}`) || "null");
    if (raw && raw.currency === currency && Number.isFinite(raw.total)) return raw.total;
  } catch {
    return null;
  }
  return null;
}
function writeCachedHeroBalance(userId, currency, total) {
  if (!userId || !Number.isFinite(total)) return;
  try {
    localStorage.setItem(`${HERO_BALANCE_CACHE_PREFIX}${userId}`, JSON.stringify({ currency, total }));
  } catch {
    // Ignore storage errors when localStorage is unavailable.
  }
}
function formatHeroTotalHtml(amount, currency) {
  const formatted = formatMoney(amount, currency);
  if (currency === "PKR" && formatted.startsWith("Rs ")) {
    return `<span class="hero-currency">Rs</span><span>${escapeHtml(formatted.slice(3))}</span>`;
  }
  if (currency === "PKR" && formatted.startsWith("−Rs ")) {
    return `<span>−</span><span class="hero-currency">Rs</span><span>${escapeHtml(formatted.slice(4))}</span>`;
  }
  return escapeHtml(formatted);
}
function resetHeroBalanceAnimation() {
  if (heroCountFrame !== null) {
    cancelAnimationFrame(heroCountFrame);
    heroCountFrame = null;
  }
  heroDisplayedAmount = 0;
  heroCountInitialized = false;
  pendingHeroAnimation = null;
}
function animateHeroBalance(from, to) {
  if (heroCountFrame !== null) {
    cancelAnimationFrame(heroCountFrame);
    heroCountFrame = null;
  }
  const element = $(".hero-total");
  if (!element || !Number.isFinite(to)) return;
  const currency = state.displayCurrency || "PKR";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(to - from) < 0.005) {
    heroDisplayedAmount = to;
    heroCountInitialized = true;
    element.innerHTML = formatHeroTotalHtml(to, currency);
    return;
  }
  const duration = 900;
  const start = performance.now();
  const step = (now) => {
    if (!element.isConnected) {
      heroCountFrame = null;
      return;
    }
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - ((1 - progress) ** 3);
    const current = from + ((to - from) * eased);
    heroDisplayedAmount = current;
    element.innerHTML = formatHeroTotalHtml(current, currency);
    if (progress < 1) {
      heroCountFrame = requestAnimationFrame(step);
    } else {
      heroCountFrame = null;
      heroDisplayedAmount = to;
      heroCountInitialized = true;
      element.innerHTML = formatHeroTotalHtml(to, currency);
    }
  };
  heroCountInitialized = true;
  heroCountFrame = requestAnimationFrame(step);
}
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const accountName = (id) => state.accounts.find((account) => account.id === id)?.name || "";
const balance = (account) => calculateBalance(account, tx);
const analyticsEnabled = () => readPreference(ANALYTICS_CONSENT_KEY) === "true";

let notificationTimer;
function notify(message, kind = "info", duration = 5000) {
  const status = $("#status");
  clearTimeout(notificationTimer);
  status.textContent = message;
  status.dataset.kind = kind;
  status.hidden = !message;
  if (message && duration > 0) notificationTimer = window.setTimeout(() => {
    if (status.textContent === message) status.hidden = true;
  }, duration);
}

function beginButtonBusy(button, label, compact = false) {
  const originalHtml = button.innerHTML;
  const originalLabel = button.getAttribute("aria-label");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  const keepRefreshIcon = compact && button.classList.contains("refresh-rates");
  if (!keepRefreshIcon) button.innerHTML = `<span class="button-spinner" aria-hidden="true"></span>${compact ? "" : `<span>${escapeHtml(label)}</span>`}`;
  if (compact) button.setAttribute("aria-label", label);
  return () => {
    if (!button.isConnected) return;
    button.innerHTML = originalHtml;
    button.disabled = false;
    button.removeAttribute("aria-busy");
    if (originalLabel === null) button.removeAttribute("aria-label");
    else button.setAttribute("aria-label", originalLabel);
  };
}

function beginAuthBusy(button, label) {
  const peers = [...$("#login").querySelectorAll("button")]
    .filter((item) => item !== button)
    .map((item) => [item, item.disabled]);
  peers.forEach(([item]) => { item.disabled = true; });
  const finishButton = beginButtonBusy(button, label);
  return () => {
    finishButton();
    peers.forEach(([item, wasDisabled]) => {
      if (item.isConnected) item.disabled = wasDisabled;
    });
  };
}

async function runButtonAction(button, label, action, errorMessage, compact = false) {
  if (!button || button.disabled) return;
  const finish = beginButtonBusy(button, label, compact);
  try {
    await action();
  } catch (error) {
    notify(errorMessage || error.message || "That action could not be completed. Please try again.", "error");
    console.error(`${label} failed`, error);
  } finally {
    finish();
  }
}

function loadingState() {
  return `<div class="loading-state" role="status" aria-label="Loading Masruf">
    <span class="loading-wordmark" aria-hidden="true">MASRUF<span class="loading-wordmark-fill">MASRUF</span></span>
  </div>`;
}

function resetInitialLoader() {
  clearTimeout(initialLoadTimer);
  initialLoadTimer = null;
  initialLoadStartedAt = 0;
  pendingInitialDocuments = null;
  document.querySelectorAll(".kharcha-reveal-brand").forEach((node) => node.remove());
}

function revealHomeFromLoader(sourceRect) {
  const dock = $(".bottom-dock");
  const viewContent = $("#view-content");
  const brand = viewContent?.querySelector(".brand-name");
  if (!sourceRect || !brand || !viewContent || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    if (dock && activeUser) dock.hidden = false;
    return;
  }
  const targetRect = brand.getBoundingClientRect();
  if (!targetRect.width || !targetRect.height) {
    if (dock && activeUser) dock.hidden = false;
    return;
  }

  const clone = document.createElement("span");
  clone.className = "kharcha-reveal-brand";
  clone.textContent = "MASRUF";
  clone.setAttribute("aria-hidden", "true");
  clone.style.left = `${sourceRect.left}px`;
  clone.style.top = `${sourceRect.top}px`;
  document.body.append(clone);

  brand.classList.add("is-reveal-hidden");
  if (dock && activeUser) dock.hidden = false;

  const scale = targetRect.height / sourceRect.height;
  const dx = targetRect.left - sourceRect.left;
  const dy = targetRect.top - sourceRect.top;

  const brandFlight = clone.animate([
    { transform: "translate(0px, 0px) scale(1)" },
    { transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
  ], { duration: 640, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "forwards" });

  viewContent.animate([
    { opacity: 0 },
    { opacity: 0, offset: 0.32 },
    { opacity: 1 },
  ], { duration: 640, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "both" });

  if (dock && !dock.hidden) {
    dock.animate([
      { opacity: 0, transform: "translateY(10px)" },
      { opacity: 0, transform: "translateY(10px)", offset: 0.32 },
      { opacity: 1, transform: "translateY(0px)" },
    ], { duration: 640, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "both" });
  }

  brandFlight.onfinish = () => {
    brand.classList.remove("is-reveal-hidden");
    clone.remove();
  };
}

function loadFailure(message) {
  return `<div class="load-failure" role="alert"><p>${escapeHtml(message)}</p><button id="retry-load" class="secondary" type="button">Try again</button></div>`;
}

async function mountLiquidTabBar() {
  if (tabBarMounted) return;
  try {
    const { mountTabBar, mountGlassButtons } = await import("./liquid-tabbar.js");
    mountTabBar($("#tab-bar-root"), tab);
    mountGlassButtons([$("#add")]);
    $("#tab-bar-root").hidden = false;
    $("#tab-bar-fallback").hidden = true;
    tabBarMounted = true;
  } catch (error) {
    $("#tab-bar-root").hidden = true;
    $("#tab-bar-fallback").hidden = false;
    notify("Liquid glass navigation could not start; using the basic navigation.", "error");
    console.error("Liquid glass tab bar failed to load", error);
  }
}

function openDialog(html, origin = null) {
  const dialog = $("#dlg");
  dialog.removeAttribute("data-entry-dialog");
  ["left", "top", "right", "bottom", "margin", "transform"].forEach((property) => dialog.style.removeProperty(property));
  dialog.innerHTML = html;
  const isEntryDialog = Boolean(dialog.querySelector("form.entry-form"));
  if (isEntryDialog) dialog.dataset.entryDialog = "true";
  if (!dialog.open) dialog.showModal();
  if (!origin || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = typeof origin.getBoundingClientRect === "function" ? origin.getBoundingClientRect() : origin;
  let to = dialog.getBoundingClientRect();
  if (!from.width || !from.height || !to.width || !to.height) return;
  if (isEntryDialog && window.matchMedia("(max-width: 599px)").matches) {
    dialog.style.left = `${to.left}px`;
    dialog.style.top = `${to.top}px`;
    dialog.style.right = "auto";
    dialog.style.bottom = "auto";
    dialog.style.margin = "0";
    dialog.style.transform = "none";
    to = dialog.getBoundingClientRect();
  }
  const animation = dialog.animate([
    {
      transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
      transformOrigin: "top left",
      opacity: 0.7,
      filter: "brightness(1.16) saturate(1.18)",
    },
    { transform: "translate(0, 0) scale(1, 1)", transformOrigin: "top left", opacity: 1, filter: "none" },
  ], { duration: 430, easing: "cubic-bezier(.18, .82, .2, 1)", fill: "both" });
  animation.onfinish = () => animation.cancel();
}

const PK_ACCOUNT_BRANDS = [
  ["ABHI Microfinance Bank", "Bank", "Finca"], ["Al Baraka Bank Pakistan", "Bank", "Al Baraka"],
  ["Allied Bank", "Bank", "ABL"], ["Apna Microfinance Bank", "Bank", "Apna Bank"],
  ["ASA Microfinance Bank", "Bank", "ASA Bank"], ["Askari Bank", "Bank"],
  ["Bank Alfalah", "Bank", "Alfalah"], ["Bank AL Habib", "Bank", "Al Habib"],
  ["BankIslami", "Bank", "Bank Islami"], ["Bank Makramah", "Bank", "BML"],
  ["Bank of China", "Bank", "BOC"], ["The Bank of Khyber", "Bank", "BOK", "Bank of Khyber"],
  ["The Bank of Punjab", "Bank", "BOP", "Bank of Punjab"], ["Citibank Pakistan", "Bank", "Citi"],
  ["Deutsche Bank Pakistan", "Bank", "Deutsche Bank"], ["Digitt+", "Wallet", "Digitt Plus"],
  ["Dubai Islamic Bank Pakistan", "Bank", "DIB"], ["Easypaisa", "Bank & wallet", "Easypaisa Bank"],
  ["Faysal Bank", "Bank", "Faysal"], ["First Women Bank", "Bank", "FWBL"],
  ["Habib Metropolitan Bank", "Bank", "Habib Metro", "HMB"],
  ["Halan Microfinance Bank", "Bank", "Advans"], ["HBL", "Bank", "Habib Bank", "Habib Bank Limited"],
  ["HBL Konnect", "Wallet", "Konnect"], ["HBL Microfinance Bank", "Bank", "HBL MFB"],
  ["ICBC Pakistan", "Bank", "Industrial and Commercial Bank of China"],
  ["JazzCash", "Wallet", "Jazz Cash", "Mobilink wallet"], ["JS Bank", "Bank", "JSBL"],
  ["Keenu", "Wallet", "Wemsol"], ["Khushhali Microfinance Bank", "Bank", "Khushhali Bank"],
  ["LOLC Microfinance Bank", "Bank", "Pak Oman Microfinance Bank"],
  ["Mashreq Bank Pakistan", "Bank", "Mashreq"], ["MCB Bank", "Bank", "MCB"],
  ["MCB Islamic Bank", "Bank", "MCB Islamic"], ["Meezan Bank", "Bank", "Meezan"],
  ["Mobilink Microfinance Bank", "Bank", "Mobilink Bank"],
  ["National Bank of Pakistan", "Bank", "NBP"], ["NayaPay", "Wallet", "Naya Pay"],
  ["NRSP Microfinance Bank", "Bank", "NRSP"], ["OneZapp", "Wallet", "E-Processing Systems"],
  ["OPay", "Wallet", "Finja"], ["The Punjab Provincial Cooperative Bank", "Bank", "PPCBL", "Punjab Provincial Cooperative Bank"],
  ["Raqami Islamic Digital Bank", "Bank", "Raqami"], ["SadaPay", "Wallet", "Sada Pay"],
  ["Samba Bank", "Bank"], ["Sindh Bank", "Bank"],
  ["Sindh Microfinance Bank", "Bank", "Sindh MFB"], ["Soneri Bank", "Bank"],
  ["Standard Chartered Pakistan", "Bank", "Standard Chartered"],
  ["United Bank Limited", "Bank", "UBL"], ["U Microfinance Bank", "Bank", "UBank"],
  ["UPaisa", "Wallet", "U Paisa"], ["Zarai Taraqiati Bank", "Bank", "ZTBL"],
  ["Zindigi", "Wallet", "JS Zindigi"],
];

function setupBankDirectorySearch() {
  const form = $("#dlg form");
  const search = form?.querySelector("#bank-search");
  const name = form?.querySelector("#account-name");
  const results = form?.querySelector("#bank-search-results");
  const modeButton = form?.querySelector("#account-name-mode");
  if (!search || !name || !results || !modeButton) return;

  let timer;
  let activeIndex = -1;
  let mode = "bank";
  const closeResults = () => {
    results.hidden = true;
    search.setAttribute("aria-expanded", "false");
    search.removeAttribute("aria-activedescendant");
    activeIndex = -1;
  };
  const chooseBank = (bank) => {
    name.value = bank.name;
    closeResults();
  };
  const showResults = (banks) => {
    results.replaceChildren();
    banks.forEach((bank, index) => {
      const option = document.createElement("li");
      option.id = `bank-option-${index}`;
      option.className = "bank-search-option";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.tabIndex = -1;
      const title = document.createElement("b");
      title.textContent = bank.name;
      option.append(title);
      const kind = document.createElement("small");
      kind.textContent = bank.type;
      option.append(kind);
      option.addEventListener("pointerdown", (event) => event.preventDefault());
      option.addEventListener("click", () => chooseBank(bank));
      results.append(option);
    });
    results.hidden = banks.length === 0;
    search.setAttribute("aria-expanded", banks.length ? "true" : "false");
    activeIndex = -1;
    search.removeAttribute("aria-activedescendant");
  };
  const searchBanks = (query) => {
    const normalized = query.toLocaleLowerCase();
    const banks = PK_ACCOUNT_BRANDS.filter(([brand, , ...aliases]) =>
      [brand, ...aliases].some((term) => term.toLocaleLowerCase().includes(normalized)))
      .map(([brand, type]) => ({ name: brand, type }));
    showResults(banks);
  };

  search.addEventListener("input", () => {
    name.value = "";
    clearTimeout(timer);
    closeResults();
    results.replaceChildren();
    const query = search.value.trim();
    timer = setTimeout(() => {
      if (query.length < 2 || !navigator.onLine || mode !== "bank") closeResults();
      else searchBanks(query);
    }, 80);
  });
  search.addEventListener("keydown", (event) => {
    const items = [...results.querySelectorAll('[role="option"]')];
    if (event.key === "ArrowDown" && items.length) {
      event.preventDefault();
      activeIndex = Math.min(activeIndex + 1, items.length - 1);
    } else if (event.key === "ArrowUp" && items.length) {
      event.preventDefault();
      activeIndex = Math.max(activeIndex - 1, 0);
    } else if (event.key === "Enter" && activeIndex >= 0) {
      event.preventDefault();
      items[activeIndex]?.click();
      return;
    } else if (event.key === "Escape") {
      closeResults();
      return;
    } else return;
    items.forEach((item, index) => item.setAttribute("aria-selected", String(index === activeIndex)));
    search.setAttribute("aria-activedescendant", items[activeIndex].id);
  });
  search.addEventListener("focus", () => {
    if (results.children.length && mode === "bank") {
      results.hidden = false;
      search.setAttribute("aria-expanded", "true");
    }
  });
  modeButton.addEventListener("click", () => {
    clearTimeout(timer);
    mode = mode === "bank" ? "custom" : "bank";
    const custom = mode === "custom";
    search.closest("label").hidden = custom;
    name.readOnly = !custom;
    name.placeholder = custom ? "e.g. Cash wallet, Binance" : "Select a Pakistani bank or wallet";
    form.querySelector("#account-name-label").textContent = custom ? "Custom account name" : "Selected bank or wallet";
    modeButton.textContent = custom ? "Search banks & wallets" : "Use a custom account name";
    name.value = "";
    closeResults();
    if (!custom) {
      search.value = "";
      results.replaceChildren();
    }
    if (custom) name.focus();
    else search.focus();
  });
  const syncOnlineState = () => {
    search.disabled = !navigator.onLine;
    search.placeholder = navigator.onLine ? "Search Pakistani banks & wallets" : "Connect to search banks & wallets";
    if (!navigator.onLine) closeResults();
  };
  syncOnlineState();
  window.addEventListener("online", syncOnlineState);
  window.addEventListener("offline", syncOnlineState);
  $("#dlg").addEventListener("close", () => {
    clearTimeout(timer);
    window.removeEventListener("online", syncOnlineState);
    window.removeEventListener("offline", syncOnlineState);
  }, { once: true });
}

function ask(title, fields, onSave, { origin = null, className = "" } = {}) {
  openDialog(`<form${className ? ` class="${escapeHtml(className)}"` : ""}><h3 id="dialog-title">${escapeHtml(title)}</h3>${fields}
    <p class="form-error" role="alert"></p>
    <button class="primary" type="submit">Save</button>
    <button class="secondary" type="button" data-close-dialog>Cancel</button></form>`, origin);
  const dialog = $("#dlg");
  const form = dialog.querySelector("form");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const saveButton = form.querySelector('[type="submit"]');
    const errorTarget = form.querySelector(".form-error");
    if (saveButton.disabled) return;
    const cancelButtons = [...form.querySelectorAll('button:not([type="submit"])')]
      .map((button) => [button, button.disabled]);
    cancelButtons.forEach(([button]) => { button.disabled = true; });
    form.dataset.saving = "true";
    const blockCancel = (cancelEvent) => cancelEvent.preventDefault();
    dialog.addEventListener("cancel", blockCancel);
    const finish = beginButtonBusy(saveButton, "Saving…");
    errorTarget.textContent = "";
    try {
      await onSave(Object.fromEntries(new FormData(form)));
      if (form.isConnected && dialog.open) dialog.close();
    } catch (error) {
      if (form.isConnected) errorTarget.textContent = !navigator.onLine
        ? "You're offline. Reconnect, then try saving again."
        : error.message || "Could not save your changes. Try again.";
      console.error("Save action failed", error);
    } finally {
      finish();
      cancelButtons.forEach(([button, wasDisabled]) => {
        if (button.isConnected) button.disabled = wasDisabled;
      });
      delete form.dataset.saving;
      dialog.removeEventListener("cancel", blockCancel);
    }
  };
}

const options = (items, selected) => items.map(([value, label]) =>
  `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");

function loadDocuments(nextDocuments) {
  let revealSourceRect = null;
  if (!hasLoadedUserData) {
    if (initialLoadStartedAt) {
      const elapsed = performance.now() - initialLoadStartedAt;
      const remaining = INITIAL_LOAD_DURATION_MS - elapsed;
      if (remaining > 0) {
        pendingInitialDocuments = nextDocuments;
        if (!initialLoadTimer) {
          initialLoadTimer = window.setTimeout(() => {
            initialLoadTimer = null;
            const documentsToLoad = pendingInitialDocuments;
            pendingInitialDocuments = null;
            if (documentsToLoad) loadDocuments(documentsToLoad);
          }, remaining);
        }
        return;
      }
    }
    revealSourceRect = $(".loading-wordmark")?.getBoundingClientRect() || null;
    resetInitialLoader();
  }
  hasLoadedUserData = true;
  documents = nextDocuments;
  const settingsDocument = documents.find((document) => document.id === "settings");
  state = normalizeSettings(settingsDocument || state);
  tx = documents.filter((document) => document.id !== "settings");
  tx.sort((a, b) => (b.date + b.id).localeCompare(a.date + a.id));
  seedCachedFxRates();
  $("#add").disabled = false;
  $("#view").setAttribute("aria-busy", "false");
  render();
  if (revealSourceRect) revealHomeFromLoader(revealSourceRect);
  void refreshFxRates();
  void generateDueRecurringEntries();
}

async function saveEntry(entry) {
  const error = validateEntry(entry);
  if (error) throw new Error(error);
  const pendingWrite = repository.writeEntry(db, activeUser.uid, entry);
  if (!navigator.onLine) {
    notify("Entry saved on this device and will sync when you reconnect.", "success");
    void pendingWrite.catch((writeError) => {
      notify("Entry could not sync. Check your connection or account access.", "error");
      console.error("Offline entry sync failed", writeError);
    });
    return;
  }
  try {
    await pendingWrite;
  } catch (writeError) {
    console.error("Entry save failed", writeError);
    throw new Error(!navigator.onLine
      ? "Connection lost. Your entry could not sync yet; try saving again when you're back online."
      : "Could not save this entry. Check your connection or account access and try again.", { cause: writeError });
  }
  notify("Entry saved.", "success");
}

async function removeEntry(id) {
  const pendingWrite = repository.deleteEntry(db, activeUser.uid, id);
  if (!navigator.onLine) {
    notify("Deletion queued and will sync when you reconnect.", "success");
    void pendingWrite.catch((writeError) => {
      notify("Deletion could not sync. Check your connection or account access.", "error");
      console.error("Offline delete sync failed", writeError);
    });
    return;
  }
  try {
    await pendingWrite;
  } catch (writeError) {
    console.error("Entry deletion failed", writeError);
    throw new Error(!navigator.onLine
      ? "Connection lost. The deletion could not sync yet; try again when you're back online."
      : "Could not delete this entry. Check your connection or account access and try again.", { cause: writeError });
  }
  notify("Entry deleted.", "success");
}

async function saveSettings(nextState = state) {
  if (settingsWriteActive) throw new Error("Another settings change is still saving. Please wait a moment.");
  settingsWriteActive = true;
  const previousState = state;
  const optimisticState = normalizeSettings(nextState);
  state = optimisticState;
  notify("Saving settings…", "loading", 0);
  render();
  try {
    await repository.updateSettings(db, activeUser.uid, (current) => ({
      ...current,
      accounts: nextState.accounts,
      limit: nextState.limit,
      budgets: nextState.budgets,
      displayCurrency: nextState.displayCurrency,
      limitCurrency: nextState.limitCurrency,
      budgetsCurrency: nextState.budgetsCurrency,
      recurring: nextState.recurring,
    }));
    notify("Settings saved.", "success");
  } catch (error) {
    if (state === optimisticState) {
      state = previousState;
    }
    console.error("Settings save failed", error);
    notify("");
    throw new Error(!navigator.onLine
      ? "You're offline. Reconnect, then try saving again."
      : "Could not save these settings. Check your connection or account access and try again.", { cause: error });
  } finally {
    settingsWriteActive = false;
    render();
  }
  void refreshFxRates();
}

async function generateDueRecurringEntries() {
  if (recurringRunActive || !repository || !activeUser || !navigator.onLine) return;
  recurringRunActive = true;
  try {
    for (let count = 0; count < 100; count += 1) {
      if (!await repository.applyNextDueRecurringEntry(db, activeUser.uid, today().slice(0, 7))) break;
    }
  } catch (error) {
    console.error("Could not generate due recurring entries", error);
  } finally {
    recurringRunActive = false;
  }
}

function transactionLine(entry) {
  const sign = entry.type === "move" ? 0 : ENTRY_TYPES[entry.type]?.[1] || 0;
  const label = entry.note || (entry.type === "out" ? entry.cat : ENTRY_TYPES[entry.type]?.[0] || "Entry");
  return `<article class="entry-item"><span class="entry-icon">${ICONS.receipt}</span>
    <div class="item-copy"><b>${escapeHtml(label)}</b><small>${escapeHtml(entry.date)} · ${escapeHtml(accountName(entry.acc))}
    ${entry.to ? ` → ${escapeHtml(accountName(entry.to))} (${escapeHtml(formatMoney(entry.toAmt ?? entry.amt, state.accounts.find((account) => account.id === entry.to)?.currency || "PKR"))})` : ""}${entry.person ? ` · ${escapeHtml(entry.person)}` : ""}</small></div>
    <div class="entry-actions"><b class="item-amount ${sign > 0 ? "in" : sign < 0 ? "out" : ""}">${escapeHtml(showAmount(entry.amt, state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR"))}</b>
    <button class="secondary" type="button" data-edit="${escapeHtml(entry.id)}" aria-label="Edit ${escapeHtml(label)}">Edit</button>
    <button class="delete-entry" type="button" data-delete="${escapeHtml(entry.id)}" aria-label="Delete ${escapeHtml(label)}">Delete</button></div></article>`;
}

function openLoans() {
  const loans = {};
  tx.forEach((entry) => {
    const direction = { lend: 1, payback: 1, getback: -1, borrow: -1 }[entry.type];
    if (direction && entry.person) {
      const person = entry.person.trim();
      const currency = state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR";
      const key = `${person.toLocaleLowerCase()}_${currency}`;
      if (!loans[key]) loans[key] = { name: person, currency, amount: 0 };
      loans[key].amount += direction * entry.amt;
    }
  });
  return Object.values(loans).filter(({ amount }) => Math.abs(amount) > 0.001)
    .map(({ name, amount, currency }) => [name, amount, currency]);
}

function pageHeader(title, subtitle) {
  const isHome = title === "Overview";
  const light = isEffectiveLightTheme();
  const themeIcon = light
    ? '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>'
    : '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  return `<header class="app-topbar${isHome ? " app-topbar--home" : ""}">
    <div class="brand"><span class="brand-mark">${ICONS.wallet}</span><span><span class="brand-name">MASRUF</span><span class="brand-caption">Your money, in balance</span></span></div>
    <div class="topbar-actions"><button id="toggle-theme" class="icon-button" type="button" aria-label="${light ? "Switch to dark mode" : "Switch to light mode"}" title="${light ? "Switch to dark mode" : "Switch to light mode"}">${themeIcon}</button>
    <button id="open-tutorial" class="icon-button" type="button" aria-label="Tutorial" title="Tutorial"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.6 1.4c-.9 1.1-2.2 1.4-2.2 3.1M12 17.5h.01"/></svg></button>
    <button id="open-settings" class="icon-button${settingsView ? " is-current" : ""}" type="button" aria-label="Settings" title="Settings"${settingsView ? ' aria-current="page"' : ""}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 .99-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51.99H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg></button></div>
  </header>${isHome ? "" : `<h1 class="page-heading" tabindex="-1">${escapeHtml(title)}</h1><p class="page-subtitle">${escapeHtml(subtitle)}</p>`}`;
}

function renderSettings() {
  const accountRows = state.accounts.map((account) => {
    const currency = account.currency || "PKR";
    const status = account.archived ? "Archived" : "Active";
    return `<button class="settings-account-row" type="button" data-account="${escapeHtml(account.id)}">
    <span class="settings-account-copy"><b>${escapeHtml(account.name)}</b><small>${status} · ${escapeHtml(showAmount(balance(account), currency))}</small></span>
    <span class="account-edit-mark" aria-hidden="true">${ICONS.chevronRight}</span></button>`;
  }).join("");
  const themePref = getThemePreference();
  const themeLabel = themePref === "system" ? "System" : themePref === "light" ? "Light" : "Dark";
  const idleMinutes = privacyLock.getIdleMinutes();
  const lockParts = [];
  if (privacyLock.hasBiometrics()) lockParts.push("Face ID / Bio");
  else if (privacyLock.hasPin()) lockParts.push(`${privacyLock.getPinLength()}-digit PIN`);
  if (idleMinutes) lockParts.push(`${idleMinutes} min`);
  const lockSummary = lockParts.length ? lockParts.join(" · ") : (privacyLock.getLockOnHide() ? "On reopen" : "Off");
  return `${pageHeader("Settings", "Preferences, privacy, and account management.")}
    <button id="settings-back" class="secondary settings-back" type="button" aria-label="Back to previous screen"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5-7 7 7 7"/><path d="M8 12h12"/></svg><span>Back</span></button>
    <div class="settings-grid">
      <section class="surface-card settings-panel"><div class="section-heading"><div><h2>Accounts</h2><p>Manage balances, names, and active status.</p></div><button id="new-account" class="icon-button" type="button" aria-label="Add account">${ICONS.plus}</button></div>
        ${accountRows ? `<div class="settings-account-list">${accountRows}</div>` : `${emptyState("No accounts yet", "Add your first account to start tracking your money.")}<button id="first-account" class="primary" type="button">Create your first account</button>`}
      </section>
      <section class="surface-card settings-panel"><div class="section-heading"><div><h2>Preferences</h2><p>Things you rarely need to change.</p></div></div>
        <button id="theme-settings" class="secondary settings-action" type="button"><span>Theme</span><b>${themeLabel}</b></button>
        <button id="display-currency" class="secondary settings-action" type="button"><span>Display currency</span><b>${escapeHtml(state.displayCurrency)}</b></button>
        <button id="privacy-lock-settings" class="secondary settings-action" type="button"><span>Privacy lock</span><b>${lockSummary}</b></button>
      </section>
      <section class="surface-card settings-panel"><div class="section-heading"><div><h2>Data and backup</h2><p>Your data stays in your Firebase account.</p></div></div>
        <button id="export" class="secondary settings-action" type="button"><span>Export backup</span><span class="account-edit-mark" aria-hidden="true">${ICONS.chevronRight}</span></button>
        <button id="import" class="secondary settings-action" type="button"><span>Restore backup</span><span class="account-edit-mark" aria-hidden="true">${ICONS.chevronRight}</span></button>
        <button id="drive-backup" class="secondary settings-action" type="button">${import.meta.env.VITE_GOOGLE_CLIENT_ID ? "Back up to Google Drive" : "Google Drive backup · setup needed"}</button>
        <small>Drive backup is manual. It requests access only to files created or opened by Masruf; no Drive access token is saved.</small>
      </section>
      <section class="surface-card settings-panel"><div class="section-heading"><div><h2>Privacy and account</h2><p>Optional analytics and sign-in controls.</p></div></div>
        <button id="analytics-toggle" class="secondary settings-action" type="button">${analyticsEnabled() ? "Disable" : "Enable"} analytics</button>
        <button id="error-monitoring-toggle" class="secondary settings-action" type="button" ${import.meta.env.VITE_SENTRY_DSN ? "" : "disabled"}>${import.meta.env.VITE_SENTRY_DSN ? `${readPreference(ERROR_CONSENT_KEY) === "true" ? "Disable" : "Enable"} error reporting` : "Error reporting is not configured"}</button>
        <small>Analytics and error reporting stay off until enabled. Privacy lock activates after the selected idle time, not when the app is hidden or reloaded.</small>
        ${activeUser && !activeUser.emailVerified ? `<p class="warning" role="status">Verify your email to help secure account recovery.<button id="verify-email" class="secondary" type="button">Resend verification</button></p>` : ""}
        <button id="logout" class="danger-button settings-action" type="button">Sign out</button>
      </section>
    </div>`;
}

function openTutorial() {
  tutorialStep = 0;
  openDialog(`<section class="tutorial-dialog" aria-labelledby="tutorial-title"><p class="tutorial-progress" id="tutorial-progress" aria-live="polite"></p>
    <h2 id="tutorial-title"></h2><p id="tutorial-copy"></p><div class="tutorial-actions">
      <button id="tutorial-previous" class="secondary" type="button">Back</button>
      <button id="tutorial-next" class="primary" type="button">Next</button>
    </div><button type="button" class="text-action tutorial-close" data-close-dialog>Close tutorial</button></section>`);
  updateTutorial();
}

function updateTutorial() {
  const [title, copy] = TUTORIAL_STEPS[tutorialStep];
  $("#tutorial-progress").textContent = `Step ${tutorialStep + 1} of ${TUTORIAL_STEPS.length}`;
  $("#tutorial-title").textContent = title;
  $("#tutorial-copy").textContent = copy;
  $("#tutorial-previous").disabled = tutorialStep === 0;
  $("#tutorial-next").textContent = tutorialStep === TUTORIAL_STEPS.length - 1 ? "Finish" : "Next";
}

let addMenuCloseTimer;
function setAddMenuOpen(open) {
  const control = $("#add-control");
  const button = $("#add");
  const menu = $("#add-menu");
  if (!control || !button || !menu) return;
  clearTimeout(addMenuCloseTimer);
  button.setAttribute("aria-expanded", String(open));
  menu.setAttribute("aria-hidden", String(!open));
  menu.inert = !open;
  menu.querySelectorAll("button").forEach((item) => { item.tabIndex = open ? 0 : -1; });
  if (open) {
    menu.hidden = false;
    control.classList.remove("is-open");
    requestAnimationFrame(() => {
      if (button.getAttribute("aria-expanded") === "true") control.classList.add("is-open");
    });
  } else {
    control.classList.remove("is-open");
    addMenuCloseTimer = window.setTimeout(() => { menu.hidden = true; },
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350);
  }
}

function emptyState(title, message, icon = ICONS.empty) {
  return `<div class="empty-state">${icon}<b>${escapeHtml(title)}</b><p>${escapeHtml(message)}</p></div>`;
}

function exportMonthlyReport() {
  const entries = tx.filter((entry) => entry.date?.startsWith(reportMonth));
  const fields = ["Date", "Type", "Amount", "Currency", `Amount in ${state.displayCurrency}`, "Account", "To account", "Received amount", "Received currency", "Category", "Person", "Note"];
  const rows = entries.map((entry) => {
    const currency = state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR";
    const targetCurrency = state.accounts.find((account) => account.id === entry.to)?.currency || "";
    return [entry.date, ENTRY_TYPES[entry.type]?.[0] || entry.type, entry.amt, currency,
      convertAmount(entry.amt, currency) ?? "", accountName(entry.acc), accountName(entry.to), entry.toAmt ?? "", targetCurrency,
      entry.cat || "", entry.person || "", entry.note || ""];
  });
  const csv = [fields, ...rows].map((row) => row.map((value) => {
    const text = String(value);
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `masruf-report-${reportMonth}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify(`Monthly report for ${reportMonth} downloaded.`, "success");
}

function renderHome() {
  const month = today().slice(0, 7);
  const displayEntries = tx.map((entry) => {
    const currency = state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR";
    return { ...entry, amt: convertAmount(entry.amt, currency) };
  });
  const { spent, categories } = summarizeMonth(displayEntries, month);
  const convertedLimit = convertAmount(state.limit, state.limitCurrency || "PKR");
  const hasLimit = state.limit > 0;
  const limit = convertedLimit ?? 0;
  const progress = limit ? spent / limit : 0;
  const now = new Date();
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const spentToDate = displayEntries.filter((entry) => entry.type === "out" && entry.date?.startsWith(month) && entry.date <= today())
    .reduce((sum, entry) => sum + (Number(entry.amt) || 0), 0);
  const missingExpenseRates = tx.some((entry) => entry.type === "out" && entry.date?.startsWith(month)
    && convertAmount(entry.amt, state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR") === null);
  const monthEstimate = now.getDate() >= 5 && spentToDate > 0 ? spentToDate / now.getDate() * daysInMonth : 0;
  const accountTotals = state.accounts.map((account) => {
    const value = balance(account);
    return value === 0 ? 0 : convertAmount(value, account.currency || "PKR");
  });
  const liveTotal = accountTotals.every(Number.isFinite) ? accountTotals.reduce((sum, amount) => sum + amount, 0) : null;
  if (liveTotal !== null) writeCachedHeroBalance(activeUser?.uid, state.displayCurrency, liveTotal);
  const cachedTotal = readCachedHeroBalance(activeUser?.uid, state.displayCurrency);
  const targetTotal = liveTotal ?? cachedTotal;
  const latestRateDate = Object.values(fxRateDates).map((rate) => rate.date).sort().at(-1);
  const usingCachedRates = Object.values(fxRateDates).some((rate) => rate.stale);
  const remaining = limit - spent;
  const activeAccounts = state.accounts.filter((account) => !account.archived);
  const archivedAccounts = state.accounts.filter((account) => account.archived);
  let heroTotal;
  pendingHeroAnimation = null;
  if (targetTotal === null) {
    heroTotal = fxRatesLoading ? formatHeroTotalHtml(0, state.displayCurrency) : "Rates unavailable";
  } else {
    const fromAmount = heroCountInitialized ? heroDisplayedAmount : 0;
    if (!heroCountInitialized || Math.abs(targetTotal - heroDisplayedAmount) > 0.005) {
      heroTotal = formatHeroTotalHtml(fromAmount, state.displayCurrency);
      pendingHeroAnimation = [fromAmount, targetTotal];
    } else {
      heroTotal = formatHeroTotalHtml(targetTotal, state.displayCurrency);
    }
  }
  const rateTitle = latestRateDate
    ? `Refresh exchange rates. Reference rates as of ${latestRateDate}${usingCachedRates ? ", using saved rates while offline" : ""}`
    : "Refresh exchange rates";
  const accountCards = activeAccounts.map((account, index) =>
    `<button class="account-card" type="button" data-account="${escapeHtml(account.id)}" style="--account-color:${COLORS[index % COLORS.length]}" aria-label="Manage ${escapeHtml(account.name)}, ${escapeHtml(showAmount(balance(account), account.currency || "PKR"))}">
      <span class="account-name"><i class="account-dot"></i>
        <span>${escapeHtml(account.name)}</span></span>
      <span class="account-balance-row"><b class="account-balance">${escapeHtml(showAmount(balance(account), account.currency || "PKR"))}</b><span class="account-edit-mark" aria-hidden="true">${ICONS.chevronRight}</span></span></button>`).join("");
  const overviewCategories = categories.slice(0, 4).map(([category, amount]) => {
    const nativeBudget = Number(state.budgets[category]) || 0;
    const budget = convertAmount(nativeBudget, state.budgetsCurrency || "PKR");
    return `<div class="category-item"><span class="item-copy"><b>${escapeHtml(category)}</b>
      ${nativeBudget ? `<small>${budget === null ? "Budget conversion unavailable" : `${formatMoney(amount, state.displayCurrency)} of ${formatMoney(budget, state.displayCurrency)} budget`}</small>` : ""}</span>
      <b class="item-amount">${formatMoney(amount, state.displayCurrency)}</b></div>`;
  }).join("");
  let html = `<div class="dashboard-grid">
    <section class="dashboard-section hero-section">
      <div class="surface-card hero-card">
        <span class="eyebrow">TOTAL BALANCE · ${escapeHtml(state.displayCurrency)}</span>
        <p class="hero-total">${heroTotal}</p>
        <button id="refresh-rates" class="icon-button refresh-rates" type="button" aria-label="Refresh exchange rates" title="${escapeHtml(rateTitle)}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8.1 8.1 0 0 0-14.9-4L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8.1 8.1 0 0 0 14.9 4L21 14"/><path d="M21 20v-6h-6"/></svg></button>
        <div class="hero-divider"></div>
        <div class="hero-meta"><div class="hero-stat"><span>Spent this month</span><b>${formatMoney(spent, state.displayCurrency)}</b></div>
          ${hasLimit ? `<div class="hero-stat"><span>${convertedLimit === null ? "Monthly limit" : remaining >= 0 ? "Still available" : "Over monthly limit"}</span><b>${convertedLimit === null ? "Rate unavailable" : formatMoney(Math.abs(remaining), state.displayCurrency)}</b></div>` : ""}
        </div>
        ${!fxRatesLoading && liveTotal === null && cachedTotal !== null ? `<p class="month-estimate">Showing saved balance while exchange rates are unavailable.</p>` : ""}
        ${missingExpenseRates ? `<p class="month-estimate">Some spending is omitted because its currency rate is unavailable.</p>` : ""}
        ${!hasLimit ? `<div class="hero-footer">${monthEstimate ? `<p class="month-estimate">At this pace, you may spend about ${formatMoney(monthEstimate, state.displayCurrency)} this month.</p>` : ""}<p class="hero-no-limit"><i class="hero-no-limit-dot" aria-hidden="true"></i><span>Spending without Limits</span></p></div>` : monthEstimate ? `<p class="month-estimate">At this pace, you may spend about ${formatMoney(monthEstimate, state.displayCurrency)} this month.</p>` : ""}
        ${limit ? `<div class="limit-panel"><div class="bar" role="progressbar" aria-label="Monthly spending limit"
          aria-valuemin="0" aria-valuemax="${limit}" aria-valuenow="${Math.min(Math.max(spent, 0), limit)}" aria-valuetext="${escapeHtml(formatMoney(spent, state.displayCurrency))} spent of ${escapeHtml(formatMoney(limit, state.displayCurrency))}">
          <i style="width:${Math.min(progress, 1) * 100}%;background:${progress >= 1 ? "var(--bad)" : "var(--accent)"}"></i></div>
          <p>${progress >= 1 ? `Over your limit by ${formatMoney(spent - limit, state.displayCurrency)}` :
          `${progress >= .8 ? "Getting close. " : ""}${formatMoney(remaining, state.displayCurrency)} left · about ${formatMoney(remaining / daysLeft, state.displayCurrency)} per day`}</p>
        </div>` : ""}
      </div>
    </section>
    <section class="dashboard-section dashboard-column">
      <div>
        <div class="section-heading"><div><h2>Your accounts</h2></div>
          <button id="new-account" class="icon-button" type="button" aria-label="Add account">${ICONS.plus}</button></div>
        ${activeAccounts.length ? `<div class="account-grid">${accountCards}</div>` :
      `<div class="surface-card overview-card">${emptyState("Start with an account", "Add a cash wallet, bank account, or anything else you use. You choose the name and starting balance.")}<button id="first-account" class="primary" type="button">Create your first account</button></div>`}
        ${archivedAccounts.length ? `<details class="archived-accounts"><summary>Archived accounts (${archivedAccounts.length})</summary>${archivedAccounts.map((account) =>
          `<button class="secondary" type="button" data-account="${escapeHtml(account.id)}">${escapeHtml(account.name)} · Restore or manage</button>`).join("")}</details>` : ""}
      </div>
      <div class="surface-card overview-card">
        <div class="section-heading"><div><h2>Recurring items</h2><p>Monthly expenses and income</p></div>
          <button id="new-recurring" class="icon-button" type="button" aria-label="Add recurring item"${activeAccounts.length ? "" : " disabled"}>${ICONS.plus}</button></div>
        ${state.recurring.length ? state.recurring.map((rule) => `<div class="recurring-item"><span class="item-copy"><b>${escapeHtml(rule.note || (rule.type === "out" ? rule.cat : "Income"))}</b><small>${escapeHtml(rule.active === false ? "Paused" : `Every month on day ${rule.day}`)} · ${escapeHtml(accountName(rule.acc))}</small></span><div class="recurring-actions"><b class="item-amount">${escapeHtml(formatMoney(rule.amt, state.accounts.find((account) => account.id === rule.acc)?.currency || "PKR"))}</b><button class="secondary" type="button" data-recurring="${escapeHtml(rule.id)}">${rule.active === false ? "Resume" : "Pause"}</button><button class="delete-entry" type="button" data-recurring-delete="${escapeHtml(rule.id)}" aria-label="Delete ${escapeHtml(rule.note || (rule.type === "out" ? rule.cat : "recurring item"))}">Delete</button></div></div>`).join("") : emptyState("No recurring items", "Add a monthly expense or income to create entries automatically.")}
        <small>Masruf creates one entry per scheduled month when you open the app online. You can edit or delete generated entries in Activity.</small>
      </div>
    </section>
    <section class="dashboard-section dashboard-column overview-column">
      <div>
        <div class="section-heading"><div><h2>Quick actions</h2><p>Move money or set a spending limit</p></div></div>
        <div class="quick-actions">
          <button id="transfer" class="primary quick-action" type="button"${activeAccounts.length < 2 ? " disabled" : ""}>${ICONS.arrow}<span>Transfer money</span></button>
          <button id="hero-limit" class="secondary quick-action" type="button">${hasLimit ? "Edit monthly limit" : "Set limit"}</button>
        </div>
      </div>
      <div class="surface-card overview-card">
        <div class="section-heading"><div><h2>Spending this month</h2><p>${new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p></div></div>
        ${overviewCategories || emptyState("A fresh start", "Your spending categories will show up here as you add expenses.")}
        ${categories.length > 4 ? `<button class="text-action" type="button" data-tab="reports">See full report</button>` : ""}
      </div>
    </section>
  </div>`;
  return html;
}

function renderReports() {
  const displayEntries = tx.map((entry) => ({
    ...entry,
    amt: convertAmount(entry.amt, state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR"),
  }));
  const { spent, categories } = summarizeMonth(displayEntries, reportMonth);
  const date = new Date(`${reportMonth}-01T00:00:00`);
  const monthLabel = date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const amounts = new Map(categories);
  const reportCategories = CATEGORY_NAMES.map((category) => [category, amounts.get(category) || 0]);
  const budgetValues = Object.values(state.budgets).map((amount) => convertAmount(Number(amount) || 0, state.budgetsCurrency || "PKR"));
  const totalBudget = budgetValues.every(Number.isFinite) ? budgetValues.reduce((sum, amount) => sum + amount, 0) : null;
  const missingExpenseRates = tx.some((entry) => entry.type === "out" && entry.date?.startsWith(reportMonth)
    && convertAmount(entry.amt, state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR") === null);
  const noExpenses = !spent;
  const latestRateDate = Object.values(fxRateDates).map((rate) => rate.date).sort().at(-1);
  const usingCachedRates = Object.values(fxRateDates).some((rate) => rate.stale);
  const rateTitle = latestRateDate
    ? `Refresh exchange rates. Reference rates as of ${latestRateDate}${usingCachedRates ? ", using saved rates while offline" : ""}`
    : "Refresh exchange rates";
  return `<section class="surface-card report-card">
    <div class="report-controls">
      <button id="previous-month" class="icon-button" type="button" aria-label="Previous month">${ICONS.chevronLeft}</button>
      <b>${escapeHtml(monthLabel)}</b>
      <button id="next-month" class="icon-button" type="button" aria-label="Next month">${ICONS.chevronRight}</button>
    </div>
    <div class="report-total"><span class="eyebrow">TOTAL SPENT · ${escapeHtml(state.displayCurrency)}</span><strong>${formatMoney(spent, state.displayCurrency)}</strong>
      <small>Converted at the latest available reference rates; each transaction keeps its original currency.</small>
      ${totalBudget !== null && totalBudget ? `<small>Category budgets total ${formatMoney(totalBudget, state.displayCurrency)}</small>` : totalBudget === null ? "<small>Budget conversion is unavailable.</small>" : "<small>Set category budgets to plan your month.</small>"}
      ${missingExpenseRates ? "<small class='warning'>Some spending is omitted because its currency rate is unavailable.</small>" : ""}
    </div>
    <div class="report-actions">
      <button id="download-monthly-report" class="secondary" type="button">Download monthly report (CSV)</button>
      <button id="refresh-rates" class="icon-button refresh-rates refresh-rates--report" type="button" aria-label="Refresh exchange rates" title="${escapeHtml(rateTitle)}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8.1 8.1 0 0 0-14.9-4L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8.1 8.1 0 0 0 14.9 4L21 14"/><path d="M21 20v-6h-6"/></svg><span>Refresh rates</span></button>
    </div>
    <h2 class="section-title">By category</h2>
    ${noExpenses ? emptyState("No spending yet", "Add expenses to see your monthly category breakdown.") : ""}
    ${reportCategories.map(([category, amount]) => {
      const nativeBudget = Number(state.budgets[category]) || 0;
      const budget = convertAmount(nativeBudget, state.budgetsCurrency || "PKR");
      const ratio = budget ? amount / budget : 0;
      return `<div class="report-row"><div class="item-copy"><b>${escapeHtml(category)}</b>
        <small>${formatMoney(amount, state.displayCurrency)}${nativeBudget && budget !== null ? ` of ${formatMoney(budget, state.displayCurrency)}` : nativeBudget ? " · budget rate unavailable" : " · no budget set"}</small>
        ${budget ? `<div class="bar"><i style="width:${Math.min(ratio, 1) * 100}%;background:${ratio >= 1 ? "var(--bad)" : "var(--gold-chart)"}"></i></div>` : ""}
        </div><button class="secondary report-budget-edit" type="button" data-budget="${escapeHtml(category)}">${nativeBudget ? "Edit" : "Set"}</button></div>`;
    }).join("")}
  </section>`;
}

function render() {
  document.dispatchEvent(new CustomEvent("kharcha:set-tab", { detail: settingsView ? null : tab }));
  document.querySelectorAll("#tab-bar-fallback [data-tab]").forEach((button) => {
    if (!settingsView && button.dataset.tab === tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $("#view").setAttribute("aria-busy", String(settingsWriteActive));
  $("#add").disabled = state.accounts.every((account) => account.archived);
  const activeAccountCount = state.accounts.filter((account) => !account.archived).length;
  const transferAction = document.querySelector('#add-menu [data-entry-type="move"]');
  if (transferAction) {
    transferAction.disabled = activeAccountCount < 2;
    transferAction.title = activeAccountCount < 2 ? "Add another active account to transfer money" : "Transfer between accounts";
  }
  if (settingsView) {
    pendingHeroAnimation = null;
    $("#view-content").innerHTML = renderSettings();
  } else if (tab === "home") {
    $("#view-content").innerHTML = `${pageHeader("Overview", "Your money at a glance.")}${renderHome()}`;
    if (pendingHeroAnimation) {
      const [fromAmount, toAmount] = pendingHeroAnimation;
      pendingHeroAnimation = null;
      animateHeroBalance(fromAmount, toAmount);
    }
  } else if (tab === "history") {
    const normalizedQuery = historyQuery.trim().toLocaleLowerCase();
    const filtered = tx.filter((entry) => {
      if (historyType !== "all" && entry.type !== historyType) return false;
      if (historyAccount !== "all" && entry.acc !== historyAccount && entry.to !== historyAccount) return false;
      if (!normalizedQuery) return true;
      return [entry.note, entry.cat, entry.person, accountName(entry.acc), accountName(entry.to), entry.date]
        .some((value) => String(value || "").toLocaleLowerCase().includes(normalizedQuery));
    });
    const entries = filtered.slice(0, 200).map(transactionLine).join("");
    $("#view-content").innerHTML = `${pageHeader("Activity", "Your recent money movements.")}<section class="surface-card list-card">
      <div class="section-heading"><div><h2>All activity</h2><p>${filtered.length} matching entries${filtered.length > 200 ? " · showing latest 200" : ""}</p></div></div>
      <div class="history-filters"><input id="history-search" type="search" placeholder="Search notes, people, accounts" value="${escapeHtml(historyQuery)}" aria-label="Search transactions">
        <select id="history-type" aria-label="Filter by transaction type">${options([["all", "All types"], ...Object.entries(ENTRY_TYPES).map(([key, value]) => [key, value[0]])], historyType)}</select>
        <select id="history-account" aria-label="Filter by account">${options([["all", "All accounts"], ...state.accounts.map((account) => [account.id, account.name])], historyAccount)}</select>
      <button id="apply-history-filters" class="secondary" type="button">Apply filters</button></div>
      ${entries ? `<div class="entry-list">${entries}</div>` : emptyState("No matching activity", "Try another search or filter, or add your first entry.")}</section>`;
    $("#history-search").addEventListener("input", (event) => { historyQuery = event.currentTarget.value; });
    $("#history-type").addEventListener("change", (event) => { historyType = event.currentTarget.value; });
    $("#history-account").addEventListener("change", (event) => { historyAccount = event.currentTarget.value; });
  } else if (tab === "loans") {
    const loans = openLoans().map(([person, amount, currency]) =>
      `<article class="loan-item"><span class="loan-avatar" aria-hidden="true">${escapeHtml(person.trim().charAt(0).toUpperCase())}</span>
        <span class="item-copy"><b>${escapeHtml(person)}</b><small>${amount > 0 ? "Owes you" : "You owe"}</small></span>
        <b class="item-amount ${amount > 0 ? "in" : "out"}">${escapeHtml(showAmount(Math.abs(amount), currency))}</b></article>`).join("");
    $("#view-content").innerHTML = `${pageHeader("Loans", "Keep track of what’s owed, both ways.")}<section class="surface-card list-card">
      <div class="section-heading"><div><h2>Open balances</h2><p>Based on your loan entries</p></div></div>
      ${loans ? `<div class="loan-list">${loans}</div>` : emptyState("All settled", "Add an “I lent” or “I borrowed” entry to track a loan.")}</section>`;
  } else {
    $("#view-content").innerHTML = `${pageHeader("Your reports", "Monthly spending and category budgets.")}${renderReports()}`;
  }
  if (settingsWriteActive) $("#view-content").querySelectorAll("button").forEach((button) => { button.disabled = true; });
}

document.addEventListener("kharcha:tab", (event) => {
  if (!["home", "history", "loans", "reports"].includes(event.detail)) return;
  settingsView = false;
  tab = event.detail;
  render();
});

function addEntry(type = "out", existing = null, origin = null) {
  const accounts = state.accounts.filter((account) => !account.archived
    || account.id === existing?.acc || account.id === existing?.to)
    .map((account) => [account.id, account.name]);
  if (!accounts.length) {
    notify("Add an account before recording an entry.", "error");
    return;
  }
  const typeLabel = ENTRY_TYPES[type]?.[0] || "entry";
  ask(existing ? "Edit entry" : `Add ${typeLabel.toLowerCase()}`, `<label><small>Type</small><select name="type">${options(Object.entries(ENTRY_TYPES).map(([key, value]) => [key, value[0]]), existing?.type || type)}</select></label>
    <label><small>Amount</small><input name="amount" type="number" inputmode="decimal" min="0.00000001" max="1000000000000" step="0.00000001" placeholder="Amount" value="${existing ? escapeHtml(existing.amt) : ""}" required></label>
    <label><small>Account</small><select name="account">${options(accounts, existing?.acc || accounts[0][0])}</select></label>
    <label id="to-account"><small>To account</small><select name="to">${options(accounts, existing?.to || accounts[1]?.[0] || accounts[0][0])}</select></label>
    <label><small>Category</small><select name="category">${options(CATEGORY_NAMES.map((category) => [category, category]), existing?.cat)}</select></label>
    <label class="entry-person"><small>Person</small><input name="person" maxlength="80" placeholder="Who is this for?" value="${escapeHtml(existing?.person || "")}"></label>
    <label class="entry-date"><small>Date</small><input name="date" type="date" value="${escapeHtml(existing?.date || today())}" required></label>
    <p id="preview" aria-live="polite"></p>
    <label class="entry-note"><small>Note <span>(optional)</span></small><input name="note" maxlength="200" placeholder="Add a note" value="${escapeHtml(existing?.note || "")}"></label>`, async (values) => {
      const entry = {
        id: existing?.id || crypto.randomUUID(), type: values.type, amt: Number(values.amount),
        acc: values.account, date: values.date, note: values.note.trim(),
      };
      if (values.type === "move") {
        entry.to = values.to;
        const sourceCurrency = state.accounts.find((account) => account.id === entry.acc)?.currency || "PKR";
        const targetCurrency = state.accounts.find((account) => account.id === entry.to)?.currency || "PKR";
        if (sourceCurrency === targetCurrency) entry.toAmt = entry.amt;
        else if (existing && existing.acc === entry.acc && existing.to === entry.to && existing.amt === entry.amt) {
          entry.toAmt = existing.toAmt ?? existing.amt;
        } else {
          const rate = await fetchExchangeRate(sourceCurrency, targetCurrency);
          entry.toAmt = entry.amt * rate.rate;
        }
      }
      if (values.type === "out") entry.cat = values.category;
      if (values.person && ["lend", "getback", "borrow", "payback"].includes(values.type)) {
        entry.person = values.person.trim();
      }
      const error = validateEntry(entry);
      if (error) throw new Error(error);
      await saveEntry(entry);
    }, { origin, className: "entry-form" });

  const form = $("#dlg form");
  const sync = () => {
    const loan = ["lend", "getback", "borrow", "payback"].includes(form.type.value);
    form.type.closest("label").hidden = !existing;
    $("#to-account").hidden = form.type.value !== "move";
    form.category.closest("label").hidden = form.type.value !== "out";
    form.person.closest("label").hidden = !loan;
    form.person.required = loan;
    form.date.closest("label").classList.toggle("is-full", form.type.value === "in");
    form.amount.placeholder = `Amount (${state.accounts.find((account) => account.id === form.account.value)?.currency || "PKR"})`;
    form.to.setCustomValidity(form.type.value === "move" && form.to.value === form.account.value
      ? "Choose a different account" : "");
  };
  let previewRun = 0;
  const preview = async () => {
    const run = ++previewRun;
    const amount = Number(form.amount.value) || 0;
    const from = state.accounts.find((account) => account.id === form.account.value);
    const to = state.accounts.find((account) => account.id === form.to.value);
    if (form.type.value === "move" && from && to && from !== to) {
      const sourceCurrency = from.currency || "PKR";
      const targetCurrency = to.currency || "PKR";
      let received = amount;
      if (sourceCurrency !== targetCurrency) {
        if (existing && existing.acc === from.id && existing.to === to.id && existing.amt === amount) received = existing.toAmt ?? amount;
        else {
          $("#preview").innerHTML = `<span class="inline-loading"><span class="button-spinner" aria-hidden="true"></span> Checking the transfer rate…</span>`;
          try {
            const rate = await fetchExchangeRate(sourceCurrency, targetCurrency);
            received = amount * rate.rate;
          } catch {
            received = null;
          }
        }
      }
      if (run !== previewRun || !form.isConnected) return;
      const previousAmount = existing?.type === "move" && existing.acc === from.id ? existing.amt : 0;
      const previousReceived = existing?.type === "move" && existing.to === to.id ? (existing.toAmt ?? existing.amt) : 0;
      const nextSourceBalance = balance(from) + previousAmount - amount;
      const nextTargetBalance = balance(to) - previousReceived + (received ?? 0);
      const insufficient = nextSourceBalance < 0;
      $("#preview").innerHTML = `<small>After this transfer</small><br>${escapeHtml(from.name)}:
        <b class="${insufficient ? "out" : ""}">${escapeHtml(formatMoney(nextSourceBalance, sourceCurrency))}</b><br>
        ${escapeHtml(to.name)}: <b>${received === null ? "Rate unavailable" : escapeHtml(formatMoney(nextTargetBalance, targetCurrency))}</b>
        ${sourceCurrency !== targetCurrency ? `<br><small>Uses the latest available reference rate.</small>` : ""}
        ${insufficient ? `<br><span class="out">${escapeHtml(from.name)} may not have enough.</span>` : ""}`;
    } else $("#preview").textContent = "";
  };
  form.oninput = form.onchange = () => { sync(); preview(); };
  sync();
  preview();
}

async function setAnalyticsConsent(enabled, announce = true) {
  if (enabled) {
    if (!writePreference(ANALYTICS_CONSENT_KEY, "true")) throw new Error("Browser storage is unavailable, so analytics consent could not be saved.");
    try {
      const { getAnalytics, isSupported, logEvent } = await import("firebase/analytics");
      if (await isSupported()) {
        analytics = getAnalytics(app);
        logEvent(analytics, "app_open");
      }
    } catch (error) {
      console.error("Firebase Analytics initialization failed", error);
    }
    if (announce) notify("Analytics enabled on this device.", "success");
  } else {
    clearPreference(ANALYTICS_CONSENT_KEY);
    if (analytics) {
      const { setAnalyticsCollectionEnabled } = await import("firebase/analytics");
      setAnalyticsCollectionEnabled(analytics, false);
      analytics = null;
    }
    if (announce) notify("Analytics disabled.", "success");
  }
  render();
}

async function setErrorMonitoringConsent(enabled) {
  if (!import.meta.env.VITE_SENTRY_DSN) {
    notify("Error monitoring is not configured for this deployment.", "error");
    return;
  }
  if (enabled) {
    if (!writePreference(ERROR_CONSENT_KEY, "true")) throw new Error("Browser storage is unavailable, so error reporting consent could not be saved.");
    try {
      sentrySdk = await import("@sentry/browser");
      sentrySdk.init({
        dsn: import.meta.env.VITE_SENTRY_DSN,
        sendDefaultPii: false,
        beforeSend(event) {
          if (event.request) {
            event.request.url = window.location.origin;
            delete event.request.cookies;
            delete event.request.headers;
          }
          return event;
        },
      });
      notify("Error reporting enabled on this device.", "success");
    } catch (error) {
      clearPreference(ERROR_CONSENT_KEY);
      sentrySdk = null;
      notify("Could not enable error reporting.", "error");
      console.error("Error monitoring initialization failed", error);
    }
  } else {
    clearPreference(ERROR_CONSENT_KEY);
    if (sentrySdk) {
      await sentrySdk.close(2000);
      sentrySdk = null;
    }
    notify("Error reporting disabled.", "success");
  }
  render();
}

function createBackup() {
  return {
    format: "masruf-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: state,
    entries: tx,
  };
}

function exportBackup() {
  const backup = createBackup();
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `masruf-${today()}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify("Backup downloaded.", "success");
}

async function backUpToGoogleDrive() {
  try {
    const file = await uploadBackupToGoogleDrive(import.meta.env.VITE_GOOGLE_CLIENT_ID, createBackup());
    notify(`Backup saved to Google Drive as ${file.name}.`, "success");
  } catch (error) {
    notify(error.message || "Could not back up to Google Drive.", "error");
    console.error("Google Drive backup failed", error);
  }
}

async function importBackup(button) {
  if (!navigator.onLine) {
    notify("Connect to the internet before restoring a backup.", "error");
    return;
  }
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "application/json,.json";
  notify("Choose the backup file you want to restore.");
  picker.onchange = async () => {
    const file = picker.files?.[0];
    if (!file) {
      notify("No backup selected. Nothing was changed.");
      return;
    }
    await runButtonAction(button, "Restoring backup…", async () => {
      try {
        notify("Checking your backup…");
        if (file.size > 2_000_000) throw new Error("Backup files must be smaller than 2 MB.");
        const backup = JSON.parse(await file.text());
        const validationError = validateBackup(backup);
        if (validationError) throw new Error(validationError);
        const currentEntryCount = documents.filter((item) => item.id !== "settings").length;
        if (!window.confirm(`Restore ${backup.entries.length} entries and replace ${currentEntryCount} current entries and all account and budget settings? A copy of your current data will download first.`)) {
          notify("Restore cancelled. Your data is unchanged.");
          return;
        }
        exportBackup();
        notify("Restoring your backup…");
        await repository.restoreBackup(db, activeUser.uid, backup, documents);
        notify("Backup restored.", "success");
      } catch (error) {
        notify(error.message || "Could not restore that backup.", "error");
        console.error("Backup restore failed", error);
      }
    });
  };
  picker.click();
}

function showSignIn() {
  $("#view").setAttribute("aria-busy", "false");
  $("#view-content").innerHTML = `<section id="login-shell">
    <div class="surface-card auth-card">
      <span class="brand-mark">${ICONS.wallet}</span>
      <h1>Masruf</h1>
      <p>A little more clarity, every day.</p>
      <form id="login">
        <label>Email address<input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" placeholder="At least 6 characters" minlength="6" required></label>
        <button class="primary" type="submit" name="mode" value="login">Sign in</button>
        <button class="secondary" type="submit" name="mode" value="new">Create an account</button>
        <button class="secondary" type="button" id="google-signin">${ICONS.google}<span>Continue with Google</span></button>
        <button class="text-action" type="button" id="reset-password">Forgot password?</button>
        <p id="message" role="status" aria-live="polite"></p>
      </form>
    </div>
  </section>`;
  $("#login").onsubmit = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email"));
    const password = String(formData.get("password"));
    const submitter = event.submitter || event.currentTarget.querySelector('[type="submit"]');
    const message = $("#message");
    if (submitter.disabled) return;
    const finish = beginAuthBusy(submitter, submitter.value === "new" ? "Creating account…" : "Signing in…");
    message.textContent = submitter.value === "new" ? "Creating your account…" : "Signing in…";
    try {
      if (submitter.value === "new") {
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await sendEmailVerification(credential.user);
        message.textContent = "Account created. A verification email has been sent.";
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (error) {
      message.textContent = `Could not ${submitter.value === "new" ? "create your account" : "sign in"} (${error.code}). Check your details and connection.`;
      console.error("Authentication failed", error);
    } finally {
      finish();
    }
  };
}

function openPinSetupDialog() {
  ask(privacyLock.hasPin() ? "Change PIN passcode" : "Set PIN passcode",
    `<label><small>Enter a 4-digit or 6-digit numeric PIN</small><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" placeholder="4 or 6 digits" required></label>
     <label><small>Confirm PIN</small><input name="confirm" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="new-password" placeholder="Re-enter PIN" required></label>
     <small>Your PIN is hashed and stored only on this device. You can always fall back to your account password.</small>`,
    async (values) => {
      const pin = String(values.pin ?? "").trim();
      const confirm = String(values.confirm ?? "").trim();
      if (!/^\d{4}$|^\d{6}$/.test(pin)) throw new Error("Enter a 4-digit or 6-digit numeric PIN.");
      if (pin !== confirm) throw new Error("PINs do not match.");
      await privacyLock.setPin(pin);
      render();
      notify("PIN passcode saved.", "success");
    });
}

function openPrivacyLockDialog() {
  const hasPin = privacyLock.hasPin();
  const hasBio = privacyLock.hasBiometrics();
  const bioSupported = privacyLock.isBiometricsSupported();
  ask("Privacy lock",
    `<label><small>Lock after inactivity</small><select name="minutes">${options([["0", "Off"], ["1", "1 minute"], ["5", "5 minutes"], ["15", "15 minutes"]], String(privacyLock.getIdleMinutes()))}</select></label>
     <label class="privacy-checkbox-row"><input type="checkbox" name="lockOnHide" ${privacyLock.getLockOnHide() ? "checked" : ""}><span>Lock when switching apps or reopening</span></label>
     <div class="privacy-settings-section">
       <div class="privacy-settings-row">
         <span><b>PIN passcode</b><small>${hasPin ? `${privacyLock.getPinLength()}-digit PIN active on this device` : "Unlock quickly with a 4 or 6 digit PIN"}</small></span>
       </div>
       <div class="privacy-settings-actions">
         <button id="set-pin-btn" class="secondary" type="button">${hasPin ? "Change PIN" : "Set PIN"}</button>
         ${hasPin ? '<button id="remove-pin-btn" class="danger-button" type="button">Remove PIN</button>' : ""}
       </div>
     </div>
     <div class="privacy-settings-section">
       <div class="privacy-settings-row">
         <span><b>Face ID / Fingerprint</b><small>${hasBio ? "Enabled on this device" : bioSupported ? (hasPin ? "Ready to enable" : "Set a PIN first to enable biometrics") : "Requires HTTPS and a supported device"}</small></span>
       </div>
       <div class="privacy-settings-actions">
         ${hasBio
           ? '<button id="toggle-bio-btn" class="danger-button" type="button">Disable Face ID / Fingerprint</button>'
           : `<button id="toggle-bio-btn" class="secondary" type="button" ${bioSupported && hasPin ? "" : "disabled"}>Enable Face ID / Fingerprint</button>`}
       </div>
     </div>`,
    async (values) => {
      privacyLock.setIdleMinutes(values.minutes);
      privacyLock.setLockOnHide(Boolean(values.lockOnHide));
      render();
      notify("Privacy lock updated.", "success");
    });
  const dialog = $("#dlg");
  dialog.querySelector("#set-pin-btn")?.addEventListener("click", () => openPinSetupDialog());
  dialog.querySelector("#remove-pin-btn")?.addEventListener("click", () => {
    privacyLock.removePin();
    render();
    openPrivacyLockDialog();
    notify("PIN passcode removed.", "success");
  });
  dialog.querySelector("#toggle-bio-btn")?.addEventListener("click", async (event) => {
    const btn = event.currentTarget;
    const errorEl = dialog.querySelector(".form-error");
    if (errorEl) errorEl.textContent = "";
    if (privacyLock.hasBiometrics()) {
      privacyLock.disableBiometrics();
      render();
      openPrivacyLockDialog();
      notify("Face ID / Fingerprint disabled.", "success");
      return;
    }
    try {
      await runButtonAction(btn, "Verifying…", () => privacyLock.enableBiometrics());
      render();
      openPrivacyLockDialog();
      notify("Face ID / Fingerprint enabled!", "success");
    } catch (error) {
      if (errorEl) errorEl.textContent = error?.message || "Could not enable biometrics.";
    }
  });
}

document.addEventListener("click", async (event) => {
  if ($("#add")?.getAttribute("aria-expanded") === "true" && !event.target.closest("#add-control")) {
    setAddMenuOpen(false);
  }
  const button = event.target.closest("button");
  if (event.target.closest("[data-close-dialog]")) $("#dlg").close();
  if (!button) return;
  if (button.dataset.tab) {
    tab = button.dataset.tab;
    settingsView = false;
    render();
  }
  if (button.id === "open-settings") {
    settingsView = true;
    render();
    $("#view-content .page-heading")?.focus({ preventScroll: true });
  }
  if (button.id === "settings-back") {
    settingsView = false;
    render();
    $("#open-settings")?.focus({ preventScroll: true });
  }
  if (button.id === "toggle-theme") {
    switchThemeWithRipple(isEffectiveLightTheme() ? "dark" : "light", button, event);
  }
  if (button.id === "open-tutorial") openTutorial();
  if (button.id === "tutorial-previous" && tutorialStep > 0) {
    tutorialStep -= 1;
    updateTutorial();
  }
  if (button.id === "tutorial-next") {
    if (tutorialStep >= TUTORIAL_STEPS.length - 1) $("#dlg").close();
    else {
      tutorialStep += 1;
      updateTutorial();
    }
  }
  if (button.id === "add") setAddMenuOpen(button.getAttribute("aria-expanded") !== "true");
  if (button.dataset.entryType) {
    const origin = button.getBoundingClientRect();
    setAddMenuOpen(false);
    addEntry(button.dataset.entryType, null, origin);
  }
  if (button.id === "new-recurring") {
    const accounts = state.accounts.filter((account) => !account.archived);
    if (state.recurring.length >= 100) {
      notify("You can have up to 100 recurring items. Delete one before adding another.", "error");
      return;
    }
    if (accounts.length) ask("Monthly recurring item", `<label><small>Type</small><select name="type">${options([["out", "Expense"], ["in", "Income"]], "out")}</select></label>
      <label><small>Amount (${escapeHtml(accounts[0].currency || "PKR")})</small><input name="amount" type="number" inputmode="decimal" min="0.00000001" max="1000000000000" step="0.00000001" placeholder="Amount" required></label>
      <label><small>Account</small><select name="account">${options(accounts.map((account) => [account.id, account.name]), accounts[0].id)}</select></label>
      <label><small>Day of month (1–28)</small><input name="day" type="number" min="1" max="28" value="1" required></label>
      <label class="recurring-category"><small>Expense category</small><select name="category">${options(CATEGORY_NAMES.map((category) => [category, category]), CATEGORY_NAMES[0])}</select></label>
      <label><small>Name</small><input name="note" maxlength="200" placeholder="e.g. rent, salary" required></label>`, async (values) => {
      const rule = { id: crypto.randomUUID(), type: values.type, amt: Number(values.amount), acc: values.account,
        day: Number(values.day), nextMonth: today().slice(0, 7), note: values.note.trim(), active: true,
        ...(values.type === "out" ? { cat: values.category } : {}) };
      const [year, month, day] = today().split("-").map(Number);
      if (day > rule.day) {
        const date = new Date(year, month, 1);
        rule.nextMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      }
      if (!Number.isFinite(rule.amt) || rule.amt <= 0) throw new Error("Enter an amount greater than zero.");
      if (!Number.isInteger(rule.day) || rule.day < 1 || rule.day > 28) throw new Error("Choose a day from 1 to 28.");
      if (!rule.note) throw new Error("Enter a name for this recurring item.");
      await saveSettings({ ...state, recurring: [...state.recurring, rule] });
    });
    const recurringForm = $("#dlg form");
    const recurringType = recurringForm?.elements.type;
    const recurringAccount = recurringForm?.elements.account;
    const recurringCategory = recurringForm?.querySelector(".recurring-category");
    const recurringAmountLabel = recurringForm?.querySelector('input[name="amount"]')?.closest("label")?.querySelector("small");
    const syncRecurringFields = () => {
      if (recurringCategory) recurringCategory.hidden = recurringType.value !== "out";
      const account = state.accounts.find((item) => item.id === recurringAccount.value);
      if (account && recurringAmountLabel) recurringAmountLabel.textContent = `Amount (${account.currency || "PKR"})`;
    };
    recurringType?.addEventListener("change", syncRecurringFields);
    recurringAccount?.addEventListener("change", syncRecurringFields);
    syncRecurringFields();
  }
  if (button.id === "retry-load") window.location.reload();
  if (button.id === "apply-history-filters") {
    historyQuery = $("#history-search").value;
    historyType = $("#history-type").value;
    historyAccount = $("#history-account").value;
    render();
  }
  if (button.id === "logout") {
    await runButtonAction(button, "Signing out…", async () => {
      try { await signOut(auth); }
      catch { throw new Error("Could not sign out. Check your connection and try again."); }
    });
  }
  if (button.id === "transfer") addEntry("move");
  if (button.id === "display-currency") ask("Display currency",
    `<label><small>Choose a currency code (for example PKR, USD, EUR, or USDT)</small><input name="currency" maxlength="5" pattern="[A-Za-z0-9]{3,5}" value="${escapeHtml(state.displayCurrency)}" required></label>
     <small>Conversions use the latest available reference rate. Original account and transaction amounts remain unchanged.</small>`,
    async (values) => {
      const currency = values.currency.trim().toUpperCase();
      if (!/^[A-Z0-9]{3,5}$/.test(currency)) throw new Error("Enter a three to five character currency code.");
      await saveSettings({ ...state, displayCurrency: currency });
    });
  if (button.id === "theme-settings") ask("Theme", `<label><small>Appearance</small><select name="theme">${options([["system", "System (automatic)"], ["light", "Light"], ["dark", "Dark"]], getThemePreference())}</select></label>
    <small>Choose Light or Dark anytime, or follow your device setting automatically.</small>`, async (values) => {
    switchThemeWithRipple(values.theme, button);
    notify("Theme updated.", "success");
  });
  if (button.id === "privacy-lock-settings") openPrivacyLockDialog();
  if (button.id === "hero-limit") {
    const convertedLimit = convertAmount(state.limit, state.limitCurrency || "PKR");
    const limitInputCurrency = convertedLimit === null ? (state.limitCurrency || "PKR") : state.displayCurrency;
    const prefillLimit = state.limit > 0 ? (convertedLimit ?? state.limit) : "";
    ask("Monthly spending limit",
    `<label><small>Amount in ${escapeHtml(limitInputCurrency)}. Leave blank or 0 to turn off.</small><input name="limit" type="number" inputmode="decimal" min="0" max="1000000000000" step="0.00000001" value="${prefillLimit}" placeholder="0"></label>`,
    async (values) => {
      const raw = String(values.limit ?? "").trim();
      const limit = raw === "" ? 0 : Number(raw);
      if (!Number.isFinite(limit) || limit < 0) throw new Error("Enter a non-negative limit.");
      await saveSettings({ ...state, limit, limitCurrency: limitInputCurrency });
    });
  }
  if (["new-account", "first-account"].includes(button.id)) {
    ask("New account",
    `<label><small>Search Pakistani banks &amp; wallets</small><input id="bank-search" type="search" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="bank-search-results" placeholder="Search Pakistani banks & wallets"></label>
     <ul id="bank-search-results" class="bank-search-results" role="listbox" aria-label="Pakistani banks and wallets" hidden></ul>
     <button id="account-name-mode" class="text-action" type="button">Use a custom account name</button>
     <label><small id="account-name-label">Selected bank or wallet</small><input id="account-name" name="name" maxlength="60" placeholder="Select a Pakistani bank or wallet" required readonly></label>
     <label><small>Currency code</small><input name="currency" maxlength="5" pattern="[A-Za-z0-9]{3,5}" value="PKR" required></label>
     <label><small>Starting balance</small><input name="balance" type="number" inputmode="decimal" min="-1000000000000" max="1000000000000" step="0.00000001" value="" placeholder="0"></label>`,
    async (values) => {
      const name = values.name.trim();
      if (!name) throw new Error("Choose a bank or wallet, or enter a custom account name.");
      if (state.accounts.length >= MAX_ACCOUNTS) throw new Error(`You can add up to ${MAX_ACCOUNTS} accounts.`);
      const currency = values.currency.trim().toUpperCase();
      if (!/^[A-Z0-9]{3,5}$/.test(currency)) throw new Error("Enter a three to five character currency code.");
      const rawBalance = String(values.balance ?? "").trim();
      const start = rawBalance === "" ? 0 : Number(rawBalance);
      if (!Number.isFinite(start)) throw new Error("Enter a valid starting balance.");
      await saveSettings({ ...state, accounts: [...state.accounts, { id: crypto.randomUUID(), name, currency, start }] });
    });
    setupBankDirectorySearch();
  }
  if (button.dataset.archiveAccount) {
    const account = state.accounts.find((item) => item.id === button.dataset.archiveAccount);
    if (account && !account.archived && window.confirm(`Archive ${account.name}? Its balance and history will be kept, and it will be hidden from new entries.`)) {
      await runButtonAction(button, "Archiving…", async () => {
        await saveSettings({
          ...state,
          accounts: state.accounts.map((item) => item.id === account.id ? { ...item, archived: true } : item),
          recurring: state.recurring.map((rule) => rule.acc === account.id ? { ...rule, active: false } : rule),
        });
        if ($("#dlg").open) $("#dlg").close();
      });
    }
  }
  if (button.dataset.deleteAccount) {
    const account = state.accounts.find((item) => item.id === button.dataset.deleteAccount);
    const hasHistory = account && tx.some((entry) => entry.acc === account.id || entry.to === account.id);
    if (account && !hasHistory && Math.abs(balance(account)) < 0.000001
      && window.confirm(`Permanently delete ${account.name}? This empty account has no transactions and cannot be restored.`)) {
      await runButtonAction(button, "Deleting…", async () => {
        await saveSettings({ ...state, accounts: state.accounts.filter((item) => item.id !== account.id) });
        if ($("#dlg").open) $("#dlg").close();
      });
    }
  }
  if (button.dataset.account) {
    const account = state.accounts.find((item) => item.id === button.dataset.account);
    if (account) {
      const accountHasEntries = tx.some((entry) => entry.acc === account.id || entry.to === account.id);
      const canDelete = !accountHasEntries && Math.abs(balance(account)) < 0.000001;
      const canArchive = !account.archived;
      const currencyLocked = accountHasEntries || account.start !== 0;
      ask(`Manage ${account.name}`, `<label><small>Account name</small><input name="name" maxlength="60" value="${escapeHtml(account.name)}" required></label>
      <label><small>Currency code${currencyLocked ? " (locked after money is recorded)" : ""}</small><input name="currency" maxlength="5" pattern="[A-Za-z0-9]{3,5}" value="${escapeHtml(account.currency || "PKR")}" ${currencyLocked ? "disabled" : "required"}></label>
      <label><small>Money in it right now (${escapeHtml(account.currency || "PKR")})</small>
      <input name="balance" type="number" inputmode="decimal" min="-1000000000000" max="1000000000000" step="any" value="${balance(account) === 0 ? "" : balance(account)}" placeholder="0"></label>
      <label><small>Account status</small><select name="archived"><option value="false"${account.archived ? "" : " selected"}>Active</option><option value="true"${account.archived ? " selected" : ""}>Archived (hidden from new entries)</option></select></label>
      <small>${accountHasEntries ? "This account has history. Archive it to keep old entries and balances intact." : Math.abs(balance(account)) >= 0.000001 ? "This account still has a balance. Archive it to keep that amount in your total." : "This account is empty and has no transactions, so you can permanently delete it."}</small>
      ${canArchive ? `<button class="secondary" type="button" data-archive-account="${escapeHtml(account.id)}">Archive account</button>` : ""}
      ${canDelete ? `<button class="danger-button" type="button" data-delete-account="${escapeHtml(account.id)}">Delete empty account</button>` : ""}`,
    async (values) => {
      const rawBalance = String(values.balance ?? "").trim();
      const amount = rawBalance === "" ? 0 : Number(rawBalance);
      if (!values.name.trim()) throw new Error("Account name is required.");
      if (!Number.isFinite(amount)) throw new Error("Enter a valid balance.");
      const currency = currencyLocked ? account.currency || "PKR" : values.currency.trim().toUpperCase();
      if (!/^[A-Z0-9]{3,5}$/.test(currency)) throw new Error("Enter a three to five character currency code.");
      const moved = calculateBalance(account, tx) - account.start;
      await saveSettings({
        ...state,
        accounts: state.accounts.map((item) => item.id === account.id
          ? { ...item, currency, name: values.name.trim(), archived: values.archived === "true", start: amount - moved }
          : item),
        recurring: values.archived === "true"
          ? state.recurring.map((rule) => rule.acc === account.id ? { ...rule, active: false } : rule)
          : state.recurring,
      });
    });
    }
  }
  if (button.dataset.edit) {
    const entry = tx.find((item) => item.id === button.dataset.edit);
    if (entry) addEntry(entry.type, entry);
  }
    if (button.dataset.recurring) {
    const recurring = state.recurring.map((rule) => rule.id === button.dataset.recurring
      ? { ...rule, active: rule.active === false } : rule);
    await runButtonAction(button, "Updating schedule…", () => saveSettings({ ...state, recurring }));
  }
  if (button.dataset.recurringDelete) {
    const rule = state.recurring.find((item) => item.id === button.dataset.recurringDelete);
    if (!rule || !window.confirm(`Delete the recurring item “${rule.note || rule.cat || "Monthly item"}”? Past entries will stay in your history.`)) return;
    await runButtonAction(button, "Removing schedule…", () => saveSettings({
      ...state, recurring: state.recurring.filter((rule) => rule.id !== button.dataset.recurringDelete),
    }));
  }
  if (button.dataset.delete) {
    if (button.dataset.confirmed) {
      await runButtonAction(button, "Deleting…", async () => {
        await removeEntry(button.dataset.delete);
      });
    } else {
      button.dataset.confirmed = "true";
      button.textContent = "Tap again to delete";
      button.classList.add("is-confirming");
    }
  }
  if (button.dataset.budget) {
    const category = button.dataset.budget;
    const oldAmount = Number(state.budgets[category]) || 0;
    const budgetCurrency = state.budgetsCurrency || "PKR";
    const convertedOldAmount = convertAmount(oldAmount, budgetCurrency);
    const prefillBudget = oldAmount > 0 ? (convertedOldAmount ?? "") : "";
    ask(`${category} monthly budget`,
      `<label><small>Budget in ${escapeHtml(state.displayCurrency)}. Leave blank or 0 to remove it.</small><input name="amount" type="number" inputmode="decimal" min="0" max="1000000000000" step="0.00000001" value="${prefillBudget}" placeholder="0"></label>`,
      async (values) => {
        const raw = String(values.amount ?? "").trim();
        const amount = raw === "" ? 0 : Number(raw);
        if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter a non-negative amount.");
        const budgets = {};
        for (const [name, existingAmount] of Object.entries(state.budgets)) {
          const converted = convertAmount(Number(existingAmount) || 0, budgetCurrency);
          if (converted === null) throw new Error("Could not convert your existing budgets. Refresh exchange rates and try again; no budgets were changed.");
          budgets[name] = converted;
        }
        if (amount === 0) delete budgets[category];
        else budgets[category] = amount;
        await saveSettings({ ...state, budgets, budgetsCurrency: state.displayCurrency });
      });
  }
  if (button.id === "previous-month" || button.id === "next-month") {
    const delta = button.id === "previous-month" ? -1 : 1;
    const date = new Date(`${reportMonth}-01T00:00:00`);
    date.setMonth(date.getMonth() + delta);
    reportMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    render();
  }
  if (button.id === "export") exportBackup();
  if (button.id === "drive-backup") {
    await runButtonAction(button, "Backing up…", backUpToGoogleDrive);
  }
  if (button.id === "download-monthly-report") exportMonthlyReport();
  if (button.id === "refresh-rates") {
    await runButtonAction(button, "Refreshing exchange rates…", async () => {
      notify("Refreshing exchange rates…");
      await refreshFxRates();
      notify(Object.values(fxRateDates).some((rate) => rate.stale)
        ? "Showing saved rates. Reconnect to refresh them."
        : "Exchange rates refreshed.", "success");
    }, "Could not refresh exchange rates. Try again when you’re online.", true);
  }
  if (button.id === "import") await importBackup(button);
  if (button.id === "analytics-toggle") {
    await runButtonAction(button, "Updating analytics…", () => setAnalyticsConsent(!analyticsEnabled()));
  }
  if (button.id === "error-monitoring-toggle") {
    await runButtonAction(button, "Updating error reporting…", () =>
      setErrorMonitoringConsent(readPreference(ERROR_CONSENT_KEY) !== "true"));
  }
  if (button.id === "reset-password") {
    const email = $("#login [name=email]").value.trim();
    if (!email) {
      $("#message").textContent = "Enter your email address first.";
      return;
    }
    const message = $("#message");
    const finish = beginAuthBusy(button, "Sending reset instructions…");
    message.textContent = "Sending password reset instructions…";
    try {
      await sendPasswordResetEmail(auth, email);
      message.textContent = "If an account exists for this address, a password reset email has been sent.";
    } catch {
      message.textContent = "Could not send a password reset email. Check the email and try again.";
    } finally {
      finish();
    }
  }
  if (button.id === "google-signin") {
    const message = $("#message");
    const finish = beginAuthBusy(button, "Opening Google sign-in…");
    message.textContent = "Opening Google sign-in…";
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      if (error.code === "auth/popup-closed-by-user") {
        message.textContent = "Google sign-in was closed before it finished. Try again.";
      } else if (error.code === "auth/popup-blocked") {
        message.textContent = "Your browser blocked the Google sign-in popup. Allow popups for this site and try again.";
      } else if (error.code === "auth/cancelled-popup-request") {
        message.textContent = "Another Google sign-in is already in progress. Try again.";
      } else {
        message.textContent = "Could not sign in with Google. Check your connection and try again.";
      }
      console.error("Google sign-in failed", error);
    } finally {
      finish();
    }
  }
  if (button.id === "verify-email" && activeUser) {
    await runButtonAction(button, "Sending verification…", async () => {
      try {
        await sendEmailVerification(activeUser);
        notify("Verification email sent.", "success");
      } catch {
        throw new Error("Could not send verification email. Try again later.");
      }
    });
  }
});

document.addEventListener("input", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "number") return;
  if (/^(-?)0+(\d)/.test(input.value)) {
    input.value = input.value.replace(/^(-?)0+(\d)/, "$1$2");
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || $("#add")?.getAttribute("aria-expanded") !== "true") return;
  setAddMenuOpen(false);
  $("#add").focus();
});

if (!auth) {
  $("#view-content").textContent = "Firebase is not configured. Update src/firebase-config.js, then reload.";
} else {
  onAuthStateChanged(auth, async (user) => {
    unsubscribe?.();
    unsubscribe = null;
    resetInitialLoader();
    resetHeroBalanceAnimation();
    activeUser = user;
    hasLoadedUserData = false;
    settingsWriteActive = false;
    privacyLock.setUser(user);
    db = null;
    repository = null;
    state = createDefaultSettings();
    tx = [];
    documents = [];
    fxRates = {};
    fxRateDates = {};
    tab = "home";
    settingsView = false;
    document.dispatchEvent(new CustomEvent("kharcha:set-tab", { detail: tab }));
    reportMonth = today().slice(0, 7);
    $("#add").disabled = true;
    if ($("#dlg").open && !privacyLock.locked) $("#dlg").close();
    $(".bottom-dock").hidden = true;
    if (!user) {
      showSignIn();
      return;
    }
    void mountLiquidTabBar();
    if (import.meta.env.VITE_GOOGLE_CLIENT_ID) {
      void prepareGoogleDriveBackup().catch((error) => console.error("Google Drive setup did not load", error));
    }
    $("#view").setAttribute("aria-busy", "true");
    initialLoadStartedAt = performance.now();
    if (!$(".loading-wordmark")) {
      $("#view-content").innerHTML = loadingState();
    }
    try {
      const [database, repositoryModule] = await Promise.all([
        getDatabase(),
        import("./firestore-repository.js"),
      ]);
      if (activeUser?.uid !== user.uid) return;
      db = database;
      repository = repositoryModule;
      unsubscribe = repository.subscribeToUserData(db, user.uid, loadDocuments, (error) => {
        if (hasLoadedUserData) {
          notify("Live updates paused. Your loaded data is still available.", "error", 7000);
          console.error("Firestore snapshot stopped after data loaded", error);
          return;
        }
        resetInitialLoader();
        $("#view").setAttribute("aria-busy", "false");
        $("#view-content").innerHTML = loadFailure("Could not load your money. Check your connection or account access, then try again.");
        console.error("Firestore snapshot failed", error);
      });
    } catch (error) {
      resetInitialLoader();
      $("#view").setAttribute("aria-busy", "false");
      $("#view-content").innerHTML = loadFailure("Could not connect to your data. Check your connection, then try again.");
      console.error("Firestore initialization failed", error);
    }
  });
}

window.addEventListener("online", () => {
  notify("Back online.", "success");
  void refreshFxRates();
});
window.addEventListener("offline", () => notify("You are offline. Changes may sync when you reconnect.", "error"));
if (!navigator.onLine) notify("You are offline. Cached data may be available.", "error");
if (analyticsEnabled()) void setAnalyticsConsent(true, false);
if (readPreference(ERROR_CONSENT_KEY) === "true") void setErrorMonitoringConsent(true);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((error) =>
      console.error("Service worker registration failed", error));
  });
}
