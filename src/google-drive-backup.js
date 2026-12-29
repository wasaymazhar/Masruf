const GIS_SCRIPT = "https://accounts.google.com/gsi/client";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

let gisLoadPromise;

async function loadGoogleIdentityServices() {
  if (window.google?.accounts?.oauth2) return;
  if (!gisLoadPromise) {
    gisLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = GIS_SCRIPT;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Google sign-in could not load. Check your connection."));
      document.head.append(script);
    });
  }
  await gisLoadPromise;
}

export function prepareGoogleDriveBackup() {
  return loadGoogleIdentityServices();
}

function requestDriveAccess(clientId) {
  if (!window.google?.accounts?.oauth2) return loadGoogleIdentityServices().then(() => requestDriveAccess(clientId));
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback(response) {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || "Google Drive access was not granted."));
          return;
        }
        resolve(response.access_token);
      },
      error_callback(error) {
        reject(new Error(error.message || "Google Drive authorization failed."));
      },
    });
    client.requestAccessToken({ prompt: "consent" });
  });
}

export async function uploadBackupToGoogleDrive(clientId, backup) {
  if (!clientId) throw new Error("Google Drive backup is not configured for this deployment yet.");
  const accessToken = await requestDriveAccess(clientId);
  const boundary = `masruf_${crypto.randomUUID().replaceAll("-", "")}`;
  const metadata = {
    name: `masruf-${localDate()}.json`,
    mimeType: "application/json",
    description: "Masruf personal data backup",
  };
  const body = [
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(backup, null, 2)}\r\n`,
    `--${boundary}--`,
  ].join("");
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw new Error(details.error?.message || `Google Drive upload failed (${response.status}).`);
  }
  return response.json();
}
