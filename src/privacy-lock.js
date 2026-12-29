import "./privacy-lock.css";
import {
  EmailAuthProvider, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, signOut,
} from "firebase/auth";

const IDLE_MINUTES_KEY = "masruf-privacy-lock-minutes";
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
    this.onActivity = () => this.arm();
    this.onCancel = (event) => {
      if (this.locked) event.preventDefault();
    };
    this.lockDialog.addEventListener("cancel", this.onCancel);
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

  setUser(user) {
    if (!user) {
      clearTimeout(this.timer);
      this.timer = null;
      this.user = null;
      this.locked = false;
      delete this.lockDialog.dataset.privacyLocked;
      if (this.lockDialog.open) this.lockDialog.close();
      if (this.dialog.open) this.dialog.close();
      return;
    }
    if (this.user?.uid === user.uid && this.locked) return;
    this.user = user;
    this.arm();
  }

  arm() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.user || this.locked) return;
    const minutes = this.getIdleMinutes();
    if (minutes > 0) this.timer = window.setTimeout(() => this.lock(), minutes * 60_000);
  }

  lock() {
    if (!this.user || this.locked) return;
    this.locked = true;
    clearTimeout(this.timer);
    this.timer = null;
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
      <button class="secondary" type="button" data-lock-signout>Sign out</button>
    </form>`;
    this.lockDialog.dataset.privacyLocked = "true";
    const passwordInput = this.lockDialog.querySelector("input");
    if (passwordInput) this.lockDialog.querySelector("form").addEventListener("submit", (event) => this.unlock(event));
    this.lockDialog.querySelector("[data-lock-google]")?.addEventListener("click", (event) => this.unlockWithGoogle(event));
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
    if (!this.lockDialog.open) this.lockDialog.showModal();
    passwordInput?.focus();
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
      this.locked = false;
      delete this.lockDialog.dataset.privacyLocked;
      this.lockDialog.close();
      this.arm();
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
    try {
      await reauthenticateWithPopup(this.user, new GoogleAuthProvider());
      this.locked = false;
      delete this.lockDialog.dataset.privacyLocked;
      this.lockDialog.close();
      this.arm();
    } catch (unlockError) {
      if (unlockError.code === "auth/popup-closed-by-user") {
        error.textContent = "Google verification was closed before it finished. Try again.";
      } else if (unlockError.code === "auth/popup-blocked") {
        error.textContent = "Your browser blocked the Google verification popup. Allow popups for this site and try again.";
      } else {
        error.textContent = "Could not verify with Google. Check your connection and try again.";
      }
    } finally {
      finish();
    }
  }
}
