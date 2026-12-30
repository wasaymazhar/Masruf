import "./privacy-lock.css";
import {
  EmailAuthProvider, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, signOut,
} from "firebase/auth";

const IDLE_MINUTES_KEY = "masruf-privacy-lock-minutes";
const LOCK_ON_HIDE_KEY = "masruf-privacy-lock-on-hide";
const PIN_KEY_PREFIX = "masruf-pin-v1:";
const BIO_KEY_PREFIX = "masruf-bio-v1:";
const DEFAULT_IDLE_MINUTES = 5;
const VALID_IDLE_MINUTES = [0, 1, 5, 15];

function setLockButtonBusy(button, label) {
  const previous = button.innerHTML;
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  button.innerHTML = `<span class="button-spinner" aria-hidden="true"></span><span>${label}</span>`;
  return () => {
    if (!button.isConnected) return;
    button.innerHTML = previous;
    button.disabled = false;
    button.removeAttribute("aria-busy");
  };
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hashPin(pin, saltBytes) {
  const encoded = new TextEncoder().encode(pin);
  const combined = new Uint8Array(saltBytes.length + encoded.length);
  combined.set(saltBytes);
  combined.set(encoded, saltBytes.length);
  const digest = await crypto.subtle.digest("SHA-256", combined);
  return bytesToBase64Url(new Uint8Array(digest));
}

export class PrivacyLockController {
  constructor(auth, dialog) {
    this.auth = auth;
    this.dialog = dialog;
    this.lockDialog = document.createElement("dialog");
    this.lockDialog.id = "privacy-lock-dialog";
    document.body.append(this.lockDialog);
    this.user = null;
    this.timer = null;
    this.locked = false;
    this.suppressAutoLock = false;
    this.hasLockedInitialSession = false;
    this.pinEntry = "";
    this.showingFallback = false;
    this.onActivity = () => this.arm();
    this.onVisibilityChange = () => {
      if (document.visibilityState === "hidden" && this.user && !this.locked && !this.suppressAutoLock && this.getLockOnHide()) {
        this.lock();
      }
    };
    this.onKeyDown = (event) => {
      if (!this.locked || this.showingFallback || !this.hasPin()) return;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        this.handlePinDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        this.handlePinBackspace();
      }
    };
    this.onCancel = (event) => {
      if (this.locked) event.preventDefault();
    };
    this.lockDialog.addEventListener("cancel", this.onCancel);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("keydown", this.onKeyDown);
    ["pointerdown", "keydown", "wheel", "touchstart"].forEach((type) =>
      window.addEventListener(type, this.onActivity, { passive: true }));
  }

  getIdleMinutes() {
    let stored;
    try { stored = localStorage.getItem(IDLE_MINUTES_KEY); }
    catch { return DEFAULT_IDLE_MINUTES; }
    if (stored === null) return DEFAULT_IDLE_MINUTES;
    const value = Number(stored);
    return VALID_IDLE_MINUTES.includes(value) ? value : DEFAULT_IDLE_MINUTES;
  }

  setIdleMinutes(value) {
    const minutes = Number(value);
    if (!VALID_IDLE_MINUTES.includes(minutes)) throw new Error("Choose 1, 5, or 15 minutes, or turn the lock off.");
    try { localStorage.setItem(IDLE_MINUTES_KEY, String(minutes)); }
    catch { throw new Error("Browser storage is unavailable, so this preference could not be saved."); }
    this.arm();
  }

  getLockOnHide() {
    try {
      const stored = localStorage.getItem(LOCK_ON_HIDE_KEY);
      if (stored === "true") return true;
      if (stored === "false") return false;
      return this.hasPin();
    } catch {
      return false;
    }
  }

  setLockOnHide(enabled) {
    try { localStorage.setItem(LOCK_ON_HIDE_KEY, enabled ? "true" : "false"); }
    catch { throw new Error("Browser storage is unavailable, so this preference could not be saved."); }
  }

  getPinRecord() {
    if (!this.user?.uid) return null;
    try {
      const raw = localStorage.getItem(`${PIN_KEY_PREFIX}${this.user.uid}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.salt === "string" && typeof parsed.hash === "string"
        && (parsed.length === 4 || parsed.length === 6)) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  hasPin() {
    return Boolean(this.getPinRecord());
  }

  getPinLength() {
    return this.getPinRecord()?.length || 4;
  }

  async setPin(pin) {
    if (!this.user?.uid) throw new Error("Sign in before setting a PIN.");
    const cleaned = String(pin ?? "").trim();
    if (!/^\d{4}$|^\d{6}$/.test(cleaned)) throw new Error("Enter a 4-digit or 6-digit numeric PIN.");
    if (!window.crypto?.subtle) throw new Error("Secure cryptography is unavailable in this browser.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await hashPin(cleaned, salt);
    try {
      localStorage.setItem(`${PIN_KEY_PREFIX}${this.user.uid}`, JSON.stringify({
        salt: bytesToBase64Url(salt),
        hash,
        length: cleaned.length,
      }));
    } catch {
      throw new Error("Browser storage is unavailable, so your PIN could not be saved.");
    }
    this.arm();
  }

  removePin() {
    if (!this.user?.uid) return;
    try {
      localStorage.removeItem(`${PIN_KEY_PREFIX}${this.user.uid}`);
      localStorage.removeItem(`${BIO_KEY_PREFIX}${this.user.uid}`);
    } catch { /* ignore storage errors */ }
  }

  isBiometricsSupported() {
    return Boolean(
      window.isSecureContext
      && window.PublicKeyCredential
      && navigator.credentials?.create
      && navigator.credentials?.get,
    );
  }

  getBiometricRecord() {
    if (!this.user?.uid) return null;
    try {
      const raw = localStorage.getItem(`${BIO_KEY_PREFIX}${this.user.uid}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.id === "string" ? parsed : null;
    } catch {
      return null;
    }
  }

  hasBiometrics() {
    return Boolean(this.isBiometricsSupported() && this.hasPin() && this.getBiometricRecord());
  }

  async enableBiometrics() {
    if (!this.user?.uid) throw new Error("Sign in first.");
    if (!this.hasPin()) throw new Error("Set a PIN passcode first so you always have a backup way to unlock.");
    if (!this.isBiometricsSupported()) throw new Error("Biometric unlock requires HTTPS and a supported browser.");
    this.suppressAutoLock = true;
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const userId = new TextEncoder().encode(this.user.uid.slice(0, 64));
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "Masruf", id: window.location.hostname },
          user: {
            id: userId,
            name: this.user.email || this.user.uid,
            displayName: this.user.displayName || this.user.email || "Masruf User",
          },
          pubKeyCredParams: [
            { alg: -7, type: "public-key" },
            { alg: -257, type: "public-key" },
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            userVerification: "required",
          },
          timeout: 60_000,
        },
      });
      if (!credential?.rawId) throw new Error("Biometric setup was not completed.");
      localStorage.setItem(`${BIO_KEY_PREFIX}${this.user.uid}`, JSON.stringify({
        id: bytesToBase64Url(new Uint8Array(credential.rawId)),
      }));
    } catch (error) {
      if (error?.name === "NotAllowedError") {
        throw new Error("Biometric prompt was cancelled or timed out.", { cause: error });
      }
      throw new Error(error?.message || "Could not enable Face ID / Fingerprint on this device.", { cause: error });
    } finally {
      this.suppressAutoLock = false;
    }
  }

  disableBiometrics() {
    if (!this.user?.uid) return;
    try { localStorage.removeItem(`${BIO_KEY_PREFIX}${this.user.uid}`); }
    catch { /* ignore storage errors */ }
  }

  setUser(user) {
    if (!user) {
      clearTimeout(this.timer);
      this.timer = null;
      this.user = null;
      this.locked = false;
      this.hasLockedInitialSession = false;
      delete this.lockDialog.dataset.privacyLocked;
      if (this.lockDialog.open) this.lockDialog.close();
      if (this.dialog.open) this.dialog.close();
      return;
    }
    const isNewUser = this.user?.uid !== user.uid;
    if (!isNewUser && this.locked) return;
    this.user = user;
    if (isNewUser && !this.hasLockedInitialSession && (this.hasPin() || this.hasBiometrics()) && this.getLockOnHide()) {
      this.hasLockedInitialSession = true;
      this.lock();
      return;
    }
    this.hasLockedInitialSession = true;
    this.arm();
  }

  arm() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.user || this.locked) return;
    const minutes = this.getIdleMinutes();
    if (minutes > 0) this.timer = window.setTimeout(() => this.lock(), minutes * 60_000);
  }

  unlockSuccess() {
    this.locked = false;
    this.pinEntry = "";
    this.showingFallback = false;
    delete this.lockDialog.dataset.privacyLocked;
    this.lockDialog.close();
    this.arm();
  }

  lock() {
    if (!this.user || this.locked) return;
    this.locked = true;
    this.pinEntry = "";
    this.showingFallback = !this.hasPin();
    clearTimeout(this.timer);
    this.timer = null;
    this.renderLockScreen();
    this.lockDialog.dataset.privacyLocked = "true";
    if (!this.lockDialog.open) this.lockDialog.showModal();
    if (this.showingFallback) this.lockDialog.querySelector("input")?.focus();
  }

  renderLockScreen() {
    if (this.hasPin() && !this.showingFallback) {
      const pinLength = this.getPinLength();
      const bioAvailable = this.hasBiometrics();
      const dots = Array.from({ length: pinLength }, (_, i) =>
        `<span class="pin-dot${i < this.pinEntry.length ? " is-filled" : ""}" aria-hidden="true"></span>`).join("");
      const bioIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';
      const backspaceIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/><path d="m18 9-6 6M12 9l6 6"/></svg>';
      this.lockDialog.innerHTML = `<div class="privacy-lock-form privacy-lock-pin" aria-labelledby="privacy-lock-title">
        <div class="pin-header">
          <span class="pin-lock-badge" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/></svg></span>
          <h2 id="privacy-lock-title">Masruf is locked</h2>
          <p>Enter your ${pinLength}-digit PIN to unlock.</p>
        </div>
        <div class="pin-dots" aria-label="${this.pinEntry.length} of ${pinLength} digits entered">${dots}</div>
        <p class="form-error pin-error" role="alert" aria-live="polite"></p>
        <div class="pin-keypad">
          ${["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) =>
            `<button class="pin-key" type="button" data-pin-digit="${d}">${d}</button>`).join("")}
          ${bioAvailable
            ? `<button class="pin-key pin-key--action" type="button" data-lock-bio aria-label="Unlock with Face ID or Fingerprint" title="Face ID / Fingerprint">${bioIcon}</button>`
            : `<span class="pin-key-spacer" aria-hidden="true"></span>`}
          <button class="pin-key" type="button" data-pin-digit="0">0</button>
          <button class="pin-key pin-key--action" type="button" data-pin-back aria-label="Delete last digit" title="Delete">${backspaceIcon}</button>
        </div>
        ${bioAvailable ? `<button class="primary pin-bio-cta" type="button" data-lock-bio>${bioIcon}<span>Unlock with Face ID / Fingerprint</span></button>` : ""}
        <div class="pin-footer-actions">
          <button class="secondary" type="button" data-lock-fallback>Use password or sign out</button>
        </div>
      </div>`;
      this.lockDialog.querySelectorAll("[data-pin-digit]").forEach((btn) =>
        btn.addEventListener("click", () => this.handlePinDigit(btn.dataset.pinDigit)));
      this.lockDialog.querySelector("[data-pin-back]")?.addEventListener("click", () => this.handlePinBackspace());
      this.lockDialog.querySelectorAll("[data-lock-bio]").forEach((btn) =>
        btn.addEventListener("click", (event) => this.unlockWithBiometrics(event)));
      this.lockDialog.querySelector("[data-lock-fallback]")?.addEventListener("click", () => {
        this.showingFallback = true;
        this.renderLockScreen();
        this.lockDialog.querySelector("input")?.focus();
      });
      return;
    }

    const hasPassword = this.user.providerData.some((provider) => provider.providerId === "password");
    const hasGoogle = this.user.providerData.some((provider) => provider.providerId === "google.com");
    const unlockPrompt = hasPassword && hasGoogle
      ? "Verify with your password or Google to continue. Your session stays signed in."
      : hasGoogle
        ? "Verify with Google to continue. Your session stays signed in."
        : "Enter your account password to continue. Your session stays signed in.";
    this.lockDialog.innerHTML = `<form class="privacy-lock-form" aria-labelledby="privacy-lock-title">
      <h2 id="privacy-lock-title">Masruf is locked</h2>
      <p>${unlockPrompt}</p>
      ${hasPassword ? `<label for="privacy-lock-password">Password</label>
      <input id="privacy-lock-password" name="password" type="password" autocomplete="current-password" required>` : ""}
      <p class="form-error" role="alert" aria-live="polite"></p>
      ${hasPassword ? `<button class="primary" type="submit">Unlock</button>` : ""}
      ${hasGoogle ? `<button class="primary" type="button" data-lock-google>Continue with Google</button>` : ""}
      ${this.hasPin() ? `<button class="secondary" type="button" data-lock-use-pin>Back to PIN / Face ID</button>` : ""}
      <button class="secondary" type="button" data-lock-signout>Sign out</button>
    </form>`;
    const passwordInput = this.lockDialog.querySelector("input");
    if (passwordInput) this.lockDialog.querySelector("form").addEventListener("submit", (event) => this.unlock(event));
    this.lockDialog.querySelector("[data-lock-google]")?.addEventListener("click", (event) => this.unlockWithGoogle(event));
    this.lockDialog.querySelector("[data-lock-use-pin]")?.addEventListener("click", () => {
      this.showingFallback = false;
      this.pinEntry = "";
      this.renderLockScreen();
    });
    this.lockDialog.querySelector("[data-lock-signout]").addEventListener("click", async (event) => {
      const button = event.currentTarget;
      const error = this.lockDialog.querySelector(".form-error");
      const finish = setLockButtonBusy(button, "Signing out…");
      try {
        await signOut(this.auth);
      } catch {
        error.textContent = "Could not sign out. Check your connection and try again.";
      } finally {
        finish();
      }
    });
  }

  updatePinDots(isError = false) {
    const pinLength = this.getPinLength();
    const dotsContainer = this.lockDialog.querySelector(".pin-dots");
    if (!dotsContainer) return;
    dotsContainer.setAttribute("aria-label", `${this.pinEntry.length} of ${pinLength} digits entered`);
    dotsContainer.classList.toggle("is-error", isError);
    dotsContainer.querySelectorAll(".pin-dot").forEach((dot, idx) => {
      dot.classList.toggle("is-filled", idx < this.pinEntry.length);
    });
  }

  async handlePinDigit(digit) {
    const pinLength = this.getPinLength();
    if (this.pinEntry.length >= pinLength) return;
    const error = this.lockDialog.querySelector(".pin-error");
    if (error) error.textContent = "";
    this.pinEntry += digit;
    this.updatePinDots(false);
    if (this.pinEntry.length === pinLength) {
      const record = this.getPinRecord();
      if (!record) return;
      const entered = this.pinEntry;
      const computed = await hashPin(entered, base64UrlToBytes(record.salt));
      if (computed === record.hash) {
        this.unlockSuccess();
      } else {
        this.pinEntry = "";
        this.updatePinDots(true);
        if (error) error.textContent = "Incorrect PIN. Try again.";
        window.setTimeout(() => this.updatePinDots(false), 380);
      }
    }
  }

  handlePinBackspace() {
    if (!this.pinEntry.length) return;
    this.pinEntry = this.pinEntry.slice(0, -1);
    this.updatePinDots(false);
  }

  async unlockWithBiometrics(event) {
    const record = this.getBiometricRecord();
    const error = this.lockDialog.querySelector(".pin-error");
    if (!record || !this.isBiometricsSupported()) {
      if (error) error.textContent = "Biometrics are unavailable. Use your PIN.";
      return;
    }
    const button = event?.currentTarget;
    const isCta = button?.classList.contains("pin-bio-cta");
    const finish = isCta ? setLockButtonBusy(button, "Verifying…") : null;
    if (error) error.textContent = "";
    this.suppressAutoLock = true;
    try {
      const challenge = crypto.getRandomValues(new Uint8Array(32));
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{ id: base64UrlToBytes(record.id), type: "public-key" }],
          userVerification: "required",
          timeout: 60_000,
        },
      });
      if (assertion) this.unlockSuccess();
    } catch {
      if (error) error.textContent = "Biometric verification did not complete. Use your PIN or try again.";
    } finally {
      this.suppressAutoLock = false;
      finish?.();
    }
  }

  async unlock(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button[type=submit]");
    const error = form.querySelector(".form-error");
    const passwordInput = form.querySelector("input");
    const password = new FormData(form).get("password");
    passwordInput.value = "";
    if (!this.user?.email || !this.user.providerData.some((provider) => provider.providerId === "password")) {
      error.textContent = "This account cannot unlock with a password. Sign out and use its normal sign-in method.";
      return;
    }
    const finish = setLockButtonBusy(button, "Checking…");
    error.textContent = "";
    try {
      const credential = EmailAuthProvider.credential(this.user.email, String(password));
      await reauthenticateWithCredential(this.user, credential);
      this.unlockSuccess();
    } catch (unlockError) {
      error.textContent = unlockError.code === "auth/too-many-requests"
        ? "Too many attempts. Wait a little, then try again."
        : "That password did not unlock Masruf. Check it and try again.";
    } finally {
      finish();
      if (form.isConnected && this.locked) passwordInput.focus();
    }
  }

  async unlockWithGoogle(event) {
    const button = event.currentTarget;
    const error = this.lockDialog.querySelector(".form-error");
    const finish = setLockButtonBusy(button, "Checking with Google…");
    error.textContent = "";
    this.suppressAutoLock = true;
    try {
      await reauthenticateWithPopup(this.user, new GoogleAuthProvider());
      this.unlockSuccess();
    } catch (unlockError) {
      if (unlockError.code === "auth/popup-closed-by-user") {
        error.textContent = "Google verification was closed before it finished. Try again.";
      } else if (unlockError.code === "auth/popup-blocked") {
        error.textContent = "Your browser blocked the Google verification popup. Allow popups for this site and try again.";
      } else {
        error.textContent = "Could not verify with Google. Check your connection and try again.";
      }
    } finally {
      this.suppressAutoLock = false;
      finish();
    }
  }
}
