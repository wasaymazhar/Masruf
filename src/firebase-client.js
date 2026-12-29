import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import config from "./firebase-config.js";

const configured = Boolean(config.apiKey && !config.apiKey.startsWith("PASTE"));
const app = configured ? initializeApp(config) : null;
export { app };
export const auth = app ? getAuth(app) : null;

let database;

export async function getDatabase() {
  if (!app) throw new Error("Firebase is not configured. Update src/firebase-config.js.");
  if (!database) {
    const {
      initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
    } = await import("firebase/firestore");
    database = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  }
  return database;
}
