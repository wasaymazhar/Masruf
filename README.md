# Masruf

An offline-friendly expense, account, and loan tracker PWA backed by Firebase. New users create their own accounts; saved accounts from existing users are preserved.

## Project structure

```text
index.html                 App shell
src/main.js                UI and application flows
src/liquid-tabbar.js       React adapter for the glass navigation
src/components/liquid-glass/  Vendored MIT Liquid Glass tab bar
src/data-model.js          Validation and pure money calculations
src/currency-service.js    Exchange rate fetching and offline cache
src/google-drive-backup.js Optional user-authorized Drive backup upload
src/firestore-repository.js Firebase data operations
src/firebase-client.js     Firebase initialization
src/styles.css             Responsive styles
public/                    PWA manifest, icons, and service worker
tests/                     Model and Firestore rules tests
e2e/                       Playwright browser smoke tests
firestore.rules            User-scoped database validation
```

## Local development

```bash
npm ci
npm run dev
```

## Firebase setup

1. Enable Authentication > Email/Password and Firestore.
2. Add the deployed domains under Authentication > Settings > Authorized domains.
3. Configure `src/firebase-config.js` with the Firebase web app settings. These browser values are public; Firestore rules enforce access.
4. Publish rules with `npx firebase deploy --only firestore:rules` after selecting your Firebase project.
5. In Authentication settings, configure the email action templates and sender details for verification and password reset.

Firestore data is scoped to the signed-in user and checked for allowed fields and transaction values. The Firestore SDK is loaded only after authentication. Never deploy with permissive rules.

## Production and Vercel

```bash
npm run build
npm run preview
```

Vercel should use the Vite preset, `npm run build`, and `dist` as the output directory. Connect the Git repository in Vercel to get automatic preview deployments for pull requests and production deployment from the selected production branch. HTTPS is required for PWA installation and service workers.

The versioned service worker precaches the compiled JavaScript and CSS, including the lazy-loaded glass tab bar, so it does not fetch UI code from a third-party host and remains available offline after installation. If the component cannot initialize, the app keeps its accessible native tab bar; the upstream component also falls back to a stationary selection when WebGL 2 is unavailable or reduced motion is enabled. Previous Kharcha caches are removed after an update. Firestore local persistence synchronizes pending writes when connectivity returns; account settings and backup restoration require a connection.

## Currency display

- Each account stores its own currency and amount. Existing accounts default to PKR.
- A separate display currency converts dashboard balances, spending, limits, and budgets using Frankfurter's latest available reference rate. Rates are cached on the device for offline viewing; original amounts remain visible.
- Cross-currency transfers save the destination amount at the reference rate used when the transfer is recorded. These rates are reference estimates, not trading quotes.
- The rate API covers many fiat currencies and selected crypto assets, including USDT. A valid code without provider coverage remains usable as an original account currency but cannot be converted.

## Google Drive backups

Drive backup is an explicit user action and uploads a JSON backup to the signed-in user's Drive. It requests the `drive.file` scope and does not save an access token. To enable it, enable the Google Drive API, configure a Web OAuth client with the app's authorized JavaScript origins and consent screen, then set `VITE_GOOGLE_CLIENT_ID` in the deployment environment. The client ID is public configuration, not a secret. No automatic Drive sync or Drive restore is enabled yet.

## Data backup and privacy

- **Export backup** downloads a versioned JSON copy of accounts, budgets, and entries.
- **Restore backup** replaces current app data after confirmation. Export first. Restore is limited by the Firestore 500-write atomic batch maximum.
- History supports searching and filtering by transaction type and account; matching results show up to 200 entries.
- Monthly reports can be downloaded as CSV for spreadsheet use.
- Monthly recurring expenses and income can be scheduled for days 1–28, paused, or removed. Kharcha creates due entries the next time the app is open online; it does not run as a background scheduler.
- Accounts can be renamed or archived. Archiving hides an account from new entries while retaining its balance and history.
- Analytics and error reporting are separate and disabled until a user opts in on the device. Consent is stored locally, not in the cloud.
- The privacy lock is enabled by default at five minutes, can be set to 1/5/15 minutes or off, locks when the app is backgrounded, and asks for the Firebase password again when unlocking.
- Optional Sentry browser error monitoring is available only when `VITE_SENTRY_DSN` is configured and the user opts in separately. Do not put secret credentials in a `VITE_` variable.

## Quality checks

```bash
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npx firebase emulators:exec --project demo-kharcha --only firestore "npm run test:rules"
```

The Firestore emulator requires JDK 25 for the current Firebase CLI. GitHub Actions installs it and runs lint, unit tests, the production build, browser smoke tests, and Firestore rules tests for pushes to `main` and pull requests. Vercel remains responsible for deployment through its Git integration.
